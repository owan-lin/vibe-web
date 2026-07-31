const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, ipcMain } = require("electron");

const fixture = `<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>Selection fixture</title></head>
  <body>
    <main>
      <section aria-label="Plans">
        <h2>选择方案</h2>
        <button class="cta" id="primary">立即开始</button>
        <button class="cta">团队方案</button>
        <button class="cta">企业方案</button>
      </section>
    </main>
  </body>
</html>`;

function hostPage(preloadUrl, fixtureUrl) {
  const script = `
    const { ipcRenderer } = require("electron");
    const webview = document.querySelector("webview");
    let phase = 0;
    let primary = null;
    const finish = (payload) => ipcRenderer.send("selection-smoke:done", payload);

    webview.addEventListener("dom-ready", () => {
      webview.send("vibeweb:set-select-mode", true);
      webview.send("vibeweb:select-selector", "#primary");
    });

    webview.addEventListener("ipc-message", async (event) => {
      try {
        if (event.channel === "vibeweb:selection") {
          primary = event.args[0];
          webview.send("vibeweb:select-related", {
            selector: primary.selector,
            relation: "section"
          });
          return;
        }
        if (event.channel !== "vibeweb:selections") return;
        const selections = event.args[0];
        if (phase === 0) {
          phase = 1;
          if (selections[0]?.tag !== "section") {
            throw new Error("section relation did not resolve a section");
          }
          webview.send("vibeweb:select-related", {
            selector: primary.selector,
            relation: "similar"
          });
          return;
        }
        if (phase === 1) {
          phase = 2;
          webview.send(
            "vibeweb:set-selections",
            selections.map((selection) => selection.selector)
          );
          setTimeout(async () => {
            const marks = await webview.executeJavaScript(
              'document.querySelectorAll("[data-vibeweb-overlay=selection-mark]").length'
            );
            finish({ primary, similarCount: selections.length, marks });
          }, 180);
        }
      } catch (error) {
        finish({ error: error.message });
      }
    });
  `;

  return `<!doctype html><html><body style="margin:0">
    <webview
      src="${fixtureUrl}"
      preload="${preloadUrl}"
      style="display:flex;width:900px;height:700px"
    ></webview>
    <script>${script.replace(/<\/script>/gi, "<\\/script>")}</script>
  </body></html>`;
}

async function run() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(fixture);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const preloadPath = path.resolve(__dirname, "..", "electron", "webview-preload.cjs");
  const window = new BrowserWindow({
    show: false,
    width: 920,
    height: 740,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: true,
      sandbox: false,
      webviewTag: true
    }
  });
  window.webContents.on("will-attach-webview", (_event, webPreferences) => {
    webPreferences.preload = preloadPath;
    webPreferences.contextIsolation = true;
    webPreferences.nodeIntegration = false;
    webPreferences.sandbox = true;
  });

  const timeout = setTimeout(() => {
    console.error("Selection smoke test timed out.");
    app.exit(1);
  }, 12_000);

  ipcMain.once("selection-smoke:done", (_event, result) => {
    try {
      if (result.error) throw new Error(result.error);
      assert.equal(result.primary.role, "button");
      assert.equal(result.primary.name, "立即开始");
      assert.match(result.primary.fingerprint, /^vw-/);
      assert.equal(result.primary.page.title, "Selection fixture");
      assert.ok(result.primary.page.viewport.width > 0);
      assert.ok(result.primary.locatorCandidates.includes("#primary"));
      assert.equal(result.similarCount, 3);
      assert.equal(result.marks, 3);
      console.log(JSON.stringify({ ok: true, ...result }));
      clearTimeout(timeout);
      server.close(() => app.exit(0));
    } catch (error) {
      console.error(error.stack || error.message);
      clearTimeout(timeout);
      server.close(() => app.exit(1));
    }
  });

  const html = hostPage(
    pathToFileURL(preloadPath).toString(),
    `http://127.0.0.1:${port}`
  );
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

app.whenReady().then(run).catch((error) => {
  console.error(error.stack || error.message);
  app.exit(1);
});
