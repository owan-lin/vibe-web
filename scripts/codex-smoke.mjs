import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import codexModule from "../electron/lib/codex-service.cjs";
import snapshotModule from "../electron/lib/snapshot-service.cjs";
import proxyModule from "../electron/lib/proxy-settings.cjs";

const { CodexService } = codexModule;
const { SnapshotService } = snapshotModule;
const { codexEnvironment, normalizeProxyUrl } = proxyModule;
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "vibeweb-codex-smoke-"));
const projectRoot = path.join(tempRoot, "project");
const snapshotRoot = path.join(tempRoot, "snapshots");
const exampleRoot = path.resolve("examples", "demo-site");

await fs.cp(exampleRoot, projectRoot, { recursive: true });

const activities = [];
const snapshots = new SnapshotService(snapshotRoot, 20);
const codex = new CodexService(snapshots, (activity) => {
  activities.push(activity);
  if (activity?.text) process.stdout.write(`[${activity.type}] ${activity.text}\n`);
});
const proxyUrl = process.env.VIBEWEB_PROXY_URL
  ? normalizeProxyUrl(process.env.VIBEWEB_PROXY_URL)
  : "";
codex.setEnvironment(codexEnvironment(process.env, proxyUrl));

try {
  const result = await codex.run({
    root: projectRoot,
    prompt:
      '只做一个测试修改：给 index.html 的 body 元素添加 data-codex-smoke="ok" 属性，不要改变其他内容。',
    selections: [],
    mode: "edit"
  });
  const html = await fs.readFile(path.join(projectRoot, "index.html"), "utf8");
  const list = await snapshots.list(projectRoot);

  if (!html.includes('data-codex-smoke="ok"')) {
    throw new Error("Codex 返回成功，但目标测试属性没有写入 index.html。");
  }
  if (list.length !== 2) {
    throw new Error(`预期生成 2 个快照，实际生成 ${list.length} 个。`);
  }
  if (result.before.commitSha === result.after.commitSha) {
    throw new Error("修改前后的快照提交相同，测试修改可能没有被记录。");
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        activities: activities.length,
        snapshots: list.length,
        before: result.before.commitSha.slice(0, 8),
        after: result.after.commitSha.slice(0, 8)
      },
      null,
      2
    )}\n`
  );
} catch (error) {
  process.stderr.write(`Codex smoke test failed in ${tempRoot}\n`);
  throw error;
}
