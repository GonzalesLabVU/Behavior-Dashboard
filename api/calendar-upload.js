import { google } from "googleapis";
import { Readable } from "node:stream";

export const config = { maxDuration: 30 };

const CALENDAR_NAME_PATTERN = /^calendar-v(\d+)\.pdf$/;
const MAX_SOURCE_BYTES = 3 * 1024 * 1024;
const MAX_PDF_BYTES = 4 * 1000 * 1000;
const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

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

function detectFileType(filename, buffer) {
    const name = String(filename || "").toLowerCase();

    if (name.endsWith(".pdf") && buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
        return "pdf";
    }

    if (name.endsWith(".docx") && buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && buffer.includes("word/document.xml")) {
        return "docx";
    }

    return null;
}

async function convertDocxToPdf(drive, folderId, docxBuffer) {
    let tempId = null;

    try {
        const created = await drive.files.create({
            requestBody: {
                name: "calendar-conversion-temp",
                mimeType: GOOGLE_DOC_MIME,
                parents: [folderId]
            },
            media: {
                mimeType: DOCX_MIME,
                body: Readable.from([docxBuffer])
            },
            fields: "id",
            supportsAllDrives: true
        });

        tempId = created.data.id;

        const exported = await drive.files.export(
            { fileId: tempId, mimeType: "application/pdf" },
            { responseType: "arraybuffer" }
        );

        return Buffer.from(exported.data);
    }
    finally {
        if (tempId) {
            await drive.files
                .delete({ fileId: tempId, supportsAllDrives: true })
                .catch(exc => console.error("calendar-upload: temp cleanup failed:", exc));
        }
    }
}

export default async function handler(req, resp) {
    try {
        if (req.method !== "POST") {
            resp.setHeader("Allow", "POST");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        const folderId = process.env.CALENDAR_FOLDER_ID;
        if (!folderId) {
            throw new Error("Missing CALENDAR_FOLDER_ID environment variable");
        }

        const filename = req.body?.filename;
        const encoded = req.body?.data;

        if (typeof encoded !== "string" || encoded.length === 0) {
            return resp.status(400).json({ ok: false, error: "Missing file data" });
        }

        const source = Buffer.from(encoded, "base64");

        if (source.length === 0) {
            return resp.status(400).json({ ok: false, error: "The selected file is empty" });
        }

        if (source.length > MAX_SOURCE_BYTES) {
            return resp.status(413).json({
                ok: false,
                error: "The file is larger than the 3 MB upload limit"
            });
        }

        const type = detectFileType(filename, source);

        if (!type) {
            return resp.status(400).json({
                ok: false,
                error: "Only valid .pdf and .docx files are accepted"
            });
        }

        const drive = await getDriveClient();
        const pdf = type === "docx"
            ? await convertDocxToPdf(drive, folderId, source)
            : source;

        if (pdf.length > MAX_PDF_BYTES) {
            return resp.status(413).json({
                ok: false,
                error: "The resulting calendar PDF is too large to store (limit is about 4 MB)"
            });
        }

        const versions = await listCalendarVersions(drive, folderId);
        const version = (versions[0]?.version ?? 0) + 1;

        await drive.files.create({
            requestBody: {
                name: `calendar-v${version}.pdf`,
                mimeType: "application/pdf",
                parents: [folderId]
            },
            media: {
                mimeType: "application/pdf",
                body: Readable.from([pdf])
            },
            fields: "id, name",
            supportsAllDrives: true
        });

        return resp.status(200).json({ ok: true, version });
    }
    catch (exc) {
        console.error("calendar-upload failed:", exc);

        return resp.status(500).json({ ok: false, error: exc.message });
    }
}
