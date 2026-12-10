import { google } from "googleapis";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const NOTIFICATIONS_SHEET_NAME = "Notifications";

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

export default async function handler(req, resp) {
    try {
        if (req.method !== "POST") {
            resp.setHeader("Allow", "POST");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        const rowIndex = Number(req.body?.index);

        if (!Number.isInteger(rowIndex) || rowIndex < 0) {
            return resp.status(400).json({ ok: false, error: "Invalid notification index" });
        }

        const dashboardId = process.env.DASHBOARD_ID;
        if (!dashboardId) {
            throw new Error("Missing DASHBOARD_ID environment variable");
        }

        const sheets = await getSheetsClient();

        const meta = await sheets.spreadsheets.get({ spreadsheetId: dashboardId });
        const sheet = meta.data.sheets.find(s => s.properties.title === NOTIFICATIONS_SHEET_NAME);

        if (!sheet) {
            throw new Error(`Sheet "${NOTIFICATIONS_SHEET_NAME}" not found`);
        }

        const startIndex = rowIndex + 1;

        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: dashboardId,
            requestBody: {
                requests: [{
                    deleteDimension: {
                        range: {
                            sheetId: sheet.properties.sheetId,
                            dimension: "ROWS",
                            startIndex,
                            endIndex: startIndex + 1
                        }
                    }
                }]
            }
        });

        return resp.status(200).json({ ok: true });
    }
    catch (exc) {
        console.error("notifications-delete failed:", exc);

        return resp.status(500).json({ ok: false, error: exc.message });
    }
}
