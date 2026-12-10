import { google } from "googleapis";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const DASHBOARD_SHEET_NAME = "Dashboard";
const SESSIONS_SHEET_NAME = "Recent Sessions";
const NOTIFICATIONS_SHEET_NAME = "Notifications";
const MAX_ROWS = 100;

const CLIENTS = [
    { id: "BEHAVIOR", startIndex: 0 },
    { id: "IMAGING", startIndex: 2 },
    { id: "DEVELOPMENT", startIndex: 4 },
];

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

function cell(row, colIndex) {
    const values = Array.isArray(row) ? row : [];
    return values[colIndex] === undefined || values[colIndex] === null
        ? ""
        : String(values[colIndex]);
}

function addEntry(entries, key, value, timestamp) {
    entries.push({
        key,
        value: value ?? "",
        timestamp: timestamp ?? ""
    });
}

function dashboardValuesToEntries(values) {
    const entries = [];

    CLIENTS.forEach(({ id, startIndex }) => {
        const statusTs = cell(values[0], startIndex);
        const status = cell(values[0], startIndex + 1) || "idle";

        const animalTs = cell(values[1], startIndex);
        const animal = cell(values[1], startIndex + 1);

        const phaseTs = cell(values[2], startIndex);
        const phase = cell(values[2], startIndex + 1);

        const performanceTs = cell(values[3], startIndex);
        const performance = cell(values[3], startIndex + 1);

        const startUtc = animalTs || phaseTs || (status === "running" ? statusTs : "");
        const stopUtc = status === "finished" ? statusTs : "";

        addEntry(entries, `client:${id}:state`, status, statusTs);
        addEntry(entries, `client:${id}:session:animal`, animal, animalTs);
        addEntry(entries, `client:${id}:session:phase`, phase, phaseTs);
        addEntry(entries, `client:${id}:session:performance`, performance, performanceTs);
        addEntry(entries, `client:${id}:session:start_utc`, startUtc, startUtc);
        addEntry(entries, `client:${id}:session:stop_utc`, stopUtc, stopUtc);
    });

    return entries;
}

function rowsToSessions(values) {
    return values
        .filter(row => row.some(value => String(value ?? "").trim() !== ""))
        .map(row => ({
            date: cell(row, 0),
            platform: cell(row, 1),
            animal: cell(row, 2),
            phase: cell(row, 3),
            performance: cell(row, 4),
            time: cell(row, 5)
        }));
}

function rowsToNotifications(values) {
    return values
        .filter(row => row.some(value => String(value ?? "").trim() !== ""))
        .map(row => ({
            entry: `[${cell(row, 0)}] ${cell(row, 1)}`
        }));
}

export default async function handler(req, resp) {
    try {
        const dashboardId = process.env.DASHBOARD_ID;
        if (!dashboardId) {
            throw new Error("Missing DASHBOARD_ID environment variable");
        }

        const sheets = await getSheetsClient();
        const result = await sheets.spreadsheets.values.batchGet({
            spreadsheetId: dashboardId,
            ranges: [
                `${DASHBOARD_SHEET_NAME}!A1:F4`,
                `${SESSIONS_SHEET_NAME}!A2:F${MAX_ROWS + 1}`,
                `${NOTIFICATIONS_SHEET_NAME}!A2:B${MAX_ROWS + 1}`
            ]
        });

        const [dashboardRange, sessionsRange, notificationsRange] = result.data.valueRanges || [];

        const entries = dashboardValuesToEntries(dashboardRange?.values || []);
        const sessions = rowsToSessions(sessionsRange?.values || []);
        const notifications = rowsToNotifications(notificationsRange?.values || []);

        return resp.status(200).json({
            ok: true,
            entries,
            sessions,
            notifications
        });
    }
    catch (exc) {
        console.error("poll-read failed:", exc);

        return resp.status(500).json({
            ok: false,
            error: exc.message
        });
    }
}
