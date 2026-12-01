"""Shared Google Sheets helpers for the Enterprise Hub template builders."""

from __future__ import annotations

import requests
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials

SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]


class Sheets:
    def __init__(self, credentials_path: str):
        creds = Credentials.from_service_account_file(credentials_path, scopes=SCOPES)
        creds.refresh(Request())
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Bearer {creds.token}"

    def get(self, spreadsheet_id: str) -> dict:
        response = self.session.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
            params={"fields": "spreadsheetId,properties(title,locale),sheets(properties(sheetId,title))"},
        )
        response.raise_for_status()
        return response.json()

    def layout(self, spreadsheet_id: str) -> list[dict]:
        response = self.session.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
            params={"fields": "sheets(properties(sheetId,title),merges,conditionalFormats)"},
        )
        response.raise_for_status()
        return response.json().get("sheets", [])

    def batch(self, spreadsheet_id: str, requests_: list[dict]) -> dict:
        if not requests_:
            return {}
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}:batchUpdate",
            json={"requests": requests_},
        )
        if response.status_code != 200:
            raise RuntimeError(f"batchUpdate failed: {response.status_code} {response.text[:2000]}")
        return response.json()

    def values(self, spreadsheet_id: str, data: list[dict], value_input_option: str = "USER_ENTERED") -> dict:
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values:batchUpdate",
            json={"valueInputOption": value_input_option, "data": data},
        )
        if response.status_code != 200:
            raise RuntimeError(f"values failed: {response.status_code} {response.text[:2000]}")
        return response.json()

    def rename_spreadsheet(self, spreadsheet_id: str, title: str) -> None:
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}:batchUpdate",
            json={"requests": [{"updateSpreadsheetProperties": {
                "properties": {"title": title, "locale": "ru_RU"},
                "fields": "title,locale",
            }}]},
        )
        if response.status_code != 200:
            raise RuntimeError(f"rename failed: {response.status_code} {response.text[:2000]}")


def rgb(hex_color: str) -> dict:
    value = hex_color.lstrip("#")
    return {channel: int(value[i * 2:i * 2 + 2], 16) / 255 for i, channel in enumerate(("red", "green", "blue"))}


def cell_format(**kwargs) -> dict:
    fmt: dict = {}
    if "bg" in kwargs:
        fmt["backgroundColor"] = rgb(kwargs.pop("bg"))
    if "fg" in kwargs:
        fmt.setdefault("textFormat", {})["foregroundColor"] = rgb(kwargs.pop("fg"))
    for key in ("bold", "italic", "fontSize", "fontFamily"):
        if key in kwargs:
            fmt.setdefault("textFormat", {})[key] = kwargs.pop(key)
    for key in ("horizontalAlignment", "verticalAlignment", "wrapStrategy"):
        if key in kwargs:
            fmt[key] = kwargs.pop(key)
    if kwargs:
        raise TypeError(f"unknown format keys: {kwargs}")
    return fmt


def repeat(range_: dict, fmt: dict, fields: str | None = None) -> dict:
    if fields is None:
        fields = "userEnteredFormat(" + ",".join(fmt.keys()) + ")"
    return {"repeatCell": {"range": range_, "cell": {"userEnteredFormat": fmt}, "fields": fields}}


def grid(sheet_id: int, start_row: int, end_row: int, start_col: int = 0, end_col: int = 20) -> dict:
    return {"sheetId": sheet_id, "startRowIndex": start_row, "endRowIndex": end_row,
            "startColumnIndex": start_col, "endColumnIndex": end_col}


def apply_layout(
    api: Sheets,
    spreadsheet_id: str,
    requests_: list[dict],
    *,
    skip_existing_merges: bool = True,
    replace_conditional_formats: bool = True,
) -> None:
    """Apply formatting without stacking duplicate merges or CF rules."""
    layout = api.layout(spreadsheet_id)
    existing_merges: dict[int, set[tuple[int, int, int, int]]] = {}
    cf_deletes: list[dict] = []
    for sheet in layout:
        sid = sheet["properties"]["sheetId"]
        existing_merges[sid] = {
            (m["startRowIndex"], m["endRowIndex"], m["startColumnIndex"], m["endColumnIndex"])
            for m in sheet.get("merges", [])
        }
        if replace_conditional_formats:
            for _ in sheet.get("conditionalFormats", []):
                cf_deletes.append({"deleteConditionalFormatRule": {"sheetId": sid, "index": 0}})

    filtered: list[dict] = []
    for request in requests_:
        if skip_existing_merges and "mergeCells" in request:
            r = request["mergeCells"]["range"]
            key = (r["startRowIndex"], r["endRowIndex"], r["startColumnIndex"], r["endColumnIndex"])
            if key in existing_merges.get(r["sheetId"], set()):
                continue
        filtered.append(request)

    api.batch(spreadsheet_id, cf_deletes + filtered)
