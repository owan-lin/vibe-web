const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SNAPSHOT_EXCLUDES = [
  ".env",
  ".env.*",
  ".next/",
  ".vibeweb/",
  ".vite/",
  "*.key",
  "*.pem",
  "build/",
  "coverage/",
  "dist/",
  "node_modules/"
];

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      shell: false,
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => (stdout += chunk));
    child.stderr?.on("data", (chunk) => (stderr += chunk));
    child.once("error", reject);
    child.once("exit", (code) => {
      const result = { code, stdout, stderr };
      if (code === 0 || options.allowFailure) resolve(result);
      else reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
    });
  });
}

function projectId(root) {
  return crypto
    .createHash("sha256")
    .update(path.resolve(root).toLowerCase())
    .digest("hex")
    .slice(0, 18);
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function assertCommitSha(value) {
  const sha = String(value || "");
  if (!/^[a-f0-9]{7,64}$/i.test(sha)) {
    throw new Error("Invalid snapshot commit identifier.");
  }
  return sha;
}

function changeStatus(value) {
  const code = String(value || "").charAt(0);
  if (code === "A") return "added";
  if (code === "M") return "modified";
  if (code === "D") return "deleted";
  if (code === "R" || code === "C") return "renamed";
  return "unknown";
}

function parseChangeSummary(nameStatus, numstat, patch, patchLimit = 16_000) {
  const statusLines = String(nameStatus || "").split(/\r?\n/).filter(Boolean);
  const numberLines = String(numstat || "").split(/\r?\n/).filter(Boolean);
  const files = statusLines.map((line, index) => {
    const parts = line.split("\t");
    const numbers = (numberLines[index] || "").split("\t");
    const additions = Number.parseInt(numbers[0], 10);
    const deletions = Number.parseInt(numbers[1], 10);
    return {
      path: parts.length > 2 ? `${parts[1]} → ${parts[2]}` : parts[1] || "unknown",
      status: changeStatus(parts[0]),
      additions: Number.isFinite(additions) ? additions : 0,
      deletions: Number.isFinite(deletions) ? deletions : 0
    };
  });
  const fullPatch = String(patch || "");

  return {
    files,
    additions: files.reduce((total, file) => total + file.additions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
    patch: fullPatch.slice(0, patchLimit),
    truncated: fullPatch.length > patchLimit
  };
}

class SnapshotService {
  constructor(baseDirectory, limit = 20) {
    this.baseDirectory = baseDirectory;
    this.limit = limit;
  }

  paths(root) {
    const store = path.join(this.baseDirectory, projectId(root));
    return {
      store,
      gitDir: path.join(store, "objects.git"),
      metadata: path.join(store, "snapshots.json")
    };
  }

  gitArgs(root, args) {
    const { gitDir } = this.paths(root);
    return [`--git-dir=${gitDir}`, `--work-tree=${path.resolve(root)}`, ...args];
  }

  async git(root, args, options = {}) {
    return run("git", this.gitArgs(root, args), {
      cwd: path.resolve(root),
      ...options
    });
  }

  async ensure(root) {
    const { store, gitDir } = this.paths(root);
    await fsp.mkdir(store, { recursive: true });
    if (!fs.existsSync(path.join(gitDir, "HEAD"))) {
      await run("git", ["init", "--bare", "--initial-branch=main", gitDir], {
        cwd: path.resolve(root)
      });
      await this.git(root, ["config", "core.bare", "false"]);
      await this.git(root, ["config", "core.autocrlf", "false"]);
    }
    const infoDir = path.join(gitDir, "info");
    await fsp.mkdir(infoDir, { recursive: true });
    await fsp.writeFile(
      path.join(infoDir, "exclude"),
      `${SNAPSHOT_EXCLUDES.join("\n")}\n`,
      "utf8"
    );
  }

  async readMetadata(root) {
    const { metadata } = this.paths(root);
    try {
      const parsed = JSON.parse(await fsp.readFile(metadata, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async writeMetadata(root, snapshots) {
    const { metadata } = this.paths(root);
    await fsp.writeFile(metadata, JSON.stringify(snapshots, null, 2), "utf8");
  }

  async head(root) {
    const result = await this.git(root, ["rev-parse", "HEAD"], { allowFailure: true });
    return result.code === 0 ? result.stdout.trim() : null;
  }

  async create(root, details = {}) {
    await this.ensure(root);
    await this.git(root, ["add", "-A", "--", "."]);

    const staged = await this.git(root, ["diff", "--cached", "--quiet"], {
      allowFailure: true
    });
    const existingHead = await this.head(root);
    if (staged.code !== 0 || !existingHead) {
      const message = String(details.label || "Vibe Web snapshot").slice(0, 180);
      await this.git(root, [
        "-c",
        "user.name=Vibe Web",
        "-c",
        "user.email=snapshots@vibeweb.local",
        "commit",
        "--allow-empty",
        "-m",
        message
      ]);
    }

    const commitSha = await this.head(root);
    const snapshot = {
      id: `${Date.now()}-${commitSha.slice(0, 8)}`,
      commitSha,
      createdAt: new Date().toISOString(),
      label: details.label || "自动快照",
      kind: details.kind || "manual",
      prompt: details.prompt ? String(details.prompt).slice(0, 500) : "",
      selectionCount: Number(details.selectionCount || 0),
      pinned: Boolean(details.pinned)
    };

    const snapshots = await this.readMetadata(root);
    snapshots.unshift(snapshot);
    const pinned = snapshots.filter((item) => item.pinned);
    const rolling = snapshots.filter((item) => !item.pinned).slice(0, this.limit);
    const retained = [...pinned, ...rolling].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    await this.writeMetadata(root, retained);
    return snapshot;
  }

  async list(root) {
    await this.ensure(root);
    return this.readMetadata(root);
  }

  async treeFiles(root, commitSha) {
    if (!commitSha) return [];
    const result = await this.git(root, [
      "ls-tree",
      "-r",
      "-z",
      "--name-only",
      commitSha
    ]);
    return result.stdout.split("\0").filter(Boolean);
  }

  async diff(root, fromCommit, toCommit) {
    await this.ensure(root);
    const from = assertCommitSha(fromCommit);
    const to = assertCommitSha(toCommit);
    if (from === to) return parseChangeSummary("", "", "");

    const [names, numbers, patch] = await Promise.all([
      this.git(root, ["diff", "--name-status", "-M", from, to, "--", "."]),
      this.git(root, ["diff", "--numstat", "-M", from, to, "--", "."]),
      this.git(root, [
        "diff",
        "--no-ext-diff",
        "--unified=3",
        from,
        to,
        "--",
        "."
      ])
    ]);

    return parseChangeSummary(names.stdout, numbers.stdout, patch.stdout);
  }

  async restore(root, snapshotId) {
    await this.ensure(root);
    const snapshots = await this.readMetadata(root);
    const target = snapshots.find((item) => item.id === snapshotId);
    if (!target) throw new Error("找不到这个快照。");

    const currentHead = await this.head(root);
    const [currentFiles, targetFiles] = await Promise.all([
      this.treeFiles(root, currentHead),
      this.treeFiles(root, target.commitSha)
    ]);

    await this.git(root, ["checkout", "-f", target.commitSha, "--", "."]);

    const targetSet = new Set(targetFiles);
    for (const relative of currentFiles) {
      if (targetSet.has(relative)) continue;
      const absolute = path.resolve(root, ...relative.split("/"));
      if (!isInside(path.resolve(root), absolute)) {
        throw new Error(`拒绝删除项目目录外的路径：${relative}`);
      }
      await fsp.rm(absolute, { force: true });
    }

    return this.create(root, {
      label: `恢复到：${target.label}`,
      kind: "restore",
      prompt: target.prompt,
      selectionCount: target.selectionCount
    });
  }
}

module.exports = {
  SNAPSHOT_EXCLUDES,
  SnapshotService,
  parseChangeSummary,
  projectId
};
