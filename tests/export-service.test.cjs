const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  ExportService,
  safeFileName
} = require("../electron/lib/export-service.cjs");

test("sanitizes project names for portable export filenames", () => {
  assert.equal(safeFileName('My: "Cool" / Site'), "My-Cool-Site");
  assert.equal(safeFileName("..."), "website");
});

test("creates a source ZIP without dependencies, secrets, or Git data", async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-export-"));
  const project = path.join(fixture, "project");
  const destination = path.join(fixture, "website-source.zip");
  fs.mkdirSync(path.join(project, "src"), { recursive: true });
  fs.mkdirSync(path.join(project, "node_modules", "demo"), { recursive: true });
  fs.mkdirSync(path.join(project, ".git"), { recursive: true });
  fs.writeFileSync(path.join(project, "index.html"), "<h1>Export me</h1>");
  fs.writeFileSync(path.join(project, "src", "app.js"), "console.log('ok')");
  fs.writeFileSync(path.join(project, ".env"), "SECRET=do-not-export");
  fs.writeFileSync(path.join(project, "node_modules", "demo", "index.js"), "");
  fs.writeFileSync(path.join(project, ".git", "HEAD"), "ref: main");

  const service = new ExportService();
  const result = await service.exportDirectory({
    sourceDirectory: project,
    destination,
    kind: "source",
    projectName: "demo"
  });

  assert.equal(result.filePath, destination);
  assert.ok(result.bytes > 100);
  const content = fs.readFileSync(destination);
  assert.equal(content.subarray(0, 2).toString("ascii"), "PK");
  assert.ok(content.includes(Buffer.from("index.html")));
  assert.ok(content.includes(Buffer.from("src/app.js")));
  assert.equal(content.includes(Buffer.from("SECRET=do-not-export")), false);
  assert.equal(content.includes(Buffer.from("node_modules/demo/index.js")), false);
  assert.equal(content.includes(Buffer.from(".git/HEAD")), false);
});

test("does not include the destination ZIP when exporting inside the project", async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-self-export-"));
  const destination = path.join(fixture, "website.zip");
  fs.writeFileSync(path.join(fixture, "index.html"), "<h1>Safe export</h1>");

  const service = new ExportService();
  const result = await service.exportDirectory({
    sourceDirectory: fixture,
    destination,
    kind: "publish",
    projectName: "inside"
  });

  assert.ok(result.bytes > 50);
  const content = fs.readFileSync(destination);
  assert.equal(content.includes(Buffer.from("website.zip")), false);
  assert.ok(content.includes(Buffer.from("index.html")));
});
