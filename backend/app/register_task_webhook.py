"""Register the task webhook without putting secrets in arguments or output."""
import argparse
import logging
from urllib.parse import urlsplit

import httpx

from app.core.config import settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="Public HTTPS origin of the API")
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.path not in ("", "/") or origin.query or origin.fragment:
        parser.error("Use a public HTTPS origin without a path or credentials")
    if not settings.TASK_TELEGRAM_ENABLED:
        parser.error("Configure and enable the server-side Telegram settings first")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    token = settings.TASK_TELEGRAM_BOT_TOKEN.get_secret_value()
    secret = settings.TASK_TELEGRAM_WEBHOOK_SECRET.get_secret_value()
    with httpx.Client(timeout=12) as client:
        try:
            api = f"https://api.telegram.org/bot{token}"
            bot = client.get(f"{api}/getMe")
            if not bot.is_success or bot.json().get("result", {}).get("username", "").lower() != settings.TASK_TELEGRAM_BOT_USERNAME.lower():
                raise SystemExit("Telegram bot username does not match server configuration")
            result = client.post(f"{api}/setWebhook", json={
                "url": args.origin.rstrip("/") + settings.API_V1_STR + "/task-telegram/webhook",
                "secret_token": secret,
                "allowed_updates": ["message"],
            })
            if not result.is_success or result.json().get("ok") is not True:
                raise SystemExit("Telegram rejected webhook registration")
        except (httpx.RequestError, ValueError):
            raise SystemExit("Telegram could not be reached or returned an invalid response") from None
    print("Telegram webhook registered")


if __name__ == "__main__":
    main()
