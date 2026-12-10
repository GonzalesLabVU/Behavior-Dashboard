import { google } from "googleapis";
import {
    ANIMAL_MAP_PATH,
    CohortError,
    GITHUB_BRANCH,
    animalsFromKey,
    cleanAnimals,
    formatJson,
    github,
    makeCohort,
    readCohortState,
    sortAnimals,
    verifyLogin
} from "./_cohort-lib.js";

export const config = { maxDuration: 30 };

const COMMIT_IDENTITY = { name: "Behavior Dashboard", email: "noreply@behavior-dashboard.invalid" };
const MAX_COMMIT_ATTEMPTS = 3;

/* ---------- helpers ---------- */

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

function sameSet(a, b) {
    const left = sortAnimals(a.map(id => String(id).toUpperCase()));
    const right = sortAnimals(b.map(id => String(id).toUpperCase()));

    return left.length === right.length && left.every((id, index) => id === right[index]);
}

function findCohort(animalMap, workbooks, cohortName) {
    const entry = Object.entries(animalMap).find(([, name]) => name === cohortName);
    const workbookId = workbooks[cohortName];

    if (!entry || !workbookId) {
        throw new CohortError("That cohort no longer exists", 404);
    }

    return { key: entry[0], animals: animalsFromKey(entry[0]), workbookId };
}

function assertEditable(cohortName, expected, animals, animalMap, workbooks) {
    const current = findCohort(animalMap, workbooks, cohortName);

    if (!sameSet(current.animals, expected)) {
        throw new CohortError("This cohort was changed by someone else. Reload the page and try again.", 409);
    }

    if (sameSet(current.animals, animals)) {
        throw new CohortError("There are no changes to save");
    }

    const others = new Set(
        Object.entries(animalMap)
            .filter(([, name]) => name !== cohortName)
            .flatMap(([key]) => animalsFromKey(key))
            .map(animal => animal.toUpperCase())
    );
    const clashes = animals.filter(animal => others.has(animal));

    if (clashes.length) {
        throw new CohortError(`Already assigned to another cohort: ${clashes.join(", ")}`, 409);
    }

    return current;
}

/* ---------- GitHub ---------- */

async function commitEdit(cohortName, expected, animals) {
    const newKey = animals.join("_");

    for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
        const head = await github(`/git/ref/heads/${GITHUB_BRANCH}`);
        const headSha = head.object.sha;
        const headCommit = await github(`/git/commits/${headSha}`);
        const { map, books } = await readCohortState(headSha);

        const current = assertEditable(cohortName, expected, animals, map.data, books.data);

        const nextMap = {};

        for (const [key, name] of Object.entries(map.data)) {
            nextMap[key === current.key ? newKey : key] = name;
        }

        const blob = await github("/git/blobs", {
            method: "POST",
            body: { content: formatJson(map.text, nextMap), encoding: "utf-8" }
        });

        const tree = await github("/git/trees", {
            method: "POST",
            body: {
                base_tree: headCommit.tree.sha,
                tree: [{ path: ANIMAL_MAP_PATH, mode: "100644", type: "blob", sha: blob.sha }]
            }
        });

        const now = new Date().toISOString();
        const commit = await github("/git/commits", {
            method: "POST",
            body: {
                message: `Edit ${cohortName}: ${current.animals.join(", ")} -> ${animals.join(", ")}`,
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
            if (exc.status === 422 && attempt < MAX_COMMIT_ATTEMPTS) continue;

            throw exc;
        }

        return;
    }

    throw new CohortError("The repository kept changing while saving; please try again", 409);
}

async function mapHasKey(key) {
    try {
        const { map } = await readCohortState();

        return Object.prototype.hasOwnProperty.call(map.data, key);
    }
    catch (exc) {
        console.error("cohort-edit: could not verify repository state:", exc);

        return null;
    }
}

async function revertRename(drive, workbookId, oldName, newKey) {
    if (!drive || !workbookId || !oldName) return;

    if ((await mapHasKey(newKey)) !== false) {
        console.error(`cohort-edit: leaving workbook ${workbookId} renamed`);
        return;
    }

    await drive.files
        .update({ fileId: workbookId, requestBody: { name: oldName }, supportsAllDrives: true })
        .catch(exc => console.error("cohort-edit: rename rollback failed:", exc));
}

/* ---------- handler ---------- */

export default async function handler(req, resp) {
    let drive = null;
    let workbookId = null;
    let oldName = null;
    let newKey = "";
    let renamed = false;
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

        const cohortName = String(req.body?.cohort || "").trim();

        if (!/^COHORT\d+$/.test(cohortName)) throw new CohortError("A cohort is required");
        if (!Array.isArray(req.body?.expected)) throw new CohortError("The original animal list is required");

        const expected = req.body.expected.map(item => String(item ?? "").trim().toUpperCase()).filter(Boolean);
        const animals = sortAnimals(cleanAnimals(req.body?.animals));

        newKey = animals.join("_");

        const { map, books } = await readCohortState();
        const current = assertEditable(cohortName, expected, animals, map.data, books.data);

        workbookId = current.workbookId;
        drive = google.drive({ version: "v3", auth: getOwnerAuth() });

        const file = await drive.files.get({ fileId: workbookId, fields: "name", supportsAllDrives: true });

        oldName = file.data.name;

        await drive.files.update({
            fileId: workbookId,
            requestBody: { name: `${newKey}_data` },
            supportsAllDrives: true
        });
        renamed = true;

        await commitEdit(cohortName, expected, animals);
        committed = true;

        return resp.status(200).json({ ok: true, cohort: makeCohort(cohortName, workbookId, animals) });
    }
    catch (exc) {
        console.error("cohort-edit failed:", exc);

        if (renamed && !committed) await revertRename(drive, workbookId, oldName, newKey);

        const status = exc instanceof CohortError ? exc.status : 500;

        return resp.status(status).json({ ok: false, error: exc.message });
    }
}
