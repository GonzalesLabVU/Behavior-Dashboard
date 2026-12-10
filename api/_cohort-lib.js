export const GITHUB_OWNER = "GonzalesLabVU";
export const GITHUB_REPO = "Behavior-BCI";
export const GITHUB_BRANCH = "main";
export const ANIMAL_MAP_PATH = "animal_map.json";
export const WORKBOOKS_PATH = "workbooks.json";

const API_ROOT = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`;
const COHORT_NAME_PATTERN = /^COHORT(\d+)$/;

export class CohortError extends Error {
    constructor(message, status=400) {
        super(message);
        this.status = status;
    }
}

export async function github(path, { method="GET", body, raw=false } = {}) {
    const headers = {
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "behavior-dashboard"
    };

    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    if (body) headers["Content-Type"] = "application/json";

    const resp = await fetch(`${API_ROOT}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined
    });

    if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        const error = new Error(`GitHub ${method} ${path} failed (${resp.status}): ${detail.slice(0, 200)}`);

        error.status = resp.status;
        throw error;
    }

    return raw ? resp.text() : resp.json();
}

async function readRepoJson(path, ref) {
    const text = await github(`/contents/${path}?ref=${encodeURIComponent(ref)}`, { raw: true });

    return { text, data: JSON.parse(text) };
}

export async function readCohortState(ref = GITHUB_BRANCH) {
    const [map, books] = await Promise.all([
        readRepoJson(ANIMAL_MAP_PATH, ref),
        readRepoJson(WORKBOOKS_PATH, ref)
    ]);

    return { map, books };
}

export function animalsFromKey(key) {
    return String(key).split("_").map(token => token.trim()).filter(Boolean);
}

export function makeCohort(name, id, animals) {
    const number = Number(COHORT_NAME_PATTERN.exec(name)[1]);

    return {
        name,
        number,
        id,
        animals,
        label: `Cohort ${number} (${animals.join(", ")})`,
        url: `https://docs.google.com/spreadsheets/d/${id}/edit`
    };
}

export function buildCohorts(animalMap, workbooks) {
    const cohorts = [];

    for (const [key, name] of Object.entries(animalMap)) {
        if (!COHORT_NAME_PATTERN.test(String(name)) || !workbooks[name]) continue;

        cohorts.push(makeCohort(name, workbooks[name], animalsFromKey(key)));
    }

    return cohorts.sort((a, b) => a.number - b.number);
}

export function nextCohortNumber(animalMap, workbooks) {
    const numbers = [...Object.values(animalMap), ...Object.keys(workbooks)]
        .map(name => COHORT_NAME_PATTERN.exec(String(name)))
        .filter(Boolean)
        .map(match => Number(match[1]));

    return Math.max(0, ...numbers) + 1;
}

export function existingAnimalSet(animalMap) {
    return new Set(
        Object.keys(animalMap)
            .flatMap(animalsFromKey)
            .map(animal => animal.toUpperCase())
    );
}
