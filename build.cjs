// Verify that the deployment version placeholder exists
const fs = require("node:fs");
const path = require("node:path");

const htmlPath = path.join(__dirname, "site", "index.html");
const version = process.env.VERCEL_DEPLOYMENT_ID || Date.now().toString();
const html = fs.readFileSync(htmlPath, "utf8");
const placeholder = "__DEPLOYMENT_ID__";

if (!html.includes(placeholder)) {
    throw new Error(`Deployment placeholder not found in ${htmlPath}`);
}

// Replace the placeholder with the current deployment ID
const updatedHtml = html.replaceAll(
    placeholder,
    encodeURIComponent(version)
);

// Write the updated HTML for deployment
fs.writeFileSync(htmlPath, updatedHtml, "utf8");

console.log(`[build] Stylesheet version: ${version}`);
