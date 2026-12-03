from datetime import date
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI

from app.api.v1 import task_telegram as api
from app.services import task_telegram as telegram


def update(command, *, chat_type="private", chat_id=101, author_id=101, is_bot=False):
    return {"message": {
        "chat": {"type": chat_type, "id": chat_id},
        "from": {"id": author_id, "is_bot": is_bot},
        "text": command,
    }}


@pytest.mark.asyncio
async def test_bot_uses_only_private_sender_and_assigned_chat(monkeypatch):
    redeem = AsyncMock(return_value="connected")
    list_tasks = AsyncMock(return_value="assigned tasks")
    monkeypatch.setattr(telegram, "_bind_chat", redeem)
    monkeypatch.setattr(telegram, "_task_list_reply", list_tasks)

    token = "A" * 43
    assert await telegram.webhook_reply(update("/start " + token, chat_type="group")) is None
    assert await telegram.webhook_reply(update("Мои поручения", author_id=11)) is None
    assert await telegram.webhook_reply(update("Мои поручения", is_bot=True)) is None
    assert await telegram.webhook_reply(update("/unknown")) is None
    redeem.assert_not_awaited()
    list_tasks.assert_not_awaited()

    assert await telegram.webhook_reply(update("/start " + token)) == (101, "connected")
    assert await telegram.webhook_reply(update("Мои поручения")) == (101, "assigned tasks")
    redeem.assert_awaited_once_with(101, token)
    list_tasks.assert_awaited_once_with(101, "Мои поручения")


@pytest.mark.asyncio
async def test_webhook_rejects_disabled_unsigned_and_malformed_updates(monkeypatch):
    app = FastAPI()
    app.include_router(api.router)
    ready = False
    monkeypatch.setattr(api, "telegram_ready", lambda: ready)
    monkeypatch.setattr(api, "settings", type("WebhookSettings", (), {"TASK_TELEGRAM_POLLING": False})())
    monkeypatch.setattr(api, "setting_secret", lambda name: "test-secret")
    handler = AsyncMock(return_value=(101, "connected"))
    sender = AsyncMock()
    monkeypatch.setattr(api, "webhook_reply", handler)
    monkeypatch.setattr(api, "send_message", sender)
    address = "/task-telegram/webhook"
    auth = {"X-Telegram-Bot-Api-Secret-Token": "test-secret"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post(address, json={}, headers=auth)).status_code == 404
        ready = True
        assert (await client.post(address, json={})).status_code == 403
        assert (await client.post(address, json=[], headers=auth)).status_code == 400
        assert (await client.post(address, content=b"x" * (api.MAX_UPDATE_BYTES + 1), headers=auth)).status_code == 413
        handler.assert_not_awaited()
        sender.assert_not_awaited()
        assert (await client.post(address, json=update("/start"), headers=auth)).json() == {"ok": True}
    assert sender.await_args.args[1:] == (101, "connected")


@pytest.mark.parametrize(("status", "data", "failure", "retry"), [
    (200, {"ok": True}, None, None),
    (429, {"parameters": {"retry_after": 25}}, "rate_limited", 25),
    (403, {"ok": False}, "bot_blocked", None),
    (502, {"ok": False}, "delivery_unknown", None),
])
@pytest.mark.asyncio
async def test_outgoing_outcomes_are_classified(monkeypatch, status, data, failure, retry):
    monkeypatch.setattr(telegram, "setting_secret", lambda name: "test-token")
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(status, json=data))) as client:
        if failure is None:
            await telegram.send_message(client, 101, "новое")
        else:
            with pytest.raises(telegram.DeliveryError) as found:
                await telegram.send_message(client, 101, "новое")
            assert (found.value.code, found.value.retry_after) == (failure, retry)
            assert "test-token" not in repr(found.value)


def test_assignment_shows_due_date_and_comment():
    message = telegram.format_assignment({
        "task_title": "Проверить <срок>", "description": "Согласовать & отправить", "related_contract": "1",
        "due_date": date(2026, 12, 4), "priority": "high",
    }, today=date(2026, 12, 3))
    assert message.startswith("📋 <b>Новое поручение</b>\n\n🔴 ")
    assert "<b>Проверить &lt;срок&gt;</b>" in message
    assert "\n\nКомментарий:\nСогласовать &amp; отправить" in message
    assert "Срок: <b>04.12.2026</b>" in message


def test_task_list_formats_priorities_and_optional_deadlines():
    message = telegram.format_task_list([
        {"task_title": "Смета", "priority": "medium", "due_date": date(2026, 12, 14)},
        {"task_title": "Архив", "priority": "low", "due_date": None},
    ], "Мои поручения", today=date(2026, 12, 3))
    assert "🟡 <b>Смета</b>\n📅 14.12.2026" in message
    assert "🟢 <b>Архив</b>\nСрок не указан" in message


def test_full_cards_preserve_comment_and_offer_the_next_page():
    row = {
        "task_title": "Договор", "priority": "low", "due_date": date(2026, 12, 4),
        "status": "in_progress", "description": "🙂" * 2500 + "<конец>", "related_contract": "А & Б",
    }
    messages = telegram.format_task_cards([row] * 7, deadlines=False, page=1, today=date(2026, 12, 3))
    assert "Мои поручения" in messages[0]
    assert "Статус: В работе" in messages[0]
    assert "А &amp; Б" in messages[0]
    assert sum(message.count("🙂") for message in messages) == 2500 * 6
    assert "&lt;конец&gt;" in messages[1]
    assert "/tasks 2" in messages[-1]
    nearest = telegram.format_task_cards([row] * 7, deadlines=True, page=1, today=date(2026, 12, 3))
    assert nearest[0].startswith("<b>Ближайшие сроки</b>")
    assert sum(message.count("🙂") for message in nearest) == 2500 * 3


@pytest.mark.asyncio
async def test_poll_updates_acknowledges_offset_and_handles_webhook_conflict(monkeypatch, caplog):
    import json
    import logging

    monkeypatch.setattr(telegram, "setting_secret", lambda name: "test-token")
    caplog.set_level(logging.INFO, logger="httpx")
    seen = []

    def respond(request):
        if request.url.host == "example.test":
            return httpx.Response(200)
        payload = json.loads(request.content)
        seen.append(payload)
        if payload.get("offset") == 11:
            return httpx.Response(409, json={"ok": False})
        return httpx.Response(200, json={"ok": True, "result": [{"update_id": 10}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        assert await telegram._poll_updates(client, None) == [{"update_id": 10}]
        with pytest.raises(telegram.DeliveryError, match="poll_conflict"):
            await telegram._poll_updates(client, 11)
        await client.get("https://example.test/other")
    assert seen[:2] == [
        {"timeout": 20, "allowed_updates": ["message"]},
        {"timeout": 20, "allowed_updates": ["message"], "offset": 11},
    ]
    assert "test-token" not in caplog.text
    assert "https://example.test/other" in caplog.text
