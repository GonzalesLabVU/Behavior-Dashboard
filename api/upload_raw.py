import json
import os
from datetime import datetime
from itertools import zip_longest

import gspread
from flask import Flask, jsonify, request
from google.oauth2.service_account import Credentials
from gspread.utils import rowcol_to_a1


app = Flask(__name__)

API_SCOPES = ["https://www.googleapis.com/auth/spreadsheets",
              "https://www.googleapis.com/auth/drive"]
DATE_FORMATS = ("%m/%d/%Y", "%m.%d.%Y", "%Y-%m-%d")
SHEET_MAP = (
    ("evt", "Event"),
    ("enc", "Encoder"),
    ("img", "Imaging"),
    ("meta", "Metadata")
    )
LOCK_TAG = "------ LOCK ------"
INVALID_ANIMALS = {"", "DEV", "UNKNOWN"}


class ConfigError(ValueError):
    pass


class WorkbookLockedError(RuntimeError):
    pass


# ------------------------------------
# Request / Auth Helpers
# ------------------------------------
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


# ------------------------------------
# Backup File Parsing
# ------------------------------------
def _text(value):
    return "" if value is None else str(value).strip()


def _normalize_date(value):
    text = _text(value)

    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).strftime("%m/%d/%Y")
        except ValueError:
            continue

    return text


def _event_encoder_payload(payload):
    payload = payload if isinstance(payload, dict) else {}
    timestamps = list(payload.get("timestamps") or [])
    values = list(payload.get("values") or [])

    if len(timestamps) != len(values):
        raise ValueError("timestamps and values have different lengths")

    return {"timestamps": timestamps, "values": values}


def _image_payload(payload):
    payload = payload if isinstance(payload, dict) else {}

    return {
        "start_ts": list(payload.get("start_ts") or []),
        "stop_ts": list(payload.get("stop_ts") or [])
        }


def _session_key(session):
    meta = session['meta']

    return (
        _normalize_date(meta.get("date")),
        _text(meta.get("animal")),
        _text(meta.get("phase"))
        )


def _parse_session(data):
    if not isinstance(data, dict):
        raise ValueError("unexpected JSON structure")

    if not isinstance(data.get('meta'), dict) or not isinstance(data.get('evt'), dict):
        raise ValueError("not a complete session file (missing meta or evt)")

    try:
        session = {
            "meta": dict(data['meta']),
            "evt": _event_encoder_payload(data.get('evt')),
            "enc": _event_encoder_payload(data.get('enc')),
            "img": _image_payload(data.get('img'))
            }
    except TypeError as exc:
        raise ValueError("malformed session data") from exc

    date, animal, phase = _session_key(session)
    if not date or not animal or not phase:
        raise ValueError("missing date, animal, or phase")

    if animal.upper() in INVALID_ANIMALS:
        raise ValueError(f'sessions for animal "{animal}" are not saved to Google Sheets')

    has_data = (session['evt']['timestamps']
                or session['enc']['timestamps']
                or session['img']['start_ts']
                or session['img']['stop_ts'])
    if not has_data:
        raise ValueError("session contains no event, encoder, or imaging data")

    session['meta']['date'] = date
    session['meta']['animal'] = animal
    session['meta']['phase'] = phase

    return session


# ------------------------------------
# Build Rows
# ------------------------------------
def _cell(value):
    if value is None:
        return ""

    if isinstance(value, (str, int, float, bool)):
        return value

    return str(value)


def _two_col(payload):
    return [[_cell(ts), _cell(val)] for ts, val in zip(payload['timestamps'], payload['values'])]


def _build_img_rows(img):
    out = []

    for t1, t2 in zip_longest(img['start_ts'], img['stop_ts'], fillvalue=None):
        if t1 is not None:
            out.append([str(t1), "start"])
        if t2 is not None:
            out.append([str(t2), "stop"])

    return out


def _build_meta_rows(meta):
    cfg = meta.get("trial_config") or []

    def _from_cfg(pred):
        return [c['trial'] for c in cfg if isinstance(c, dict) and pred(c)]

    def _list_or_cfg(key, pred):
        value = meta.get(key)
        return value if isinstance(value, list) else _from_cfg(pred)

    k1 = meta.get("K1")

    meta_pairs = [
        ("client", _text(meta.get("client"))),
        ("imaging_active", bool(meta.get("imaging_active", False))),
        ("ephys_active", bool(meta.get("ephys_active", False))),
        ("K1", 5 if k1 is None else k1),
        ("K2", meta.get("K2")),
        ("easy_trials", _list_or_cfg("easy_trials", lambda c: c.get("is_easy") is True)),
        ("normal_trials", _list_or_cfg("normal_trials", lambda c: c.get("is_easy") is False)),
        ("left_targets", _list_or_cfg("left_targets", lambda c: c.get("side") == "L")),
        ("right_targets", _list_or_cfg("right_targets", lambda c: c.get("side") == "R")),
        ("both_targets", _list_or_cfg("both_targets", lambda c: c.get("side") == "B")),
        ]
    out = []

    for key, value in meta_pairs:
        if isinstance(value, (list, tuple)):
            if len(value) == 0:
                out.append([key, "None"])
            else:
                out.append([key, value[0]])
                for v in value[1:]:
                    out.append(["", v])
        else:
            out.append([key, "" if value is None else value])

    return out


# ------------------------------------
# Google Sheets Writing
# ------------------------------------
def _quote_sheet(title):
    return "'" + str(title).replace("'", "''") + "'"


def _inspect_workbook(workbook):
    """
    One worksheet listing + one batched read: data-sheet
    headers (rows 1-2) and the lock check
    """
    data_titles = {title for _, title in SHEET_MAP}
    worksheets = {ws.title: ws for ws in workbook.worksheets()}
    headers = {}

    ranges = [
        f"{_quote_sheet(title)}!{'1:2' if title in data_titles else 'A1'}"
        for title in worksheets
        ]
    if not ranges:
        return worksheets, headers

    response = workbook.values_batch_get(ranges)

    for title, value_range in zip(worksheets, response.get("valueRanges", [])):
        values = value_range.get("values") or []

        if title in data_titles:
            headers[title] = values
        elif values and values[0] and _text(values[0][0]) == LOCK_TAG:
            raise WorkbookLockedError("Workbook is locked by another save in progress; try again shortly")

    return worksheets, headers


def _find_cols(header, target):
    target_date, target_animal, target_phase = target

    row1 = header[0] if len(header) > 0 else []
    row2 = header[1] if len(header) > 1 else []

    max_col = len(row2)
    if max_col <= 0:
        return 1, False

    for c in range(1, max_col + 1, 2):
        d_val = _text(row1[c-1] if (c-1) < len(row1) else "")
        a_val = _text(row2[c-1] if (c-1) < len(row2) else "")
        p_val = _text(row2[c] if c < len(row2) else "")

        if (d_val, a_val, p_val) == (target_date, target_animal, target_phase):
            return c, True

    return (((max_col + 1) // 2) * 2) + 1, False


def _batch_write_cols(workbook, title, start_col, data, chunk_rows=2000, group_chunks=10):
    req = []

    for i in range(0, len(data), chunk_rows):
        chunk = data[i:i + chunk_rows]
        r1 = i + 1
        r2 = r1 + len(chunk) - 1

        req.append({
            "range": f"{_quote_sheet(title)}!{rowcol_to_a1(r1, start_col)}:{rowcol_to_a1(r2, start_col + 1)}",
            "values": chunk
            })

        if len(req) >= group_chunks:
            workbook.values_batch_update(body={"valueInputOption": "RAW", "data": req})
            req = []

    if req:
        workbook.values_batch_update(body={"valueInputOption": "RAW", "data": req})


def _align_left(workbook, ws, r1, c1, r2, c2):
    workbook.batch_update({
        "requests": [{
            "repeatCell": {
                "range": {
                    "sheetId": ws.id,
                    "startRowIndex": r1 - 1,
                    "endRowIndex": r2,
                    "startColumnIndex": c1 - 1,
                    "endColumnIndex": c2
                    },
                    "cell": {"userEnteredFormat": {"horizontalAlignment": "LEFT"}},
                    "fields": "userEnteredFormat.horizontalAlignment"
                }
            }]
        })


def _plan_session(worksheets, headers, session):
    date, animal, phase = _session_key(session)
    target = (date, f"Animal {animal}", f"Phase {phase}")

    datasets = {
        "evt": _two_col(session['evt']),
        "enc": _two_col(session['enc']),
        "img": _build_img_rows(session['img']),
        "meta": _build_meta_rows(session['meta'])
        }
    plan = []

    for dtype, title in SHEET_MAP:
        rows = datasets[dtype]
        if not rows:
            continue

        ws = worksheets.get(title)
        start_col, exists = _find_cols(headers.get(title, []), target) if ws is not None else (1, False)
        plan.append((dtype, title, ws, start_col, exists, rows))

    return plan


def _write_plan(workbook, session, plan):
    date, animal, phase = _session_key(session)
    header = [[date, ""], [f"Animal {animal}", f"Phase {phase}"], ["", ""]]

    for dtype, title, ws, start_col, exists, rows in plan:
        if ws is None:
            ws = workbook.add_worksheet(title=title, rows=200, cols=26)

        data = header + rows

        if ws.col_count < start_col + 1:
            ws.add_cols(start_col + 1 - ws.col_count)
        if ws.row_count < len(data):
            ws.add_rows(len(data) - ws.row_count)

        if exists:
            ws.batch_clear([f"{rowcol_to_a1(1, start_col)}:{rowcol_to_a1(ws.row_count, start_col + 1)}"])

        _batch_write_cols(workbook, ws.title, start_col, data)

        if dtype == "meta":
            _align_left(workbook, ws, 1, start_col, len(data), start_col + 1)


# ------------------------------------
# API Routing
# ------------------------------------
@app.route("/api/upload_raw", methods=["POST"])
@app.route("/api/upload_json", methods=["POST"])


def upload_json():
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Request body must be JSON"}), 400

        action = _text(payload.get("action")) or "upload"
        if action not in ("check", "upload"):
            return jsonify({"error": f'Unknown action "{action}"'}), 400

        workbook_id = parse_workbook_id(_request_value("workbookUrl", "workbook_url", "workbookId", "workbook_id"))
        if not workbook_id:
            return jsonify({"error": "Select a target workbook"}), 400

        try:
            session = _parse_session(payload.get("session"))
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400

        date, animal, phase = _session_key(session)
        key = {"date": date, "animal": animal, "phase": phase}

        client = build_client_from_info(_load_service_account_info())
        workbook = client.open_by_key(workbook_id)

        worksheets, headers = _inspect_workbook(workbook)
        plan = _plan_session(worksheets, headers, session)
        exists = any(item[4] for item in plan)

        if action == "check":
            return jsonify({"ok": True, "key": key, "exists": exists})

        if exists and payload.get("overwrite") is not True:
            return jsonify({"ok": True, "status": "exists", "key": key})

        _write_plan(workbook, session, plan)

        return jsonify({"ok": True, "status": "uploaded", "key": key})
    except WorkbookLockedError as exc:
        return jsonify({"error": str(exc)}), 409
    except ConfigError as exc:
        return jsonify({"error": str(exc)}), 500
    except gspread.exceptions.APIError as exc:
        status = getattr(exc.response, "status_code", 500)
        if status == 429:
            return jsonify({"error": "Google Sheets rate limit reached"}), 429

        return jsonify({"error": str(exc)}), 500
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500