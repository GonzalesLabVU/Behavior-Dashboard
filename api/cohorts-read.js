import { buildCohorts, nextCohortNumber, readCohortState } from "./_cohort-lib.js";

export default async function handler(req, resp) {
    try {
        if (req.method !== "GET") {
            resp.setHeader("Allow", "GET");
            return resp.status(405).json({ ok: false, error: "Method not allowed" });
        }

        const { map, books } = await readCohortState();

        resp.setHeader("Cache-Control", "no-store");

        return resp.status(200).json({
            ok: true,
            cohorts: buildCohorts(map.data, books.data),
            nextNumber: nextCohortNumber(map.data, books.data),
            googleClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || ""
        });
    }
    catch (exc) {
        console.error("cohorts-read failed:", exc);

        return resp.status(500).json({ ok: false, error: exc.message });
    }
}
