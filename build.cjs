// Verify that the deployment version placeholder exists
const placeholder = "__DEPLOYMENT_ID__";

if (!HTMLAllCollection.includes(placeholder)) {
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
