import io
import json
import os
import re
import uuid
import zipfile
from collections import Counter
from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime

import gspread
from flask import Flask, jsonify, make_response, request
from google.oauth2.service_account import Credentials
from gspread.utils import rowcol_to_a1

app = Flask(__name__)

API_SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
DATE_FORMATS = ("%m/%d/%Y", "%m.%d.%Y", "%Y-%m-%d")
EMPTY_EVENT_PAYLOAD = {"timestamps": [], "values": []}
EMPTY_IMAGE_PAYLOAD = {"start_ts": [], "stop_ts": []}
EMPTY_RAW_PAYLOAD = {
    "evt": {"timestamps": [], "values": []},
    "cap": {"timestamps": [], "values": []},
}
SHEET_NAMES = {
    "evt": "Event",
    "enc": "Encoder",
    "img": "Imaging",
    "meta": "Metadata",
}


class ConfigError(ValueError):
    pass


def _load_service_account_info():
    raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        raise ConfigError("Missing GOOGLE_SERVICE_ACCOUNT_JSON environment variable")

    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ConfigError("GOOGLE_SERVICE_ACCOUNT_JSON must be valid JSON") from exc


def _request_value(*keys):
    payload = request.get_json(silent=True)
    if isinstance(payload, dict):
        for key in keys:
            value = payload.get(key)
            if value is not None and str(value).strip():
                return str(value).strip()

    for source in (request.form, request.args):
        for key in keys:
            value = source.get(key)
            if value is not None and str(value).strip():
                return str(value).strip()

    return ""


def _norm(value):
    return str(value or "").strip()


def _date_for_filename(value):
    text = str(value or "").strip()
    return text.replace("/", ".").replace("-", ".")


def _sanitize_filename_part(value):
    return re.sub(r'[<>:"/\\\\|?*]+', "_", str(value or "").strip())


def _worksheet_cell(values, row_idx, col_idx):
    try:
        row = values[row_idx]
    except IndexError:
        return ""

    return row[col_idx] if col_idx < len(row) else ""


def _discover_session_blocks_from_values(values):
    max_col = max((len(row) for row in values[:2]), default=0)
    if max_col <= 0:
        return []

    blocks = []
    for start_col in range(1, max_col + 1, 2):
        date_val = _norm(_worksheet_cell(values, 0, start_col - 1))
        animal_val = _norm(_worksheet_cell(values, 1, start_col - 1))
        phase_val = _norm(_worksheet_cell(values, 1, start_col))

        if not date_val and not animal_val and not phase_val:
            continue
        if not animal_val.startswith("Animal "):
            continue
        if not phase_val.startswith("Phase "):
            continue

        blocks.append({
            "date": date_val,
            "session_id": _norm(_worksheet_cell(values, 0, start_col)),
            "animal": animal_val.replace("Animal ", "", 1).strip(),
            "phase": phase_val.replace("Phase ", "", 1).strip(),
            "start_col": start_col,
        })

    return blocks


def _block_key(block):
    date = _norm(block.get("date"))
    parsed = _parse_session_date(date)

    return (
        parsed.strftime("%m/%d/%Y") if parsed != datetime.max else date,
        str(block.get("animal", "")).strip(),
        str(block.get("phase", "")).strip(),
        _norm(block.get("session_id"))
    )


def _group_sessions(worksheet_values, workbook_id):
    groups = {}
    reserved = set()
    ambiguous = set()

    for sheet, values in worksheet_values.items():
        counts = Counter()

        for block in _discover_session_blocks_from_values(values):
            key = _block_key(block)
            occurrence = counts[key]

            counts[key] += 1

            if occurrence:
                ambiguous.add(key)

            if key[3]:
                reserved.add(key[3].casefold())

            groups.setdefault((key, occurrence), {})[sheet] = block

    used = set()

    def sort_key(item):
        key, occurrence = item
        return (_parse_session_date(key[0]), *key[1:], occurrence)

    for key, occurrence in sorted(groups, key=sort_key):
        sid = key[3]

        if not sid or sid.casefold() in used:
            attempt = 0

            while True:
                seed = json.dumps([workbook_id, key, occurrence, attempt])
                sid = uuid.uuid5(uuid.NAMESPACE_URL, seed).hex

                if sid.casefold() not in reserved and sid.casefold() not in used:
                    break

                attempt += 1

        used.add(sid.casefold())
        yield key, sid, groups[key, occurrence], key in ambiguous


def _parse_jsonish_value(value):
    if value is None:
        return None

    text = str(value).strip()
    text_lower = text.lower()

    if text == "":
        return ""
    if text_lower == "none":
        return None
    if text_lower == "true":
        return True
    if text_lower == "false":
        return False

    try:
        if text.isdigit() or (text.startswith("-") and text[1:].isdigit()):
            return int(text)
    except Exception:
        pass

    try:
        return float(text)
    except Exception:
        return text


def _parse_session_date(value):
    text = str(value or "").strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt)
        except Exception:
            continue
    return datetime.max


def _parse_event_like_rows(rows, stop_at_blank_timestamp=False):
    timestamps = []
    values = []
    started = False

    for row in rows:
        ts = row[0] if len(row) > 0 else ""
        value = row[1] if len(row) > 1 else ""

        if stop_at_blank_timestamp and _norm(ts) == "":
            if started:
                break
            if _norm(value) == "":
                continue

        if _norm(ts) == "" and _norm(value) == "":
            continue

        started = True
        timestamps.append(str(ts))
        values.append(value)

    return {"timestamps": timestamps, "values": values}


def _parse_img_rows(rows):
    start_ts = []
    stop_ts = []

    for row in rows:
        ts = row[0] if len(row) > 0 else ""
        kind = _norm(row[1] if len(row) > 1 else "")

        if _norm(ts) == "":
            continue
        if kind == "start":
            start_ts.append(str(ts))
        elif kind == "stop":
            stop_ts.append(str(ts))

    return {"start_ts": start_ts, "stop_ts": stop_ts}


def _parse_meta_rows(rows):
    out = {}
    current_key = None

    for row in rows:
        left = row[0] if len(row) > 0 else ""
        right = row[1] if len(row) > 1 else ""

        left_text = _norm(left)
        right_value = _parse_jsonish_value(right)

        if left_text:
            current_key = left_text
            if current_key in out:
                if not isinstance(out[current_key], list):
                    out[current_key] = [out[current_key]]
                out[current_key].append(right_value)
            else:
                out[current_key] = right_value
        else:
            if current_key is None:
                continue
            if not isinstance(out[current_key], list):
                if out[current_key] in (None, "", "None"):
                    out[current_key] = []
                else:
                    out[current_key] = [out[current_key]]
            out[current_key].append(right_value)

    for key, value in list(out.items()):
        if value == "None":
            out[key] = []

    return out


def _read_block_rows_from_values(values, start_col, stop_at_first_blank=False):
    if start_col < 1:
        return []

    if not stop_at_first_blank:
        out = []
        for row_idx in range(3, len(values)):
            out.append([
                _worksheet_cell(values, row_idx, start_col - 1),
                _worksheet_cell(values, row_idx, start_col),
            ])

        while out and all(_norm(cell) == "" for cell in out[-1]):
            out.pop()
        return out

    out = []
    started = False
    for row_idx in range(3, len(values)):
        row = [
            _worksheet_cell(values, row_idx, start_col - 1),
            _worksheet_cell(values, row_idx, start_col),
        ]
        if all(_norm(cell) == "" for cell in row):
            if started:
                break
            continue
        started = True
        out.append(row)

    return out


@dataclass
class SessionData:
    meta: dict = field(default_factory=dict)
    evt: dict = field(default_factory=lambda: deepcopy(EMPTY_EVENT_PAYLOAD))
    enc: dict = field(default_factory=lambda: deepcopy(EMPTY_EVENT_PAYLOAD))
    img: dict = field(default_factory=lambda: deepcopy(EMPTY_IMAGE_PAYLOAD))
    raw: dict = field(default_factory=lambda: deepcopy(EMPTY_RAW_PAYLOAD))


def build_client_from_info(service_account_info):
    creds = Credentials.from_service_account_info(service_account_info, scopes=API_SCOPES)
    return gspread.authorize(creds)


def parse_workbook_id(value):
    value = str(value or "").strip()
    marker = "/d/"

    if marker in value:
        tail = value.split(marker, 1)[1]
        return tail.split("/", 1)[0]

    return value


def load_sessions_from_workbook(client, workbook_id):
    workbook = client.open_by_key(workbook_id)

    worksheets = {}
    for key, title in SHEET_NAMES.items():
        try:
            worksheets[key] = workbook.worksheet(title)
        except gspread.exceptions.WorksheetNotFound:
            worksheets[key] = None

    if not any(ws is not None for ws in worksheets.values()):
        return []

    def _quote_sheet(title):
        return "'" + str(title).replace("'", "''") + "'"

    ranges = []
    range_keys = []
    for key, worksheet in worksheets.items():
        if worksheet is None:
            continue
        ranges.append(f"{_quote_sheet(worksheet.title)}!A1:{rowcol_to_a1(worksheet.row_count, worksheet.col_count)}")
        range_keys.append(key)

    worksheet_values = {key: [] for key in worksheets}
    if ranges:
        response = workbook.values_batch_get(ranges)
        for key, value_range in zip(range_keys, response.get("valueRanges", [])):
            worksheet_values[key] = value_range.get("values", []) or []

    sessions = []

    for key, sid, parts, uncertain in _group_sessions(worksheet_values, workbook_id):
        date_str, animal, phase, _ = key

        session = SessionData()

        evt_block = parts.get("evt")
        if evt_block is not None:
            rows = _read_block_rows_from_values(
                worksheet_values["evt"],
                evt_block["start_col"],
                stop_at_first_blank=True,
            )
            session.evt = _parse_event_like_rows(rows, stop_at_blank_timestamp=True)

        enc_block = parts.get("enc")
        if enc_block is not None:
            rows = _read_block_rows_from_values(worksheet_values["enc"], enc_block["start_col"])
            session.enc = _parse_event_like_rows(rows, stop_at_blank_timestamp=True)

        img_block = parts.get("img")
        if img_block is not None:
            rows = _read_block_rows_from_values(worksheet_values["img"], img_block["start_col"])
            session.img = _parse_img_rows(rows)

        meta_block = parts.get("meta")
        if meta_block is not None:
            rows = _read_block_rows_from_values(worksheet_values["meta"], meta_block["start_col"])
            session.meta.update(_parse_meta_rows(rows))

        session.meta.update(date=date_str,
                            animal=animal,
                            phase=phase,
                            workbook_id=workbook_id,
                            session_id=sid)

        if uncertain:
            session.meta['export_warning'] = "Repeated session key; verify left-to-right matching across worksheets"

        sessions.append(session)

    return sessions


def build_payload(session):
    payload = {
        "meta": deepcopy(session.meta),
        "evt": {
            "timestamps": list(session.evt.get("timestamps", []) or []),
            "values": list(session.evt.get("values", []) or []),
        },
        "enc": {
            "timestamps": list(session.enc.get("timestamps", []) or []),
            "values": list(session.enc.get("values", []) or []),
        },
    }

    img = {
        "start_ts": list(session.img.get("start_ts", []) or []),
        "stop_ts": list(session.img.get("stop_ts", []) or []),
    }
    if img["start_ts"] or img["stop_ts"]:
        payload["img"] = img

    payload["raw"] = deepcopy(
        session.raw
        or EMPTY_RAW_PAYLOAD
    )

    return payload


def build_output_name(session):
    date_part = _sanitize_filename_part(_date_for_filename(session.meta.get("date", "")))
    animal_part = _sanitize_filename_part(session.meta.get("animal", ""))
    phase_part = _sanitize_filename_part(session.meta.get("phase", ""))

    sid = _sanitize_filename_part(session.meta['session_id'])

    return f"{date_part}_animal={animal_part}_phase={phase_part}_id={sid}.json"


def download_json_as_zip_bytes(workbook_value, service_account_info):
    workbook_id = parse_workbook_id(workbook_value)
    if not workbook_id:
        raise ValueError("A valid workbook ID or spreadsheet URL is required")

    client = build_client_from_info(service_account_info)
    sessions = load_sessions_from_workbook(client, workbook_id)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        names = set()

        for session in sessions:
            filename = build_output_name(session)
            stem = filename[:-5]
            suffix = 2

            while filename.casefold() in names:
                filename = f"{stem}_{suffix}.json"
                suffix += 1

            names.add(filename.casefold())
            payload = build_payload(session)

            zf.writestr(filename, json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

    buf.seek(0)
    return buf.read(), len(sessions)


@app.route("/api/download_raw", methods=["POST"])
@app.route("/api/download_json", methods=["POST"])
def download_json():
    try:
        workbook_value = _request_value("workbookUrl", "workbook_url", "workbookId", "workbook_id")
        if not workbook_value:
            return jsonify({"error": "Missing workbookUrl"}), 400

        service_account_info = _load_service_account_info()
        zip_bytes, count = download_json_as_zip_bytes(workbook_value, service_account_info)

        response = make_response(zip_bytes)
        response.headers["Content-Type"] = "application/zip"
        response.headers["Content-Disposition"] = 'attachment; filename="sessions.zip"'
        response.headers["X-Session-Count"] = str(count)
        return response
    except ConfigError as exc:
        return jsonify({"error": str(exc)}), 500
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
