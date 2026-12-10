export default function handler(req, resp) {
    resp.setHeader("Cache-Control", "no-store");

    resp.status(200).json({
        ok: true,
        version:
            process.env.VERCEL_DEPLOYMENT_ID ||
            process.env.VERCEL_GIT_COMMIT_SHA ||
            null
    });
}
