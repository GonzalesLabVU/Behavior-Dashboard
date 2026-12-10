import { google } from "googleapis";
import {
    ANIMAL_MAP_PATH,
    CohortError,
    GITHUB_BRANCH,
    WORKBOOKS_PATH,
    existingAnimalSet,
    github,
    makeCohort,
    nextCohortNumber,
    readCohortState
} from "./_cohort-lib.js";
import editCohort from "./_cohort-edit.js";

export const config = { maxDuration: 30 };

const ALLOWED_EMAIL = "gonzaleslabbehaviortraining@gmail.com";
const MAX_ANIMALS = 16;
const MAX_ID_LENGTH = 12;
const ANIMAL_ID_PATTERN = /^[A-Z]+[0-9]*$/;
const RESERVED_ANIMALS = new Set(["DEV", "UNKNOWN"]);

const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const WORKSHEETS = ["Event", "Encoder", "Imaging", "Metadata"];
const SHEET_ROWS = 200;
const SHEET_COLS = 26;

const COMMIT_IDENTITY = { name: "Behavior Dashboard", email: "noreply@behavior-dashboard.invalid" };
const MAX_COMMIT_ATTEMPTS = 3;

/* ---------- utils ---------- */

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/* ---------- authentication ---------- */

async function verifyLogin(accessToken) {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;

    if (!clientId) {
        throw new Error("Missing GOOGLE_OAUTH_CLIENT_ID");
    }

    const deny = () => new CohortError("Sign in with the lab Google account to create a cohort", 401);

    if (typeof accessToken !== "string" || !accessToken) throw deny();

    const resp = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    const info = await resp.json().catch(() => ({}));

    const verified = info.email_verified === true || info.email_verified === "true";
    const email = String(info.email || "").toLowerCase();

    if (!resp.ok || info.aud !== clientId || !verified || email !== ALLOWED_EMAIL) throw deny();
}

/* ---------- input validation ---------- */

function cleanAnimals(value) {
    if (!Array.isArray(value)) {
        throw new CohortError("An animal list is required");
    }

    const animals = value.map(item => String(item ?? "").trim().toUpperCase()).filter(Boolean);

    if (animals.length === 0) throw new CohortError("Enter at least one animal ID");
    if (animals.length > MAX_ANIMALS) throw new CohortError(`A cohort can hold at most ${MAX_ANIMALS} animals`);

    const seen = new Set();

    for (const animal of animals) {
        if (animal.length > MAX_ID_LENGTH || !ANIMAL_ID_PATTERN.test(animal)) {
            throw new CohortError(`"${animal}" must be letters followed by optional numbers (e.g. A45)`);
        }

        if (RESERVED_ANIMALS.has(animal)) throw new CohortError(`"${animal}" is a reserved ID`);
        if (seen.has(animal)) throw new CohortError(`${animal} is entered more than once`);

        seen.add(animal);
    }

    return animals;
}

function assertNoDuplicates(animals, animalMap) {
    const existing = existingAnimalSet(animalMap);
    const clashes = animals.filter(animal => existing.has(animal));

    if (clashes.length) {
        throw new CohortError(`Already assigned to an earlier cohort: ${clashes.join(", ")}`, 409);
    }
}

/* ---------- Google ---------- */

function getServiceAccountInfo() {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

    if (!raw) {
        throw new Error("Missing GOOGLE_SERVICE_ACCOUNT_JSON");
    }

    return JSON.parse(raw);
}

function getOwnerAuth() {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;

    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error("Missing GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, or GOOGLE_OAUTH_REFRESH_TOKEN");
    }

    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });

    return auth;
}

async function getServiceAccountSheets() {
    const info = getServiceAccountInfo();
    const auth = new google.auth.JWT({
        email: info.client_email,
        key: info.private_key.replace(/\\n/g, "\n"),
        scopes: ["https://www.googleapis.com/auth/spreadsheets"]
    });

    await auth.authorize();

    return google.sheets({ version: "v4", auth });
}

async function shareWorkbook(drive, fileId, serviceAccountEmail) {
    await drive.permissions.create({
        fileId,
        requestBody: { type: "user", role: "writer", emailAddress: serviceAccountEmail },
        sendNotificationEmail: false,
        supportsAllDrives: true
    });

    await drive.permissions.create({
        fileId,
        requestBody: { type: "anyone", role: "reader" },
        supportsAllDrives: true
    });
}

async function seedWorksheets(auth, spreadsheetId) {
    const sheets = google.sheets({ version: "v4", auth });
    const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.sheetId" });
    const firstSheetId = meta.data.sheets[0].properties.sheetId;
    const grid = { rowCount: SHEET_ROWS, columnCount: SHEET_COLS };

    await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: [
                {
                    updateSheetProperties: {
                        properties: { sheetId: firstSheetId, title: WORKSHEETS[0], gridProperties: grid },
                        fields: "title,gridProperties.rowCount,gridProperties.columnCount"
                    }
                },
                ...WORKSHEETS.slice(1).map(title => ({
                    addSheet: { properties: { title, gridProperties: grid } }
                }))
            ]
        }
    });
}

async function verifyServiceAccountAccess(spreadsheetId) {
    const sheets = await getServiceAccountSheets();
    let lastError = null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
            const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" });
            const titles = (meta.data.sheets || []).map(sheet => sheet.properties.title);

            if (WORKSHEETS.every(title => titles.includes(title))) return;

            throw new Error("Seeded worksheets are missing");
        }
        catch (exc) {
            lastError = exc;
            await sleep(1000);
        }
    }

    throw new Error(`The service account could not open the new workbook: ${lastError.message}`);
}

/* ---------- GitHub ---------- */

function formatJson(original, data) {
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    let text = JSON.stringify(data, null, 4).replace(/\n/g, eol);

    if (/\n$/.test(original)) text += eol;

    return text;
}

async function commitCohort(animals, workbookId) {
    const key = animals.join("_");

    for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
        const head = await github(`/git/ref/heads/${GITHUB_BRANCH}`);
        const headSha = head.object.sha;
        const headCommit = await github(`/git/commits/${headSha}`);
        const { map, books } = await readCohortState(headSha);

        assertNoDuplicates(animals, map.data);

        const number = nextCohortNumber(map.data, books.data);
        const cohortName = `COHORT${number}`;

        const nextMap = { ...map.data, [key]: cohortName };
        const nextBooks = { ...books.data, [cohortName]: workbookId };

        const [mapBlob, booksBlob] = await Promise.all([
            github("/git/blobs", {
                method: "POST",
                body: { content: formatJson(map.text, nextMap), encoding: "utf-8" }
            }),
            github("/git/blobs", {
                method: "POST",
                body: { content: formatJson(books.text, nextBooks), encoding: "utf-8" }
            })
        ]);

        const tree = await github("/git/trees", {
            method: "POST",
            body: {
                base_tree: headCommit.tree.sha,
                tree: [
                    { path: ANIMAL_MAP_PATH, mode: "100644", type: "blob", sha: mapBlob.sha },
                    { path: WORKBOOKS_PATH, mode: "100644", type: "blob", sha: booksBlob.sha }
                ]
            }
        });

        const now = new Date().toISOString();
        const commit = await github("/git/commits", {
            method: "POST",
            body: {
                message: `Add ${cohortName} (${animals.join(", ")})`,
                tree: tree.sha,
                parents: [headSha],
                author: { ...COMMIT_IDENTITY, date: now },
                committer: { ...COMMIT_IDENTITY, date: now }
            }
        });

        try {
            await github(`/git/refs/heads/${GITHUB_BRANCH}`, {
                method: "PATCH",
                body: { sha: commit.sha, force: false }
            });
        }
        catch (exc) {
            // 422 = main moved since we read it; retry against the new head
            if (exc.status === 422 && attempt < MAX_COMMIT_ATTEMPTS) continue;

            throw exc;
        }

        return { number, cohortName };
    }

    throw new CohortError("The repository kept changing while saving; please try again", 409);
}

async function workbookIsReferenced(workbookId) {
    try {
        const { books } = await readCohortState();

        return Object.values(books.data).includes(workbookId);
    }
    catch (exc) {
        console.error("cohort-create: could not verify repository state:", exc);

        return null;
    }
}

async function discardWorkbook(drive, workbookId) {
    if (!drive || !workbookId) return;

    const referenced = await workbookIsReferenced(workbookId);

    if (referenced !== false) {
        console.error(`cohort-create: leaving workbook ${workbookId} in place (referenced=${referenced})`);
        return;
    }

    await drive.files
        .delete({ fileId: workbookId, supportsAllDrives: true })
        .catch(exc => console.error("cohort-create: workbook cleanup failed:", exc));
}

/* ---------- handler ---------- */

export default async function handler(req, resp) {
    if (req.body?.action === "edit") return editCohort(req, resp);

    let drive = null;
    let workbookId = null;
    let committed = false;

    try {
        if (req.method !== "POST") {
            resp.setHeader("Allow", "POST");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        if (!process.env.GITHUB_TOKEN) {
            throw new Error("Missing GITHUB_TOKEN environment variable");
        }

        await verifyLogin(req.body?.accessToken);

        const animals = cleanAnimals(req.body?.animals);

        // Fail fast, before anything is created
        const { map } = await readCohortState();
        assertNoDuplicates(animals, map.data);

        const serviceAccountEmail = getServiceAccountInfo().client_email;
        const auth = getOwnerAuth();

        drive = google.drive({ version: "v3", auth });

        const created = await drive.files.create({
            requestBody: { name: `${animals.join("_")}_data`, mimeType: SHEET_MIME },
            fields: "id",
            supportsAllDrives: true
        });

        workbookId = created.data.id;

        await shareWorkbook(drive, workbookId, serviceAccountEmail);
        await seedWorksheets(auth, workbookId);
        await verifyServiceAccountAccess(workbookId);

        const { cohortName } = await commitCohort(animals, workbookId);

        committed = true;

        return resp.status(200).json({ ok: true, cohort: makeCohort(cohortName, workbookId, animals) });
    }
    catch (exc) {
        console.error("cohort-create failed:", exc);

        if (!committed) await discardWorkbook(drive, workbookId);

        const status = exc instanceof CohortError ? exc.status : 500;

        return resp.status(status).json({ ok: false, error: exc.message });
    }
}
