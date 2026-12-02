"""Private Telegram conversations and tenant-scoped delivery of task events."""

import asyncio
import hashlib
import logging
import re
from datetime import date, datetime, timedelta, timezone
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
                "text": message[:4000],
                "link_preview_options": {"is_disabled": True},
                "reply_markup": {"keyboard": [[{"text": "Мои поручения"}, {"text": "Ближайшие сроки"}]],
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
    return "Telegram подключён. Новые поручения будут приходить сюда. Для просмотра нажмите «Мои поручения»."


async def _task_list_reply(chat_id: int, command: str) -> str:
    deadlines = command in {"/deadlines", "Ближайшие сроки"}
    async with async_session_factory.begin() as db:
        company = await db.scalar(text("SELECT public.task_telegram_chat_company(:chat)"), {"chat": chat_id})
        if company is None:
            return "Чтобы подключить уведомления, откройте персональную ссылку от руководителя."
        await set_tenant_context(db, company)
        rows = (await db.execute(text("""
            SELECT t.task_title,t.due_date
            FROM operational_tasks t JOIN task_staff s ON s.company_id=t.company_id AND s.id=t.staff_id
            WHERE t.company_id=:company AND s.telegram_chat_id=:chat AND s.active
              AND t.deleted_at IS NULL AND t.status<>'completed'
              AND (NOT :deadlines OR t.due_date<=:until)
            ORDER BY t.due_date NULLS LAST,t.id LIMIT :limit
        """), {
            "company": company, "chat": chat_id, "deadlines": deadlines,
            "until": local_now().date() + timedelta(days=REMINDER_DAYS), "limit": TASKS_LIMIT + 1,
        })).mappings().all()
    return format_task_list(rows, "Ближайшие сроки" if deadlines else "Мои поручения")


async def webhook_reply(update: dict) -> tuple[int, str] | None:
    private = extract_private_command(update)
    if private is None:
        return None
    chat_id, command = private
    if command.startswith("/start "):
        reply = await _bind_chat(chat_id, command.split(maxsplit=1)[1])
    elif command in {"/start", "/help"}:
        reply = "Откройте персональную ссылку от руководителя. После подключения нажмите «Мои поручения»."
    elif command in {"/tasks", "Мои поручения", "/deadlines", "Ближайшие сроки"}:
        reply = await _task_list_reply(chat_id, command)
    else:
        return None
    return chat_id, reply


def local_now() -> datetime:
    return datetime.now(ZoneInfo(settings.TASK_AUTOMATION_TIMEZONE))


def format_assignment(task) -> str:
    fields = ["Новое поручение", task["task_title"]]
    if task["description"]:
        fields.append("Комментарий: " + task["description"][:2000])
    if task["related_contract"]:
        fields.append("Контракт: " + task["related_contract"])
    if task["due_date"]:
        fields.append("Срок: " + task["due_date"].strftime("%d.%m.%Y"))
    return "\n".join(fields)


def format_task_list(rows, title: str) -> str:
    if not rows:
        return title + "\nОткрытых поручений нет."
    lines = [title]
    for row in rows[:TASKS_LIMIT]:
        due: date | None = row["due_date"]
        label = f"{due:%d.%m.%Y} · " if due else ""
        lines.append("• " + label + row["task_title"][:230])
    if len(rows) > TASKS_LIMIT:
        lines.append("Показаны ближайшие поручения.")
    return "\n".join(lines)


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
            SELECT d.id,d.attempts,t.task_title,t.description,t.related_contract,t.due_date,
                   t.deleted_at,t.status AS task_status
            FROM task_delivery d JOIN operational_tasks t ON t.company_id=d.company_id AND t.id=d.task_id
            WHERE d.company_id=:company AND d.kind='telegram' AND d.status='pending'
              AND d.available_at<=now() AND t.staff_id=:staff
            ORDER BY d.available_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED
        """), {"company": company, "staff": staff["id"]})).mappings().one_or_none()
        if not job:
            return False

        status, error, attempts, delay = "sent", None, job["attempts"], 0
        if not staff["active"] or job["deleted_at"] or job["task_status"] == "completed":
            status = "skipped"
        elif not staff["telegram_chat_id"]:
            status = "waiting_link"
        else:
            attempts += 1
            try:
                await send_message(client, staff["telegram_chat_id"], format_assignment(job))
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
            SELECT task_title,due_date FROM operational_tasks
            WHERE company_id=:company AND deleted_at IS NULL AND status<>'completed'
              AND ((staff_id=:staff AND due_date<=:until) OR due_date=:reminder)
            ORDER BY due_date,id LIMIT :limit
        """), params | {"until": today + timedelta(days=7), "reminder": today + timedelta(days=REMINDER_DAYS),
                         "limit": TASKS_LIMIT + 1})).mappings().all()
        try:
            await send_message(client, staff["telegram_chat_id"], format_task_list(rows, "Утренняя сводка"))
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
                        await send_message(client, *reply)
                    except DeliveryError as failure:
                        logger.warning("Task Telegram command reply unsuccessful (%s)", failure.code)
