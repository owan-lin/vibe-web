const fs = require("node:fs");
const path = require("node:path");

const indexPath = path.resolve(__dirname, "..", "dist", "index.html");
const html = fs.readFileSync(indexPath, "utf8");
const rootRelativeAssets = [...html.matchAll(/\b(?:src|href)="(\/(?!\/)[^"]+)"/g)].map(
  (match) => match[1]
);

if (rootRelativeAssets.length) {
  throw new Error(
    [
      "Desktop bundle contains root-relative assets that will fail under file://.",
      ...rootRelativeAssets.map((asset) => `- ${asset}`)
    ].join("\n")
  );
}

console.log("Desktop bundle assets use file://-safe relative paths.");
