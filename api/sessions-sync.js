import { google } from "googleapis";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const SESSIONS_SHEET_NAME = "Recent Sessions";
const EVENT_SHEET_NAME = "Event";
const METADATA_SHEET_NAME = "Metadata";

const MAX_ROWS = 100;                   // rows of "Recent Sessions" that poll-read.js returns
const MAX_NEW_ROWS = 100;               // most sessions added by one sync
const FALLBACK_LOOKBACK_DAYS = 30;      // used only when "Recent Sessions" is empty
const RANGES_PER_BATCH = 40;            // keeps each batchGet URL comfortably short
const INVALID_ANIMALS = new Set(["", "DEV", "UNKNOWN"]);
const PLATFORMS = new Set(["imaging", "behavior", "development"]);

const DATE_RE = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2}|\d{4})$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm)?$/i;

function getServiceAccountInfo() {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

    if (!raw) {
        throw new Error("Missing GOOGLE_SERVICE_ACCOUNT_JSON");
    }

    return JSON.parse(raw);
}

async function getSheetsClient() {
    const info = getServiceAccountInfo();
    const auth = new google.auth.JWT({
        email: info.client_email,
        key: info.private_key.replace(/\\n/g, "\n"),
        scopes: SCOPES
    });

    await auth.authorize();

    return google.sheets({
        version: "v4",
        auth
    });
}

function parseWorkbookId(value) {
    const text = String(value ?? "").trim();
    const match = /\/d\/([a-zA-Z0-9_-]+)/.exec(text);

    if (match) return match[1];

    return /^[a-zA-Z0-9_-]{20,}$/.test(text) ? text : "";
}

function quoteSheet(title) {
    return `'${String(title).replace(/'/g, "''")}'`;
}

function columnLetter(n) {
    let letters = "";

    for (let value = n; value > 0; value = Math.floor((value - 1) / 26)) {
        letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
    }

    return letters;
}

function cell(row, colIndex) {
    const values = Array.isArray(row) ? row : [];
    return values[colIndex] === undefined || values[colIndex] === null
        ? ""
        : String(values[colIndex]);
}

function pad2(n) {
    return String(n).padStart(2, "0");
}

/* ---------- date / time helpers ---------- */

function parseDate(value) {
    const text = String(value ?? "").trim();
    let match = DATE_RE.exec(text);

    if (match) {
        const year = Number(match[3]) + (match[3].length === 2 ? 2000 : 0);
        return validDate({ y: year, m: Number(match[1]), d: Number(match[2]) });
    }

    match = ISO_DATE_RE.exec(text);

    return match
        ? validDate({ y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) })
        : null;
}

function validDate(date) {
    return date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= 31 ? date : null;
}

function dayNumber(date) {
    return Math.floor(Date.UTC(date.y, date.m - 1, date.d) / 86400000);
}

function parseTime(value) {
    const match = TIME_RE.exec(String(value ?? "").trim());

    if (!match) return null;

    let hours = Number(match[1]);
    const suffix = (match[4] || "").toLowerCase();

    if (suffix) hours = (hours % 12) + (suffix === "pm" ? 12 : 0);

    return hours * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
}

function normalizePhase(value) {
    const text = String(value ?? "").trim();
    const number = Number(text);

    return text !== "" && Number.isFinite(number) ? String(number) : text.toUpperCase();
}

function sessionKey(date, animal, phase) {
    return `${date.y}-${pad2(date.m)}-${pad2(date.d)}|${String(animal).trim().toUpperCase()}|${normalizePhase(phase)}`;
}

/* ---------- "Recent Sessions" rows ---------- */

function toHistoryRow(row) {
    const parsed = {
        date: cell(row, 0).trim(),
        platform: cell(row, 1).trim(),
        animal: cell(row, 2).trim(),
        phase: cell(row, 3).trim(),
        performance: cell(row, 4).trim(),
        time: cell(row, 5).trim()
    };

    const date = parseDate(parsed.date);
    const seconds = parseTime(parsed.time);

    parsed.parsedDate = date;
    parsed.ts = date ? Date.UTC(date.y, date.m - 1, date.d) / 1000 + (seconds ?? 0) : NaN;

    return parsed;
}

// Mirror whatever date/time/platform style the existing rows already use
function detectFormats(rows) {
    const fmt = { fullYear: false, pad: false, hour12: true, upperPlatform: false };
    let seenDate = false;
    let seenTime = false;
    let seenPlatform = false;

    for (const row of rows) {
        const dateMatch = DATE_RE.exec(row.date);

        if (dateMatch) {
            if (!seenDate) {
                fmt.fullYear = dateMatch[3].length === 4;
                seenDate = true;
            }

            if (/^0\d$/.test(dateMatch[1]) || /^0\d$/.test(dateMatch[2])) fmt.pad = true;
        }

        if (!seenTime && row.time) {
            if (/[ap]m/i.test(row.time)) {
                fmt.hour12 = true;
                seenTime = true;
            }
            else if (/^\d{1,2}:\d{2}/.test(row.time)) {
                fmt.hour12 = false;
                seenTime = true;
            }
        }

        if (!seenPlatform && /[a-z]/i.test(row.platform)) {
            fmt.upperPlatform = row.platform === row.platform.toUpperCase();
            seenPlatform = true;
        }
    }

    return fmt;
}

function formatDate(date, fmt) {
    const year = fmt.fullYear ? String(date.y) : pad2(date.y % 100);
    const month = fmt.pad ? pad2(date.m) : String(date.m);
    const day = fmt.pad ? pad2(date.d) : String(date.d);

    return `${month}/${day}/${year}`;
}

function formatTime(seconds, fmt) {
    if (seconds === null) return "";

    const hours = Math.floor(seconds / 3600) % 24;
    const minutes = pad2(Math.floor((seconds % 3600) / 60));

    if (!fmt.hour12) return `${pad2(hours)}:${minutes}`;

    return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

function formatPlatform(name, fmt) {
    const title = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();

    return fmt.upperPlatform ? title.toUpperCase() : title;
}

/* ---------- cohort workbook parsing ---------- */

// Session blocks are two columns wide: row 1 = date, row 2 = "Animal X" | "Phase Y"
function discoverBlocks(values) {
    const rows = Array.isArray(values) ? values : [];
    const width = Math.max(...rows.slice(0, 2).map(row => row.length), 0);
    const blocks = [];

    for (let col = 0; col < width; col += 2) {
        const date = cell(rows[0], col).trim();
        const animal = cell(rows[1], col).trim();
        const phase = cell(rows[1], col + 1).trim();

        if (!animal.startsWith("Animal ") || !phase.startsWith("Phase ")) continue;

        blocks.push({
            col,
            date,
            animal: animal.slice("Animal ".length).trim(),
            phase: phase.slice("Phase ".length).trim()
        });
    }

    return blocks;
}

function blockKey(block) {
    const date = parseDate(block.date);

    return date ? sessionKey(date, block.animal, block.phase) : null;
}

function summarizeEvents(rows) {
    let hits = 0;
    let misses = 0;
    let firstTimestamp = "";

    for (const row of Array.isArray(rows) ? rows : []) {
        const timestamp = cell(row, 0).trim();
        const value = cell(row, 1).trim().toLowerCase();

        if (!firstTimestamp && timestamp) firstTimestamp = timestamp;

        if (value === "hit") hits += 1;
        else if (value === "miss") misses += 1;
    }

    return { hits, misses, firstTimestamp };
}

function readMetadata(rows, col) {
    const out = {};

    for (const row of Array.isArray(rows) ? rows : []) {
        const key = cell(row, col).trim();

        if (key) out[key] = cell(row, col + 1).trim();
    }

    return out;
}

function resolvePlatform(metadata) {
    const client = String(metadata.client ?? "").toLowerCase();

    if (PLATFORMS.has(client)) return client;

    // Offline backups don't record the client, so fall back to whether imaging ran
    return String(metadata.imaging_active ?? "").toLowerCase() === "true" ? "imaging" : "behavior";
}

export default async function handler(req, resp) {
    try {
        if (req.method !== "POST") {
            resp.setHeader("Allow", "POST");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        const cohortId = parseWorkbookId(req.body?.workbookUrl);

        if (!cohortId) {
            return resp.status(400).json({ ok: false, error: "A valid cohort workbook URL is required" });
        }

        const dashboardId = process.env.DASHBOARD_ID;
        if (!dashboardId) {
            throw new Error("Missing DASHBOARD_ID environment variable");
        }

        const sheets = await getSheetsClient();

        // 1) What the history table already contains
        const historyResult = await sheets.spreadsheets.values.get({
            spreadsheetId: dashboardId,
            range: `${quoteSheet(SESSIONS_SHEET_NAME)}!A2:F${MAX_ROWS + 1}`
        });

        const existing = (historyResult.data.values || []).map(toHistoryRow);
        const existingKeys = new Set(
            existing
                .filter(row => row.parsedDate)
                .map(row => sessionKey(row.parsedDate, row.animal, row.phase))
        );

        // Never reach back further than the history already covers
        const knownDays = existing.filter(row => row.parsedDate).map(row => dayNumber(row.parsedDate));
        const now = new Date();
        const today = dayNumber({ y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() });
        const cutoffDay = knownDays.length ? Math.min(...knownDays) : today - FALLBACK_LOOKBACK_DAYS;

        // 2) Session headers of the cohort workbook (rows 1-2 only)
        let headerRanges;

        try {
            const headerResult = await sheets.spreadsheets.values.batchGet({
                spreadsheetId: cohortId,
                ranges: [
                    `${quoteSheet(EVENT_SHEET_NAME)}!1:2`,
                    `${quoteSheet(METADATA_SHEET_NAME)}!1:2`
                ]
            });

            headerRanges = headerResult.data.valueRanges || [];
        }
        catch (exc) {
            if (/unable to parse range/i.test(String(exc.message))) {
                throw new Error(`The cohort workbook must contain "${EVENT_SHEET_NAME}" and "${METADATA_SHEET_NAME}" worksheets`);
            }

            throw exc;
        }

        const eventBlocks = discoverBlocks(headerRanges[0]?.values);
        const metadataCols = new Map();

        discoverBlocks(headerRanges[1]?.values).forEach(block => {
            const key = blockKey(block);
            if (key) metadataCols.set(key, block.col);
        });

        // 3) Sessions in the cohort that the history is missing
        const seen = new Set();
        const candidates = [];

        for (const block of eventBlocks) {
            const date = parseDate(block.date);

            if (!date || INVALID_ANIMALS.has(block.animal.toUpperCase())) continue;
            if (dayNumber(date) < cutoffDay) continue;

            const key = sessionKey(date, block.animal, block.phase);

            if (existingKeys.has(key) || seen.has(key)) continue;

            seen.add(key);
            candidates.push({ ...block, date, key });
        }

        candidates.sort((a, b) => dayNumber(b.date) - dayNumber(a.date) || b.col - a.col);
        candidates.length = Math.min(candidates.length, MAX_NEW_ROWS);

        if (candidates.length === 0) {
            return resp.status(200).json({ ok: true, added: 0, scanned: eventBlocks.length, sessions: [] });
        }

        // 4) Read only those sessions: one range per Event block + one shared Metadata range
        const metadataColumnsNeeded = candidates
            .map(candidate => metadataCols.get(candidate.key))
            .filter(col => col !== undefined);

        const ranges = candidates.map(candidate =>
            `${quoteSheet(EVENT_SHEET_NAME)}!${columnLetter(candidate.col + 1)}4:${columnLetter(candidate.col + 2)}`
        );

        // client / imaging_active are the first two metadata rows (rows 4-8 cover the first five)
        if (metadataColumnsNeeded.length) {
            const lastColumn = columnLetter(Math.max(...metadataColumnsNeeded) + 2);
            ranges.push(`${quoteSheet(METADATA_SHEET_NAME)}!A4:${lastColumn}8`);
        }

        const valueRanges = [];

        for (let i = 0; i < ranges.length; i += RANGES_PER_BATCH) {
            const dataResult = await sheets.spreadsheets.values.batchGet({
                spreadsheetId: cohortId,
                ranges: ranges.slice(i, i + RANGES_PER_BATCH)
            });

            valueRanges.push(...(dataResult.data.valueRanges || []));
        }

        const metadataRows = metadataColumnsNeeded.length
            ? valueRanges[candidates.length]?.values || []
            : [];

        // 5) Build the new history rows in the same format as the existing ones
        const fmt = detectFormats(existing);

        const newRows = candidates.map((candidate, index) => {
            const { hits, misses, firstTimestamp } = summarizeEvents(valueRanges[index]?.values);
            const metaCol = metadataCols.get(candidate.key);
            const platform = resolvePlatform(metaCol === undefined ? {} : readMetadata(metadataRows, metaCol));
            const seconds = parseTime(firstTimestamp);
            const total = hits + misses;

            return {
                date: formatDate(candidate.date, fmt),
                time: formatTime(seconds, fmt),
                platform: formatPlatform(platform, fmt),
                animal: candidate.animal,
                phase: candidate.phase,
                performance: total ? `${((100 * hits) / total).toFixed(1)} %` : "",
                ts: Date.UTC(candidate.date.y, candidate.date.m - 1, candidate.date.d) / 1000 + (seconds ?? 0)
            };
        });

        // 6) Splice the new rows into the existing order (newest first)
        newRows.sort((a, b) => b.ts - a.ts);

        const merged = existing.map(row => ({ ...row, isNew: false }));

        for (const row of newRows) {
            const at = merged.findIndex(other => other.ts < row.ts);

            merged.splice(at === -1 ? merged.length : at, 0, { ...row, isNew: true });
        }

        const metaResult = await sheets.spreadsheets.get({
            spreadsheetId: dashboardId,
            fields: "sheets.properties(sheetId,title)"
        });
        const sheet = metaResult.data.sheets.find(s => s.properties.title === SESSIONS_SHEET_NAME);

        if (!sheet) {
            throw new Error(`Sheet "${SESSIONS_SHEET_NAME}" not found`);
        }

        const sheetId = sheet.properties.sheetId;
        const requests = [];

        // Ascending order: every row before an insertion point is already in place
        merged.forEach((row, index) => {
            if (!row.isNew) return;

            const startIndex = index + 1;       // row 0 is the header

            requests.push({
                insertDimension: {
                    range: { sheetId, dimension: "ROWS", startIndex, endIndex: startIndex + 1 },
                    inheritFromBefore: false
                }
            });
            requests.push({
                updateCells: {
                    start: { sheetId, rowIndex: startIndex, columnIndex: 0 },
                    rows: [{
                        values: [row.date, row.platform, row.animal, row.phase, row.performance, row.time]
                            .map(value => ({ userEnteredValue: { stringValue: String(value) } }))
                    }],
                    fields: "userEnteredValue"
                }
            });
        });

        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: dashboardId,
            requestBody: { requests }
        });

        return resp.status(200).json({
            ok: true,
            added: newRows.length,
            scanned: eventBlocks.length,
            sessions: newRows.map(({ ts, ...row }) => row)
        });
    }
    catch (exc) {
        console.error("sessions-sync failed:", exc);

        return resp.status(500).json({ ok: false, error: exc.message });
    }
}
