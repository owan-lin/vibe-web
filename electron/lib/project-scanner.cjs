const fs = require("node:fs");
const path = require("node:path");

const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".vibeweb",
  ".vite",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out"
]);

const SOURCE_EXTENSIONS = new Set([
  ".astro",
  ".css",
  ".html",
  ".htm",
  ".js",
  ".jsx",
  ".json",
  ".md",
  ".mjs",
  ".scss",
  ".svelte",
  ".ts",
  ".tsx",
  ".vue"
]);

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function relativePath(root, target) {
  return path.relative(root, target).split(path.sep).join("/");
}

function scanDirectory(root, current = root, state = { count: 0 }, depth = 0) {
  if (state.count >= 800 || depth > 12) return [];

  let entries = [];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => !entry.name.startsWith(".") || entry.name === ".env.example")
    .filter((entry) => !(entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)))
    .filter((entry) => {
      if (entry.isDirectory()) return true;
      return SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase());
    })
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .map((entry) => {
      state.count += 1;
      const absolute = path.join(current, entry.name);
      const node = {
        id: relativePath(root, absolute),
        name: entry.name,
        path: relativePath(root, absolute),
        type: entry.isDirectory() ? "directory" : "file"
      };
      if (entry.isDirectory()) {
        node.children = scanDirectory(root, absolute, state, depth + 1);
      }
      return node;
    });
}

function detectFramework(root, packageJson) {
  const dependencies = {
    ...(packageJson?.dependencies || {}),
    ...(packageJson?.devDependencies || {})
  };

  if (dependencies.next) {
    return {
      id: "next",
      label: "Next.js",
      supported: true,
      note: "可以预览与选取元素，源码定位优化将在后续版本加入。"
    };
  }
  if (dependencies.astro) {
    return { id: "astro", label: "Astro", supported: true };
  }
  if (dependencies["@sveltejs/kit"]) {
    return {
      id: "sveltekit",
      label: "SvelteKit",
      supported: true,
      note: "可以预览和选取元素；发布目录取决于项目适配器配置。"
    };
  }
  if (dependencies.svelte && dependencies.vite) {
    return { id: "vite-svelte", label: "Svelte + Vite", supported: true };
  }
  if (dependencies.vue && dependencies.vite) {
    return { id: "vite-vue", label: "Vue + Vite", supported: true };
  }
  if (dependencies.vite && dependencies.react) {
    return { id: "vite-react", label: "React + Vite", supported: true };
  }
  if (dependencies.vite) {
    return { id: "vite", label: "Vite", supported: true };
  }
  if (dependencies.react) {
    return {
      id: "react",
      label: "React",
      supported: true,
      note: "将使用项目现有的 dev 脚本启动。"
    };
  }
  if (packageJson?.scripts?.dev) {
    return {
      id: "custom-dev",
      label: "Custom web app",
      supported: true,
      note: "将使用项目现有的 dev 脚本启动预览。"
    };
  }
  if (
    fs.existsSync(path.join(root, "index.html")) ||
    fs.existsSync(path.join(root, "index.htm"))
  ) {
    return { id: "static", label: "HTML", supported: true };
  }
  return {
    id: packageJson ? "node" : "unknown",
    label: packageJson ? "Web project" : "Unknown",
    supported: false,
    note: "没有找到可启动的 HTML 入口或前端 dev 脚本。"
  };
}

function detectPackageManager(root) {
  if (fs.existsSync(path.join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(root, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(root, "bun.lockb"))) return "bun";
  return "npm";
}

function extractComponents(root, fileTree) {
  const components = [];
  const files = [];

  function collect(nodes) {
    for (const node of nodes) {
      if (node.type === "directory") collect(node.children || []);
      else if (/\.(jsx?|tsx?|vue|svelte|astro)$/i.test(node.path)) files.push(node.path);
    }
  }
  collect(fileTree);

  for (const file of files.slice(0, 180)) {
    const absolute = path.join(root, ...file.split("/"));
    let source = "";
    try {
      const stat = fs.statSync(absolute);
      if (stat.size > 500_000) continue;
      source = fs.readFileSync(absolute, "utf8");
    } catch {
      continue;
    }

    const names = new Set();
    if (/\.(vue|svelte|astro)$/i.test(file)) {
      const inferred = path.basename(file, path.extname(file));
      if (/^[A-Z][A-Za-z0-9_]*$/.test(inferred)) names.add(inferred);
    }
    const patterns = [
      /(?:export\s+default\s+)?function\s+([A-Z][A-Za-z0-9_]*)\s*\(/g,
      /(?:export\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:\([^)]*\)|[A-Za-z0-9_]+)\s*=>/g,
      /class\s+([A-Z][A-Za-z0-9_]*)\s+extends\s+(?:React\.)?Component/g
    ];
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) names.add(match[1]);
    }

    if (names.size || /<(?:section|main|header|footer|nav)\b/i.test(source)) {
      components.push({
        id: `source:${file}`,
        name: path.basename(file),
        path: file,
        type: "file",
        children: [...names].slice(0, 20).map((name) => ({
          id: `component:${file}:${name}`,
          name,
          path: file,
          type: "component"
        }))
      });
    }
  }

  return components;
}

function scanProject(root) {
  const resolvedRoot = path.resolve(root);
  const stat = fs.statSync(resolvedRoot);
  if (!stat.isDirectory()) throw new Error("Selected project path is not a directory.");

  const packageJson = readJson(path.join(resolvedRoot, "package.json"));
  const fileTree = scanDirectory(resolvedRoot);
  const framework = detectFramework(resolvedRoot, packageJson);
  const scripts = packageJson?.scripts || {};
  const warnings = [];

  if (!framework.supported && framework.note) warnings.push(framework.note);
  if (packageJson && !scripts.dev && framework.id !== "static") {
    warnings.push("package.json 中没有 dev 脚本，预览可能无法启动。");
  }
  if (packageJson && !fs.existsSync(path.join(resolvedRoot, "node_modules"))) {
    warnings.push("项目依赖尚未安装。");
  }

  return {
    root: resolvedRoot,
    name: packageJson?.name || path.basename(resolvedRoot),
    framework,
    packageManager: detectPackageManager(resolvedRoot),
    hasPackageJson: Boolean(packageJson),
    hasNodeModules: fs.existsSync(path.join(resolvedRoot, "node_modules")),
    scripts,
    fileTree,
    sourceOutline: extractComponents(resolvedRoot, fileTree),
    warnings
  };
}

module.exports = {
  IGNORED_DIRECTORIES,
  detectFramework,
  scanProject
};
