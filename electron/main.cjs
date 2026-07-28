const { app, BrowserWindow, dialog, ipcMain, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { CodexService } = require("./lib/codex-service.cjs");
const { PreviewManager } = require("./lib/preview-manager.cjs");
const { scanProject } = require("./lib/project-scanner.cjs");
const { SnapshotService } = require("./lib/snapshot-service.cjs");
const { ProxySettingsService } = require("./lib/proxy-settings.cjs");

let mainWindow = null;
let activeProject = null;
let previewManager = null;
let snapshotService = null;
let codexService = null;
let proxySettingsService = null;

function emit(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function toError(error) {
  return {
    ok: false,
    error: error?.message || String(error),
    code: error?.code || "UNKNOWN",
    details: error?.details || ""
  };
}

function assertActiveRoot(candidate) {
  if (!activeProject) throw new Error("请先打开一个网站项目。");
  const requested = path.resolve(candidate || "");
  if (requested !== path.resolve(activeProject.root)) {
    throw new Error("请求的项目与当前已授权项目不一致。");
  }
  return activeProject.root;
}

async function chooseProjectDirectory(options = {}) {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: options.title || "选择网站项目文件夹",
    buttonLabel: options.buttonLabel || "打开项目",
    properties: ["openDirectory", ...(options.createDirectory ? ["createDirectory"] : [])]
  });
  return result.canceled ? null : result.filePaths[0];
}

function registerIpc() {
  ipcMain.handle("proxy:get", async () => {
    try {
      return { ok: true, settings: await proxySettingsService.get() };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("proxy:set", async (_event, settings) => {
    try {
      const saved = await proxySettingsService.set(settings);
      const configured = await proxySettingsService.environment(process.env);
      codexService.setEnvironment(configured.environment);
      emit("codex:activity", {
        type: "status",
        text: saved.effectiveUrl
          ? `Codex 代理已切换为 ${saved.effectiveUrl}`
          : "Codex 已切换为直连模式"
      });
      return { ok: true, settings: saved };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("project:select", async () => {
    try {
      const root = await chooseProjectDirectory();
      if (!root) return { ok: true, canceled: true };
      await previewManager.stop();
      if (activeProject) codexService.forget(activeProject.root);
      activeProject = scanProject(root);
      return { ok: true, project: activeProject };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("project:create", async (_event, { prompt }) => {
    try {
      if (!prompt?.trim()) throw new Error("请先描述你想创建的网站。");
      const root = await chooseProjectDirectory({
        title: "选择新网站保存位置",
        buttonLabel: "在这里创建",
        createDirectory: true
      });
      if (!root) return { ok: true, canceled: true };

      const entries = fs.readdirSync(root).filter((name) => name !== ".git");
      if (entries.length) {
        const confirmation = await dialog.showMessageBox(mainWindow, {
          type: "warning",
          title: "文件夹不是空的",
          message: "这个文件夹已有内容。Codex 可能会修改其中的文件。",
          detail: root,
          buttons: ["取消", "继续创建"],
          defaultId: 0,
          cancelId: 0
        });
        if (confirmation.response !== 1) return { ok: true, canceled: true };
      }

      await previewManager.stop();
      activeProject = {
        root: path.resolve(root),
        name: path.basename(root),
        framework: { id: "pending", label: "正在创建", supported: true },
        packageManager: "npm",
        hasPackageJson: false,
        hasNodeModules: false,
        scripts: {},
        fileTree: [],
        sourceOutline: [],
        warnings: []
      };
      const result = await codexService.run({
        root: activeProject.root,
        prompt,
        selections: [],
        mode: "create"
      });
      activeProject = scanProject(root);
      return { ok: true, project: activeProject, result };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("project:rescan", async (_event, { root }) => {
    try {
      assertActiveRoot(root);
      activeProject = scanProject(root);
      return { ok: true, project: activeProject };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("project:show-in-folder", async (_event, { root }) => {
    try {
      const authorized = assertActiveRoot(root);
      shell.showItemInFolder(authorized);
      return { ok: true };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("preview:start", async (_event, { root }) => {
    try {
      assertActiveRoot(root);
      activeProject = scanProject(root);
      const preview = await previewManager.start(activeProject);
      return { ok: true, preview, project: activeProject };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("preview:stop", async () => {
    await previewManager.stop();
    return { ok: true };
  });

  ipcMain.handle("project:install", async (_event, { root }) => {
    try {
      assertActiveRoot(root);
      activeProject = scanProject(root);
      emit("project:install-progress", { text: "开始安装项目依赖…" });
      await previewManager.installDependencies(activeProject, (text) => {
        emit("project:install-progress", { text });
      });
      activeProject = scanProject(root);
      emit("project:install-progress", { text: "依赖安装完成。" });
      return { ok: true, project: activeProject };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("codex:run", async (_event, payload) => {
    try {
      const root = assertActiveRoot(payload.root);
      const result = await codexService.run({
        root,
        prompt: payload.prompt,
        selections: Array.isArray(payload.selections) ? payload.selections : []
      });
      activeProject = scanProject(root);
      return {
        ok: true,
        result,
        project: activeProject,
        snapshots: await snapshotService.list(root)
      };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("snapshots:list", async (_event, { root }) => {
    try {
      const authorized = assertActiveRoot(root);
      return { ok: true, snapshots: await snapshotService.list(authorized) };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("snapshots:restore", async (_event, { root, snapshotId }) => {
    try {
      const authorized = assertActiveRoot(root);
      const snapshot = await snapshotService.restore(authorized, snapshotId);
      activeProject = scanProject(root);
      return {
        ok: true,
        snapshot,
        project: activeProject,
        snapshots: await snapshotService.list(authorized)
      };
    } catch (error) {
      return toError(error);
    }
  });

  ipcMain.handle("runtime:info", () => ({
    ok: true,
    webviewPreloadUrl: pathToFileURL(
      path.join(__dirname, "webview-preload.cjs")
    ).toString()
  }));
}

function createWindow() {
  const preloadPath = path.join(__dirname, "preload.cjs");
  const webviewPreloadPath = path.join(__dirname, "webview-preload.cjs");

  mainWindow = new BrowserWindow({
    title: "Vibe Web",
    width: 1540,
    height: 960,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: "#0b0d10",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });

  mainWindow.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    let parsed;
    try {
      parsed = new URL(params.src);
    } catch {
      event.preventDefault();
      return;
    }
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      !["127.0.0.1", "localhost"].includes(parsed.hostname)
    ) {
      event.preventDefault();
      return;
    }
    webPreferences.preload = webviewPreloadPath;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });

  mainWindow.webContents.on("did-attach-webview", (_event, guest) => {
    guest.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    guest.on("will-navigate", (event, url) => {
      try {
        const parsed = new URL(url);
        if (["127.0.0.1", "localhost"].includes(parsed.hostname)) return;
      } catch {
        // Invalid and non-local URLs are blocked below.
      }
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    });
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  const devUrl = process.env.VIBEWEB_DEV_SERVER_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const appData = path.join(app.getPath("userData"), "snapshots");
  const settingsPath = path.join(app.getPath("userData"), "settings.json");
  snapshotService = new SnapshotService(appData, 20);
  previewManager = new PreviewManager((text) =>
    emit("preview:log", { text: String(text) })
  );
  codexService = new CodexService(snapshotService, (activity) =>
    emit("codex:activity", activity)
  );
  proxySettingsService = new ProxySettingsService(settingsPath, () =>
    session.defaultSession.resolveProxy("https://chatgpt.com/")
  );
  const proxyConfiguration = await proxySettingsService.environment(process.env);
  codexService.setEnvironment(proxyConfiguration.environment);
  registerIpc();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  previewManager?.stop();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
