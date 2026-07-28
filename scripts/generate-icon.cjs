const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const source = path.join(__dirname, "..", "build", "icon.svg");
  const destination = path.join(__dirname, "..", "build", "icon.png");
  const svg = fs.readFileSync(source, "utf8");
  const svgUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  const html = [
    "<!doctype html><html><head><style>",
    "html,body{margin:0;width:512px;height:512px;overflow:hidden;background:transparent}",
    "img{display:block;width:512px;height:512px}",
    "</style></head><body>",
    `<img src="${svgUrl}">`,
    "</body></html>"
  ].join("");
  const window = new BrowserWindow({
    show: false,
    width: 512,
    height: 512,
    transparent: true,
    backgroundColor: "#00000000",
    webPreferences: { offscreen: true }
  });
  await window.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
  );
  const image = await window.webContents.capturePage({
    x: 0,
    y: 0,
    width: 512,
    height: 512
  });
  const png = image.toPNG();
  fs.writeFileSync(destination, png);
  window.destroy();
  process.stdout.write(`Generated ${destination} (${png.length} bytes)\n`);
  app.quit();
}).catch((error) => {
  process.stderr.write(`${error.stack || error.message || error}\n`);
  app.exit(1);
});
