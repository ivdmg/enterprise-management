"""Private Telegram conversations and tenant-scoped delivery of task events."""

import asyncio
import hashlib
import logging
import re
from datetime import date, datetime, timedelta, timezone
from html import escape
from uuid import UUID
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.database import async_session_factory, set_tenant_context

logger = logging.getLogger(__name__)
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{32,64}")
BOT_PATTERN = re.compile(r"[A-Za-z0-9_]{5,32}")
PRIVATE_CHAT_MAX = (1 << 52) - 1
TASKS_LIMIT = 12
TASK_CARD_PAGE_SIZE = 6
REMINDER_DAYS = 30


class _BotRequestFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return "api.telegram.org/bot" not in record.getMessage()


# httpx logs URLs at INFO, and the Bot API puts credentials in its URL path.
logging.getLogger("httpx").addFilter(_BotRequestFilter())


def setting_secret(name: str) -> str:
    value = getattr(settings, name)
    return value.get_secret_value() if hasattr(value, "get_secret_value") else value or ""


def telegram_ready() -> bool:
    return bool(
        settings.TASK_TELEGRAM_ENABLED
        and setting_secret("TASK_TELEGRAM_BOT_TOKEN")
        and BOT_PATTERN.fullmatch(settings.TASK_TELEGRAM_BOT_USERNAME)
        and (settings.TASK_TELEGRAM_POLLING or setting_secret("TASK_TELEGRAM_WEBHOOK_SECRET"))
    )


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class DeliveryError(Exception):
    """Classify Telegram failures without retaining request URLs or response text."""

    def __init__(self, code: str, retry_after: int | None = None):
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after


def telegram_client(timeout: float) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout, proxy=settings.TASK_TELEGRAM_PROXY or None, trust_env=False)


async def send_message(client: httpx.AsyncClient, chat_id: int, message: str) -> None:
    token = setting_secret("TASK_TELEGRAM_BOT_TOKEN")
    try:
        response = await client.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": message,
                "parse_mode": "HTML",
                "link_preview_options": {"is_disabled": True},
                "reply_markup": {"keyboard": [[{"text": "Мои поручения"}, {"text": "Ближайшие сроки"}],
                                              [{"text": "Info"}, {"text": "Таблица поручений"}]],
                                 "resize_keyboard": True},
            },
        )
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
        raise DeliveryError("connection_failed", 30) from None
    except httpx.RequestError:
        # A read/write failure may occur after Telegram accepted the message.
        raise DeliveryError("delivery_unknown") from None

    try:
        data = response.json()
    except ValueError:
        raise DeliveryError("invalid_response") from None
    if not isinstance(data, dict):
        raise DeliveryError("invalid_response")
    if response.is_success and data.get("ok") is True:
        return
    if response.status_code == 429:
        parameters = data.get("parameters")
        retry = parameters.get("retry_after") if isinstance(parameters, dict) else None
        raise DeliveryError("rate_limited", max(1, retry) if type(retry) is int else 60)
    if response.status_code == 403:
        raise DeliveryError("bot_blocked")
    if response.status_code >= 500:
        raise DeliveryError("delivery_unknown")
    raise DeliveryError("telegram_rejected")


def extract_private_command(update: dict) -> tuple[int, str] | None:
    message = update.get("message")
    if not isinstance(message, dict):
        return None
    chat, author = message.get("chat"), message.get("from")
    content = message.get("text")
    if not isinstance(chat, dict) or not isinstance(author, dict) or not isinstance(content, str):
        return None
    chat_id = chat.get("id")
    if (chat.get("type") != "private" or type(chat_id) is not int
            or not 1 <= chat_id <= PRIVATE_CHAT_MAX or author.get("id") != chat_id
            or author.get("is_bot") is not False):
        return None
    return chat_id, content.strip()


async def _bind_chat(chat_id: int, token: str) -> str:
    invalid = "Ссылка недействительна или уже использована. Запросите новую у руководителя."
    if not TOKEN_PATTERN.fullmatch(token):
        return invalid
    digest = token_hash(token)
    async with async_session_factory.begin() as db:
        company = await db.scalar(text("SELECT public.task_telegram_invite_company(:hash)"), {"hash": digest})
        if company is None:
            return invalid
        await set_tenant_context(db, company)
        params = {"company": company, "hash": digest, "chat": chat_id}
        staff = (await db.execute(text("""
            SELECT s.id,s.telegram_chat_id
            FROM task_staff s JOIN task_telegram_invites i ON i.company_id=s.company_id AND i.staff_id=s.id
            WHERE i.company_id=:company AND i.token_hash=:hash AND s.active
            FOR UPDATE OF s
        """), params)).mappings().one_or_none()
        if not staff:
            return invalid
        if staff["telegram_chat_id"] not in (None, chat_id):
            return "Для сотрудника уже подключён Telegram. Обратитесь к руководителю для смены чата."

        try:
            async with db.begin_nested():
                consumed = await db.scalar(text("""
                    UPDATE task_telegram_invites SET used_at=now()
                    WHERE token_hash=:hash AND company_id=:company AND used_at IS NULL AND expires_at>now()
                    RETURNING staff_id
                """), params)
                if consumed is None:
                    return invalid
                await db.execute(text("""
                    UPDATE task_staff SET telegram_chat_id=:chat
                    WHERE company_id=:company AND id=:staff
                """), params | {"staff": consumed})
        except IntegrityError:
            return "Этот чат уже подключён. Обратитесь к руководителю."

        await db.execute(text("""
            UPDATE task_delivery d SET status='pending',available_at=now(),last_error=NULL,attempts=0
            FROM operational_tasks t
            WHERE d.company_id=:company AND t.company_id=d.company_id AND t.id=d.task_id
              AND t.staff_id=:staff AND d.kind='telegram'
              AND (d.status='waiting_link' OR (d.status='failed' AND d.last_error='bot_blocked'))
        """), params | {"staff": consumed})
    return "✅ <b>Telegram подключён</b>\n\nНовые поручения будут приходить сюда. Чтобы открыть список, нажмите «Мои поручения»."


def _sheet_link(company: UUID) -> str:
    workbook = settings.TASK_SHEETS_SPREADSHEET_ID
    if not workbook or company != settings.TASK_SHEETS_COMPANY_ID:
        return ""
    return f'<a href="https://docs.google.com/spreadsheets/d/{workbook}/edit">Открыть таблицу поручений</a>'


async def _bot_info(chat_id: int, *, table_only: bool) -> str:
    async with async_session_factory.begin() as db:
        company = await db.scalar(text("SELECT public.task_telegram_chat_company(:chat)"), {"chat": chat_id})
    if company is None:
        return "Чтобы подключить уведомления, откройте персональную ссылку от руководителя."
    link = _sheet_link(company)
    if table_only:
        return link or "Google Таблица для ваших поручений не подключена."
    instructions = (
        "ℹ️ <b>Как пользоваться ботом</b>\n\n"
        "<b>Мои поручения</b> — все ваши поручения с комментариями и статусами.\n"
        "<b>Ближайшие сроки</b> — до трёх невыполненных поручений, начиная с просроченных и ближайших дедлайнов.\n"
        "<b>Таблица поручений</b> — откройте таблицу и выберите статус напротив своего поручения."
    )
    return instructions + ("\n\n" + link if link else "")


async def _task_list_reply(chat_id: int, command: str, page: int = 1) -> str | list[str]:
    deadlines = command in {"/deadlines", "Ближайшие сроки"}
    async with async_session_factory.begin() as db:
        company = await db.scalar(text("SELECT public.task_telegram_chat_company(:chat)"), {"chat": chat_id})
        if company is None:
            return "Чтобы подключить уведомления, откройте персональную ссылку от руководителя."
        await set_tenant_context(db, company)
        rows = (await db.execute(text("""
            SELECT t.task_title,t.description,t.related_contract,t.due_date,t.priority,t.status,t.sheet_task_id
            FROM operational_tasks t JOIN task_staff s ON s.company_id=t.company_id AND s.id=t.staff_id
            WHERE t.company_id=:company AND s.telegram_chat_id=:chat AND s.active
              AND t.deleted_at IS NULL
              AND (NOT :deadlines OR (t.status<>'completed' AND (t.due_date IS NOT NULL OR t.status='overdue')))
            ORDER BY (t.status='completed'),
                     CASE WHEN :deadlines AND (t.status='overdue' OR t.due_date<:today) THEN 0 ELSE 1 END,
                     t.due_date NULLS LAST,
                     CASE t.priority::text WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                     t.id LIMIT :limit OFFSET :offset
        """), {
            "company": company, "chat": chat_id, "deadlines": deadlines,
            "today": local_now().date(),
            "limit": 3 if deadlines else TASK_CARD_PAGE_SIZE + 1, "offset": 0 if deadlines else (page - 1) * TASK_CARD_PAGE_SIZE,
        })).mappings().all()
    return format_task_cards(rows, deadlines=deadlines, page=page, sheet_link=_sheet_link(company))


async def webhook_reply(update: dict) -> tuple[int, str | list[str]] | None:
    private = extract_private_command(update)
    if private is None:
        return None
    chat_id, command = private
    if command.startswith("/start "):
        reply = await _bind_chat(chat_id, command.split(maxsplit=1)[1])
    elif command in {"Info", "/help", "/info", "Таблица поручений", "/sheet"}:
        reply = await _bot_info(chat_id, table_only=command in {"Таблица поручений", "/sheet"})
    elif command == "/start":
        reply = "📋 <b>Поручения</b>\n\nОткройте персональную ссылку от руководителя. После подключения нажмите «Мои поручения»."
    elif command in {"/tasks", "Мои поручения", "/deadlines", "Ближайшие сроки"}:
        reply = await _task_list_reply(chat_id, command)
    elif match := re.fullmatch(r"(/tasks) ([1-9][0-9]{0,5})", command):
        reply = await _task_list_reply(chat_id, match[1], int(match[2]))
    else:
        return None
    return chat_id, reply


def local_now() -> datetime:
    return datetime.now(ZoneInfo(settings.TASK_AUTOMATION_TIMEZONE))


def _urgency(task, today: date) -> tuple[str, str]:
    due = task["due_date"]
    priority = task.get("priority")
    if task.get("status") == "completed":
        return "✅", "Выполнено"
    if task.get("status") == "overdue" or (due and due < today):
        return "🔴", "Просрочено"
    if priority in ("urgent", "high") or due == today:
        return "🔴", "Срочно"
    if priority == "medium" or (due and due <= today + timedelta(days=5)):
        return "🟡", "Обычный приоритет"
    return "🟢", "Низкая срочность"


def _display_text(value: str, limit: int) -> str:
    return escape(value if len(value) <= limit else value[:limit - 1] + "…", quote=False)


def _format_card(task, today: date, *, assignment: bool, sheet_link: str = "") -> str:
    icon, urgency = _urgency(task, today)
    due = task["due_date"]
    heading = f"{icon} <b>{_display_text(task['task_title'], 500)}</b>"
    blocks = [f"📋 <b>Новое поручение</b>", heading] if assignment else [heading]
    date_label = f"<b>{due:%d.%m.%Y}</b>" if due else "без даты"
    details = [f"📅 Срок: {date_label} · {urgency}"]
    states = {"pending": "В работе", "in_progress": "В работе", "overdue": "Просрочено", "completed": "Выполнено"}
    if not assignment and task.get("status") in states and task["status"] != "completed":
        details.append(f"Статус: {'Просрочено' if due and due < today else states[task['status']]}")
    if task["related_contract"]:
        details.append("📁 Объект / контракт: " + _display_text(task["related_contract"], 255))
    blocks.append("\n".join(details))
    if task["description"]:
        blocks.append("Комментарий:\n" + escape(task["description"][:1250], quote=False))
    if sheet_link and task.get("sheet_task_id"):
        blocks.append("📄 " + sheet_link)
    return "\n\n".join(blocks)


def format_assignment(task, *, today: date | None = None, sheet_link: str = "") -> str:
    return _format_card(task, today or local_now().date(), assignment=True, sheet_link=sheet_link)


def _comment_continuations(task) -> list[str]:
    description = task["description"] or ""
    return [
        f"💬 <b>{_display_text(task['task_title'], 150)}</b>\n\n" + escape(description[start:start + 1500], quote=False)
        for start in range(1250, len(description), 1500)
    ]


def format_task_cards(rows, *, deadlines: bool, page: int, today: date | None = None, sheet_link: str = "") -> list[str]:
    today = today or local_now().date()
    title = "Ближайшие сроки" if deadlines else "Мои поручения"
    command = "/deadlines" if deadlines else "/tasks"
    intro = f"<b>{title}</b>"
    if deadlines:
        intro += "\nДо трёх невыполненных поручений с ближайшими сроками."
    if not rows:
        return [intro + ("\n\nОткрытых поручений нет." if page == 1 and deadlines else "\n\nПоручений нет." if page == 1 else f"\n\nЗдесь пока пусто. Вернуться {command}")]
    cards = []
    for row in rows[:3 if deadlines else TASK_CARD_PAGE_SIZE]:
        cards.extend([_format_card(row, today, assignment=False, sheet_link=sheet_link), *_comment_continuations(row)])
    cards[0] = intro + "\n\n" + cards[0]
    navigation = []
    if page > 1:
        navigation.append(f"Назад: <code>{command} {page - 1}</code>")
    if not deadlines and len(rows) > TASK_CARD_PAGE_SIZE:
        navigation.append(f"Далее: <code>{command} {page + 1}</code>")
    if navigation:
        cards.append(f"Страница {page}\n" + "\n".join(navigation))
    return cards


async def send_reply(client, chat_id: int, reply: str | list[str], *, sender=send_message):
    for message in ([reply] if isinstance(reply, str) else reply):
        await sender(client, chat_id, message)


def format_task_list(rows, title: str, *, today: date | None = None) -> str:
    today = today or local_now().date()
    heading = f"<b>{escape(title, quote=False)}</b>"
    if not rows:
        return heading + "\n\nОткрытых поручений нет."
    blocks = [heading]
    for row in rows[:TASKS_LIMIT]:
        icon, urgency = _urgency(row, today)
        due = row["due_date"]
        date_label = f"📅 {due:%d.%m.%Y}" if due else "Срок не указан"
        blocks.append(f"{icon} <b>{_display_text(row['task_title'], 130)}</b>\n{date_label} · {urgency}")
    if len(rows) > TASKS_LIMIT:
        blocks.append("Показаны ближайшие поручения.")
    return "\n\n".join(blocks)


async def _deliver_one(client: httpx.AsyncClient, company: UUID) -> bool:
    async with async_session_factory.begin() as db:
        await set_tenant_context(db, company)
        # Lock staff first, matching link and unlink operations.
        staff = (await db.execute(text("""
            SELECT s.id,s.active,s.telegram_chat_id
            FROM task_staff s
            WHERE s.company_id=:company AND EXISTS (
                SELECT 1 FROM task_delivery d JOIN operational_tasks t
                  ON t.company_id=d.company_id AND t.id=d.task_id
                WHERE d.company_id=s.company_id AND t.staff_id=s.id
                  AND d.kind='telegram' AND d.status='pending' AND d.available_at<=now()
            )
            ORDER BY s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
        """), {"company": company})).mappings().one_or_none()
        if not staff:
            return False
        job = (await db.execute(text("""
            SELECT d.id,d.attempts,t.task_title,t.description,t.related_contract,t.due_date,t.priority,
                   t.deleted_at,t.status,t.sheet_task_id
            FROM task_delivery d JOIN operational_tasks t ON t.company_id=d.company_id AND t.id=d.task_id
            WHERE d.company_id=:company AND d.kind='telegram' AND d.status='pending'
              AND d.available_at<=now() AND t.staff_id=:staff
            ORDER BY d.available_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED
        """), {"company": company, "staff": staff["id"]})).mappings().one_or_none()
        if not job:
            return False

        status, error, attempts, delay = "sent", None, job["attempts"], 0
        if not staff["active"] or job["deleted_at"] or job["status"] == "completed":
            status = "skipped"
        elif not staff["telegram_chat_id"]:
            status = "waiting_link"
        else:
            attempts += 1
            try:
                await send_message(client, staff["telegram_chat_id"], format_assignment(job, sheet_link=_sheet_link(company)))
            except DeliveryError as failure:
                error = failure.code
                status = "failed"
                if failure.retry_after is not None and attempts < 5:
                    status = "pending"
                    delay = max(failure.retry_after, min(300, 15 * 2 ** (attempts - 1)))
        await db.execute(text("""
            UPDATE task_delivery SET status=:status,last_error=:error,attempts=:attempts,
                available_at=:available,delivered_at=CASE WHEN :status='sent' THEN now() END
            WHERE company_id=:company AND id=:id
        """), {"status": status, "error": error, "attempts": attempts, "company": company,
               "id": job["id"], "available": datetime.now(timezone.utc) + timedelta(seconds=delay)})
    return True


async def _digest_one(client: httpx.AsyncClient, company: UUID, today: date) -> bool:
    async with async_session_factory.begin() as db:
        await set_tenant_context(db, company)
        staff = (await db.execute(text("""
            SELECT s.id,s.telegram_chat_id,s.role
            FROM task_staff s
            WHERE s.company_id=:company AND s.active AND s.telegram_chat_id IS NOT NULL
              AND s.role IN ('ceo','coo')
              AND NOT EXISTS (
                 SELECT 1 FROM task_digest g WHERE g.company_id=s.company_id AND g.staff_id=s.id AND g.day=:day
              )
            ORDER BY s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
        """), {"company": company, "day": today})).mappings().one_or_none()
        if not staff:
            return False
        params = {"company": company, "staff": staff["id"], "day": today}
        seen = await db.scalar(text("""
            INSERT INTO task_digest(company_id,staff_id,day) VALUES (:company,:staff,:day)
            ON CONFLICT DO NOTHING RETURNING day
        """), params)
        if seen is None:
            return True
        rows = (await db.execute(text("""
            SELECT task_title,due_date,priority,status FROM operational_tasks
            WHERE company_id=:company AND deleted_at IS NULL AND status<>'completed'
              AND ((staff_id=:staff AND due_date<=:until) OR due_date=:reminder)
            ORDER BY due_date,id LIMIT :limit
        """), params | {"until": today + timedelta(days=7), "reminder": today + timedelta(days=REMINDER_DAYS),
                         "limit": TASKS_LIMIT + 1})).mappings().all()
        try:
            await send_message(client, staff["telegram_chat_id"], format_task_list(rows, "Утренняя сводка", today=today))
        except DeliveryError as failure:
            # At most one digest attempt per local day, including an ambiguous delivery.
            logger.warning("Task digest delivery unsuccessful (%s)", failure.code)
    return True


async def run_task_telegram() -> None:
    async with telegram_client(8) as client:
        while telegram_ready():
            processed = False
            try:
                async with async_session_factory.begin() as db:
                    companies = (await db.scalars(text("SELECT public.task_telegram_enabled_companies()"))).all()
                now = local_now()
                for company in companies:
                    delivered = await _deliver_one(client, company)
                    digest = now.hour == settings.TASK_DIGEST_HOUR and await _digest_one(client, company, now.date())
                    processed = processed or delivered or digest
            except Exception:
                logger.warning("Task Telegram worker could not process queue")
            await asyncio.sleep(.2 if processed else 5)


async def _poll_updates(client: httpx.AsyncClient, offset: int | None) -> list:
    token = setting_secret("TASK_TELEGRAM_BOT_TOKEN")
    payload = {"timeout": 20, "allowed_updates": ["message"]}
    if offset is not None:
        payload["offset"] = offset
    try:
        response = await client.post(f"https://api.telegram.org/bot{token}/getUpdates", json=payload)
        body = response.json()
    except (httpx.RequestError, ValueError):
        raise DeliveryError("poll_unavailable") from None
    if response.status_code == 409:
        raise DeliveryError("poll_conflict")
    if not response.is_success or not isinstance(body, dict) or body.get("ok") is not True:
        raise DeliveryError("poll_unavailable")
    updates = body.get("result")
    if not isinstance(updates, list):
        raise DeliveryError("poll_invalid_response")
    return updates


async def run_task_telegram_polling() -> None:
    """Receive commands for isolated previews. Configure only one poller per bot."""
    offset = None
    async with telegram_client(25) as client:
        while telegram_ready() and settings.TASK_TELEGRAM_POLLING:
            try:
                updates = await _poll_updates(client, offset)
            except DeliveryError as failure:
                logger.warning("Task Telegram polling unsuccessful (%s)", failure.code)
                await asyncio.sleep(10)
                continue
            for update in updates:
                if not isinstance(update, dict) or type(update.get("update_id")) is not int:
                    continue
                try:
                    reply = await webhook_reply(update)
                except Exception:
                    logger.warning("Task Telegram polling command could not be processed")
                    await asyncio.sleep(5)
                    break
                offset = update["update_id"] + 1
                if reply:
                    try:
                        await send_reply(client, *reply)
                    except DeliveryError as failure:
                        logger.warning("Task Telegram command reply unsuccessful (%s)", failure.code)
