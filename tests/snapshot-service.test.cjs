const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  SnapshotService
} = require("../electron/lib/snapshot-service.cjs");

test("creates and restores project snapshots without storing secrets", async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-snapshot-"));
  const project = path.join(fixture, "project");
  const store = path.join(fixture, "store");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, "index.html"), "<h1>Version one</h1>");
  fs.writeFileSync(path.join(project, ".env"), "SECRET=never-store-this");

  const snapshots = new SnapshotService(store, 20);
  const first = await snapshots.create(project, {
    label: "版本一",
    kind: "after"
  });

  fs.writeFileSync(path.join(project, "index.html"), "<h1>Version two</h1>");
  fs.writeFileSync(path.join(project, "new.css"), "body { color: rebeccapurple; }");
  const second = await snapshots.create(project, {
    label: "版本二",
    kind: "after"
  });

  assert.notEqual(first.commitSha, second.commitSha);
  assert.equal((await snapshots.list(project)).length, 2);

  await snapshots.restore(project, first.id);

  assert.equal(
    fs.readFileSync(path.join(project, "index.html"), "utf8"),
    "<h1>Version one</h1>"
  );
  assert.equal(fs.existsSync(path.join(project, "new.css")), false);
  assert.equal(
    fs.readFileSync(path.join(project, ".env"), "utf8"),
    "SECRET=never-store-this"
  );
  assert.equal((await snapshots.list(project))[0].kind, "restore");
});

test("keeps only the configured number of rolling snapshot entries", async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-limit-"));
  const project = path.join(fixture, "project");
  const store = path.join(fixture, "store");
  fs.mkdirSync(project);
  const snapshots = new SnapshotService(store, 2);

  for (let index = 0; index < 4; index += 1) {
    fs.writeFileSync(path.join(project, "index.txt"), String(index));
    await snapshots.create(project, { label: `版本 ${index}` });
  }

  const list = await snapshots.list(project);
  assert.equal(list.length, 2);
  assert.equal(list[0].label, "版本 3");
  assert.equal(list[1].label, "版本 2");
});

test("summarizes files and line counts between snapshots", async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-diff-"));
  const project = path.join(fixture, "project");
  const store = path.join(fixture, "store");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, "index.html"), "<h1>Before</h1>\n");
  const snapshots = new SnapshotService(store, 20);
  const before = await snapshots.create(project, { label: "before" });

  fs.writeFileSync(
    path.join(project, "index.html"),
    "<h1>After</h1>\n<p>More context</p>\n"
  );
  fs.writeFileSync(path.join(project, "style.css"), "h1 { color: lime; }\n");
  const after = await snapshots.create(project, { label: "after" });

  const summary = await snapshots.diff(
    project,
    before.commitSha,
    after.commitSha
  );

  assert.equal(summary.files.length, 2);
  assert.ok(summary.files.some((file) => file.path === "index.html"));
  assert.ok(summary.files.some((file) => file.path === "style.css"));
  assert.ok(summary.additions >= 2);
  assert.match(summary.patch, /More context/);
});
