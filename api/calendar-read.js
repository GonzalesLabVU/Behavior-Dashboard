import { google } from "googleapis";

const CALENDAR_NAME_PATTERN = /^calendar-v(\d+)\.pdf$/;

async function getDriveClient() {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;

    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error("Missing GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, or GOOGLE_OAUTH_REFRESH_TOKEN");
    }

    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });

    return google.drive({
        version: "v3",
        auth
    });
}

async function listCalendarVersions(drive, folderId) {
    const versions = [];
    let pageToken;

    do {
        const result = await drive.files.list({
            q: `'${folderId}' in parents and trashed = false and name contains 'calendar-v'`,
            fields: "nextPageToken, files(id, name)",
            pageSize: 1000,
            pageToken,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true
        });

        for (const file of result.data.files || []) {
            const match = CALENDAR_NAME_PATTERN.exec(file.name);

            if (match) {
                versions.push({ version: Number(match[1]), id: file.id });
            }
        }

        pageToken = result.data.nextPageToken;
    } while (pageToken);

    versions.sort((a, b) => b.version - a.version);

    return versions;
}

export default async function handler(req, resp) {
    try {
        if (req.method !== "GET") {
            resp.setHeader("Allow", "GET");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        const folderId = process.env.CALENDAR_FOLDER_ID;
        if (!folderId) {
            throw new Error("Missing CALENDAR_FOLDER_ID environment variable");
        }

        const drive = await getDriveClient();
        const versions = await listCalendarVersions(drive, folderId);
        const latest = versions[0] || null;

        if (req.query.file !== "1") {
            resp.setHeader("Cache-Control", "no-store");

            return resp.status(200).json({
                ok: true,
                version: latest ? latest.version : 0
            });
        }

        const requested = Number(req.query.v);
        const hasRequested = Number.isInteger(requested) && requested > 0;
        const target = hasRequested
            ? versions.find(entry => entry.version === requested)
            : latest;

        if (!target) {
            return resp.status(404).json({ ok: false, error: "Calendar version not found" });
        }

        const file = await drive.files.get(
            { fileId: target.id, alt: "media", supportsAllDrives: true },
            { responseType: "arraybuffer" }
        );

        resp.setHeader("Content-Type", "application/pdf");
        resp.setHeader("X-Calendar-Version", String(target.version));
        resp.setHeader(
            "Cache-Control",
            hasRequested ? "public, max-age=31536000, immutable" : "no-store"
        );

        return resp.status(200).send(Buffer.from(file.data));
    }
    catch (exc) {
        console.error("calendar-read failed:", exc);

        return resp.status(500).json({ ok: false, error: exc.message });
    }
}
