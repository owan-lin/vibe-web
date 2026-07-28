import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;
const viteCli = path.join(root, "node_modules", "vite", "bin", "vite.js");
const electronCli = path.join(root, "node_modules", "electron", "cli.js");
const children = new Set();

function start(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    ...options
  });
  children.add(child);
  child.once("exit", (code) => {
    children.delete(child);
    if (code && !stopping) {
      process.exitCode = code;
      stop();
    }
  });
  return child;
}

async function waitForVite() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch("http://127.0.0.1:5173", {
        signal: AbortSignal.timeout(1_000)
      });
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Vite did not start within 30 seconds.");
}

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    child.kill();
  }
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);

start(node, [viteCli, "--host", "127.0.0.1", "--port", "5173"]);
await waitForVite();
start(node, [electronCli, "."], {
  env: {
    ...process.env,
    VIBEWEB_DEV_SERVER_URL: "http://127.0.0.1:5173"
  }
});
