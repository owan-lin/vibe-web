const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForUrl(url, child, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child?.exitCode !== null) {
      throw new Error("项目的开发服务器提前退出。");
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok || response.status < 500) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("等待网站预览启动超时。");
}

function packageCommand(manager) {
  if (manager === "pnpm") return { command: "pnpm", install: ["install"] };
  if (manager === "yarn") return { command: "yarn", install: ["install"] };
  if (manager === "bun") return { command: "bun", install: ["install"] };
  return { command: "npm", install: ["install"] };
}

class PreviewManager {
  constructor(onLog = () => {}) {
    this.onLog = onLog;
    this.current = null;
  }

  async stop() {
    if (!this.current) return;
    const { child, server } = this.current;
    this.current = null;
    if (child && child.exitCode === null) child.kill();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  async start(project) {
    await this.stop();
    if (project.framework.id === "static") return this.startStatic(project.root);
    return this.startDevServer(project);
  }

  async startStatic(root) {
    const port = await getFreePort();
    const server = http.createServer(async (request, response) => {
      try {
        const requestUrl = new URL(request.url || "/", `http://127.0.0.1:${port}`);
        let relative = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, "");
        if (!relative || relative.endsWith("/")) relative += "index.html";

        let absolute = path.resolve(root, relative);
        if (!isInside(root, absolute)) {
          response.writeHead(403).end("Forbidden");
          return;
        }

        try {
          const stat = await fsp.stat(absolute);
          if (stat.isDirectory()) absolute = path.join(absolute, "index.html");
        } catch {
          absolute = path.join(root, "index.html");
        }

        const content = await fsp.readFile(absolute);
        response.writeHead(200, {
          "Content-Type": MIME_TYPES[path.extname(absolute).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-store"
        });
        response.end(content);
      } catch (error) {
        response.writeHead(404).end(error.message);
      }
    });

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });

    const url = `http://127.0.0.1:${port}`;
    this.current = { root, server, url, type: "static" };
    return { url, type: "static" };
  }

  async startDevServer(project) {
    if (!project.hasNodeModules) {
      const error = new Error("项目依赖尚未安装。");
      error.code = "DEPENDENCIES_MISSING";
      throw error;
    }
    if (!project.scripts.dev) {
      const error = new Error("package.json 中没有 dev 脚本。");
      error.code = "DEV_SCRIPT_MISSING";
      throw error;
    }

    const port = await getFreePort();
    const { command } = packageCommand(project.packageManager);
    const args =
      project.packageManager === "npm"
        ? ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port)]
        : ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port)];

    const child = spawn(command, args, {
      cwd: project.root,
      env: { ...process.env, BROWSER: "none" },
      shell: process.platform === "win32",
      windowsHide: true
    });

    const logs = [];
    const capture = (chunk) => {
      const text = String(chunk);
      logs.push(text);
      if (logs.length > 80) logs.shift();
      this.onLog(text);
    };
    child.stdout?.on("data", capture);
    child.stderr?.on("data", capture);

    const url = `http://127.0.0.1:${port}`;
    this.current = { root: project.root, child, url, type: "dev", logs };
    try {
      await waitForUrl(url, child);
    } catch (error) {
      if (child.exitCode === null) child.kill();
      error.details = logs.join("").slice(-4_000);
      throw error;
    }
    return { url, type: "dev" };
  }

  async installDependencies(project, onProgress = () => {}) {
    if (!project.hasPackageJson) throw new Error("这个项目没有 package.json。");
    const { command, install } = packageCommand(project.packageManager);
    return new Promise((resolve, reject) => {
      const child = spawn(command, install, {
        cwd: project.root,
        env: { ...process.env },
        shell: process.platform === "win32",
        windowsHide: true
      });
      child.stdout?.on("data", (chunk) => onProgress(String(chunk)));
      child.stderr?.on("data", (chunk) => onProgress(String(chunk)));
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${project.packageManager} install 退出，代码 ${code}`));
      });
    });
  }

  async buildForExport(project, onProgress = () => {}) {
    if (project.framework.id === "static") return project.root;
    if (!project.hasNodeModules) {
      const error = new Error("项目依赖尚未安装，无法生成发布版。");
      error.code = "DEPENDENCIES_MISSING";
      throw error;
    }
    if (!project.scripts.build) {
      const error = new Error(
        "package.json 中没有 build 脚本；你仍可以导出源码备份。"
      );
      error.code = "BUILD_SCRIPT_MISSING";
      throw error;
    }
    if (["next", "sveltekit"].includes(project.framework.id)) {
      const error = new Error(
        `${project.framework.label} 项目的发布产物取决于服务端或适配器配置，请先使用“源码备份”。`
      );
      error.code = "FRAMEWORK_EXPORT_UNSUPPORTED";
      throw error;
    }

    const { command } = packageCommand(project.packageManager);
    const args = ["run", "build"];
    if (project.framework.id.startsWith("vite")) {
      args.push("--", "--base", "./");
    }

    await new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: project.root,
        env: { ...process.env, BROWSER: "none" },
        shell: process.platform === "win32",
        windowsHide: true
      });
      const logs = [];
      const capture = (chunk) => {
        const text = String(chunk);
        logs.push(text);
        if (logs.length > 120) logs.shift();
        onProgress(text);
      };
      child.stdout?.on("data", capture);
      child.stderr?.on("data", capture);
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0) resolve();
        else {
          const error = new Error(
            `网站构建失败（${project.packageManager} 退出码 ${code}）。`
          );
          error.code = "BUILD_FAILED";
          error.details = logs.join("").slice(-6_000);
          reject(error);
        }
      });
    });

    const candidates = ["dist", "build", "out"];
    for (const candidate of candidates) {
      const directory = path.join(project.root, candidate);
      try {
        if ((await fsp.stat(directory)).isDirectory()) return directory;
      } catch {
        // Try the next conventional output directory.
      }
    }
    const error = new Error(
      "构建命令已完成，但没有找到 dist、build 或 out 发布目录。"
    );
    error.code = "BUILD_OUTPUT_MISSING";
    throw error;
  }
}

module.exports = {
  PreviewManager,
  getFreePort,
  isInside
};
