const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { ZipArchive } = require("archiver");

const SOURCE_EXPORT_EXCLUDES = [
  ".git/**",
  ".next/**",
  ".vibeweb/**",
  ".vite/**",
  "build/**",
  "coverage/**",
  "dist/**",
  "node_modules/**",
  "out/**",
  "release/**",
  ".env",
  ".env.*",
  "**/*.key",
  "**/*.pem"
];

const PUBLISH_EXPORT_EXCLUDES = [
  ".git/**",
  ".next/**",
  ".vibeweb/**",
  ".vite/**",
  "coverage/**",
  "node_modules/**",
  "release/**",
  ".env",
  ".env.*",
  "**/*.key",
  "**/*.pem"
];

function safeFileName(value) {
  const cleaned = String(value || "website")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return cleaned || "website";
}

function zipDirectory(sourceDirectory, destination, options = {}) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(destination);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    let settled = false;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    output.once("close", () => {
      if (settled) return;
      settled = true;
      resolve({ bytes: archive.pointer() });
    });
    output.once("error", fail);
    archive.once("error", fail);
    archive.once("warning", (error) => {
      if (error.code !== "ENOENT") fail(error);
    });
    archive.pipe(output);
    archive.glob("**/*", {
      cwd: sourceDirectory,
      dot: true,
      follow: false,
      ignore: options.ignore || []
    });
    archive.finalize().catch(fail);
  });
}

class ExportService {
  async exportDirectory({
    sourceDirectory,
    destination,
    kind,
    projectName
  }) {
    const source = path.resolve(sourceDirectory);
    const target = path.resolve(destination);
    const stat = await fsp.stat(source);
    if (!stat.isDirectory()) throw new Error("找不到要导出的网站目录。");
    if (path.extname(target).toLowerCase() !== ".zip") {
      throw new Error("网站导出文件必须使用 .zip 扩展名。");
    }

    await fsp.mkdir(path.dirname(target), { recursive: true });
    const targetRelative = path.relative(source, target).split(path.sep).join("/");
    const targetIsInsideSource =
      targetRelative &&
      !targetRelative.startsWith("../") &&
      targetRelative !== ".." &&
      !path.isAbsolute(targetRelative);
    const ignore =
      kind === "source"
        ? [...SOURCE_EXPORT_EXCLUDES]
        : [...PUBLISH_EXPORT_EXCLUDES];
    if (targetIsInsideSource) ignore.push(targetRelative);
    const result = await zipDirectory(source, target, {
      ignore
    });
    if (!result.bytes) throw new Error("生成的 ZIP 文件为空。");

    return {
      filePath: target,
      bytes: result.bytes,
      kind,
      projectName,
      createdAt: new Date().toISOString()
    };
  }
}

module.exports = {
  ExportService,
  PUBLISH_EXPORT_EXCLUDES,
  SOURCE_EXPORT_EXCLUDES,
  safeFileName,
  zipDirectory
};
