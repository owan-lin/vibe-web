const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { detectFramework, scanProject } = require("../electron/lib/project-scanner.cjs");

function fixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "vibeweb-scanner-"));
}

test("detects a static HTML project", () => {
  const root = fixture();
  fs.writeFileSync(path.join(root, "index.html"), "<main><h1>Hello</h1></main>");

  const project = scanProject(root);

  assert.equal(project.framework.id, "static");
  assert.equal(project.framework.supported, true);
  assert.equal(project.fileTree[0].name, "index.html");
});

test("detects React + Vite and extracts named components", () => {
  const root = fixture();
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "demo-site",
      scripts: { dev: "vite" },
      dependencies: { react: "^19.0.0" },
      devDependencies: { vite: "^8.0.0" }
    })
  );
  fs.writeFileSync(
    path.join(root, "src", "App.tsx"),
    "export function Hero(){return <section />} \nexport const Footer = () => <footer />"
  );

  const project = scanProject(root);

  assert.equal(project.name, "demo-site");
  assert.equal(project.framework.id, "vite-react");
  assert.equal(project.hasNodeModules, false);
  assert.ok(project.warnings.some((warning) => warning.includes("依赖")));
  assert.deepEqual(
    project.sourceOutline[0].children.map((item) => item.name),
    ["Hero", "Footer"]
  );
});

test("framework detection accepts Next.js for preview", () => {
  const framework = detectFramework("C:\\unused", {
    dependencies: { next: "^16.0.0", react: "^19.0.0" }
  });

  assert.equal(framework.id, "next");
  assert.equal(framework.supported, true);
});

test("detects Vue, Svelte, Astro, and custom dev-script projects", () => {
  assert.equal(
    detectFramework("C:\\unused", {
      dependencies: { vue: "^3.0.0" },
      devDependencies: { vite: "^8.0.0" }
    }).id,
    "vite-vue"
  );
  assert.equal(
    detectFramework("C:\\unused", {
      dependencies: { svelte: "^5.0.0" },
      devDependencies: { vite: "^8.0.0" }
    }).id,
    "vite-svelte"
  );
  assert.equal(
    detectFramework("C:\\unused", {
      dependencies: { astro: "^6.0.0" }
    }).id,
    "astro"
  );
  assert.equal(
    detectFramework("C:\\unused", { scripts: { dev: "serve ." } }).id,
    "custom-dev"
  );
});
