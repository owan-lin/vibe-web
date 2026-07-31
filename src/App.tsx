import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type {
  Activity,
  CodexRunResult,
  EditIntent,
  ElementSelection,
  ExportKind,
  IpcResult,
  ProjectInfo,
  ProjectTreeNode,
  ProxySettings,
  RuntimeOutline,
  RuntimeOutlineNode,
  Snapshot,
  WebsiteExport
} from "./types";

type IconName =
  | "arrow-left"
  | "arrow-right"
  | "check"
  | "chevron"
  | "clock"
  | "code"
  | "cursor"
  | "download"
  | "folder"
  | "layers"
  | "monitor"
  | "phone"
  | "plus"
  | "refresh"
  | "send"
  | "sparkles"
  | "tablet"
  | "trash"
  | "undo"
  | "x";

const iconPaths: Record<IconName, ReactNode> = {
  "arrow-left": <path d="m15 18-6-6 6-6" />,
  "arrow-right": <path d="m9 18 6-6-6-6" />,
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  code: <path d="m8 9-3 3 3 3m8-6 3 3-3 3m-2-9-4 12" />,
  cursor: <path d="m5 3 13 9-6 1-3 6L5 3Z" />,
  download: (
    <>
      <path d="M12 3v12m-4-4 4 4 4-4" />
      <path d="M5 19h14" />
    </>
  ),
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  monitor: (
    <>
      <rect height="13" rx="2" width="19" x="2.5" y="3" />
      <path d="M8 21h8m-4-5v5" />
    </>
  ),
  phone: (
    <>
      <rect height="21" rx="2.5" width="12" x="6" y="1.5" />
      <path d="M10 18.5h4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2 5.5" />
      <path d="M20 5v6h-6" />
    </>
  ),
  send: <path d="m4 4 17 8-17 8 3-8-3-8Zm3 8h14" />,
  sparkles: (
    <>
      <path d="m12 3 1.2 3.3L17 8l-3.8 1.7L12 13l-1.2-3.3L7 8l3.8-1.7L12 3Z" />
      <path d="m5 14 .8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14Zm13-1 .7 1.8 1.8.7-1.8.7L18 18l-.7-1.8-1.8-.7 1.8-.7L18 13Z" />
    </>
  ),
  tablet: (
    <>
      <rect height="17" rx="2" width="21" x="1.5" y="3.5" />
      <path d="M18 10h.01" />
    </>
  ),
  trash: (
    <>
      <path d="M5 7h14M9 7V4h6v3m2 0-1 13H8L7 7" />
      <path d="M10 11v5m4-5v5" />
    </>
  ),
  undo: (
    <>
      <path d="M9 7 4 12l5 5" />
      <path d="M5 12h8a6 6 0 0 1 6 6" />
    </>
  ),
  x: <path d="m7 7 10 10M17 7 7 17" />
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      {iconPaths[name]}
    </svg>
  );
}

function resultError<T extends object>(result: IpcResult<T>) {
  return result.ok ? "" : result.error || "操作失败，请重试。";
}

function pathLabel(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? "首页" : parsed.pathname;
  } catch {
    return url || "页面";
  }
}

function timeAgo(value: string) {
  const distance = Date.now() - new Date(value).getTime();
  const minutes = Math.max(0, Math.round(distance / 60_000));
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  return `${days} 天前`;
}

function trimMiddle(value: string, max = 52) {
  if (value.length <= max) return value;
  const half = Math.floor((max - 1) / 2);
  return `${value.slice(0, half)}…${value.slice(-half)}`;
}

function countOutlineNodes(nodes: RuntimeOutlineNode[] = []): number {
  return nodes.reduce(
    (count, node) => count + 1 + countOutlineNodes(node.children || []),
    0
  );
}

type ViewportPreset = "desktop" | "tablet" | "mobile";

const VIEWPORTS: Record<
  ViewportPreset,
  { label: string; width: number | null; icon: IconName }
> = {
  desktop: { label: "自适应", width: null, icon: "monitor" },
  tablet: { label: "平板 768", width: 768, icon: "tablet" },
  mobile: { label: "手机 390", width: 390, icon: "phone" }
};

const EDIT_INTENTS: {
  id: EditIntent;
  label: string;
  hint: string;
}[] = [
  { id: "change", label: "精确修改", hint: "按描述直接改变选中区域" },
  { id: "fix", label: "修复问题", hint: "先定位根因，再完成最小修复" },
  { id: "responsive", label: "响应式", hint: "针对当前尺寸并检查相邻断点" },
  { id: "polish", label: "视觉润色", hint: "保持风格，优化排版与交互反馈" },
  { id: "refactor", label: "组件重构", hint: "保持外观行为，改善复用与维护" }
];

function mergeSelections(
  current: ElementSelection[],
  incoming: ElementSelection[]
) {
  const merged = [...current];
  for (const selection of incoming) {
    if (!selection?.id) continue;
    const existing = merged.findIndex((item) => item.id === selection.id);
    if (existing >= 0) merged[existing] = selection;
    else merged.push(selection);
  }
  return merged.slice(-20);
}

function ProjectNode({
  node,
  level = 0
}: {
  node: ProjectTreeNode;
  level?: number;
}) {
  const [open, setOpen] = useState(level < 1);
  const expandable = Boolean(node.children?.length);
  return (
    <div className="tree-branch">
      <button
        className={`tree-row tree-row--source tree-row--${node.type}`}
        onClick={() => expandable && setOpen((current) => !current)}
        style={{ paddingLeft: 10 + level * 15 }}
        title={node.path}
        type="button"
      >
        <span className={`tree-chevron ${open ? "is-open" : ""}`}>
          {expandable ? <Icon name="chevron" size={13} /> : null}
        </span>
        <span className="tree-glyph">
          {node.type === "directory" ? (
            <Icon name="folder" size={14} />
          ) : node.type === "component" ? (
            <span className="component-dot" />
          ) : (
            <Icon name="code" size={14} />
          )}
        </span>
        <span className="tree-label">{node.name}</span>
      </button>
      {open && expandable ? (
        <div>
          {node.children!.map((child) => (
            <ProjectNode key={child.id} level={level + 1} node={child} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function RuntimeNode({
  node,
  level = 0,
  onSelect
}: {
  node: RuntimeOutlineNode;
  level?: number;
  onSelect: (node: RuntimeOutlineNode) => void;
}) {
  const [open, setOpen] = useState(level < 2);
  const expandable = Boolean(node.children?.length);

  return (
    <div className="tree-branch">
      <div
        className="tree-row tree-row--runtime"
        style={{ paddingLeft: 10 + level * 15 }}
      >
        <button
          aria-label={open ? "收起" : "展开"}
          className={`tree-chevron tree-chevron--button ${open ? "is-open" : ""}`}
          disabled={!expandable}
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          {expandable ? <Icon name="chevron" size={13} /> : null}
        </button>
        <button
          className="runtime-node-button"
          onClick={() => onSelect(node)}
          title={`${node.selector}\n点击选中，Codex 将收到这个元素的上下文`}
          type="button"
        >
          <span className={`tag-pill tag-pill--${node.tag}`}>{node.tag}</span>
          <span className="tree-label">{node.label}</span>
        </button>
      </div>
      {open && expandable ? (
        <div>
          {node.children.map((child) => (
            <RuntimeNode
              key={child.id}
              level={level + 1}
              node={child}
              onSelect={onSelect}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EmptyState({
  onCreate,
  onOpen,
  onProxy,
  opening,
  proxyLabel
}: {
  onCreate: () => void;
  onOpen: () => void;
  onProxy: () => void;
  opening: boolean;
  proxyLabel: string;
}) {
  return (
    <main className="welcome">
      <div className="welcome-glow welcome-glow--one" />
      <div className="welcome-glow welcome-glow--two" />
      <div className="welcome-content">
        <div className="brand brand--welcome">
          <span className="brand-mark">
            <span />
            <span />
          </span>
          <span>vibe web</span>
          <span className="alpha-badge">ALPHA</span>
        </div>
        <p className="eyebrow">A visual workspace for Codex</p>
        <h1>
          别再费力描述
          <br />
          <span>“页面里的那个东西”</span>
        </h1>
        <p className="welcome-copy">
          直接在网页上点选元素，写下你的想法。Vibe Web 会把准确的页面上下文交给
          本地 Codex，并为每次修改自动留下可恢复的快照。
        </p>
        <div className="welcome-actions">
          <button
            className="primary-action"
            disabled={opening}
            onClick={onOpen}
            type="button"
          >
            <Icon name="folder" />
            {opening ? "正在打开…" : "打开现有网站"}
          </button>
          <button className="secondary-action" onClick={onCreate} type="button">
            <Icon name="sparkles" />
            用一句话创建网站
          </button>
        </div>
        <div className="feature-strip">
          <span>
            <Icon name="cursor" size={15} /> 点哪改哪
          </span>
          <span>
            <Icon name="clock" size={15} /> 自动快照
          </span>
          <button onClick={onProxy} title="设置 Codex 网络代理" type="button">
            <Icon name="code" size={15} /> 本地 Codex
            {proxyLabel ? ` · ${proxyLabel}` : ""}
          </button>
        </div>
      </div>
    </main>
  );
}

function CreateDialog({
  busy,
  onClose,
  onSubmit
}: {
  busy: boolean;
  onClose: () => void;
  onSubmit: (prompt: string) => void;
}) {
  const [prompt, setPrompt] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (prompt.trim() && !busy) onSubmit(prompt.trim());
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal" onSubmit={submit}>
        <div className="modal-header">
          <span className="modal-icon">
            <Icon name="sparkles" />
          </span>
          <div>
            <h2>从一个想法开始</h2>
            <p>Codex 会在你选择的文件夹中创建 React + Vite 网站。</p>
          </div>
          <button
            aria-label="关闭"
            className="icon-button"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </div>
        <textarea
          autoFocus
          disabled={busy}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="例如：做一个带有深海氛围的独立设计工作室官网，首页要有大胆的排版、作品案例和联系入口……"
          rows={7}
          value={prompt}
        />
        <div className="modal-footer">
          <span>下一步选择保存位置</span>
          <button
            className="primary-action primary-action--small"
            disabled={!prompt.trim() || busy}
            type="submit"
          >
            {busy ? <span className="spinner" /> : <Icon name="sparkles" />}
            {busy ? "Codex 正在创建…" : "选择位置并创建"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ProxyDialog({
  busy,
  onClose,
  onSave,
  settings
}: {
  busy: boolean;
  onClose: () => void;
  onSave: (mode: ProxySettings["mode"], url: string) => void;
  settings: ProxySettings;
}) {
  const [mode, setMode] = useState<ProxySettings["mode"]>(settings.mode);
  const [url, setUrl] = useState(settings.url || settings.systemUrl);
  const choices: {
    mode: ProxySettings["mode"];
    title: string;
    detail: string;
  }[] = [
    {
      mode: "auto",
      title: "跟随 Windows（推荐）",
      detail: settings.systemUrl
        ? `已检测到 ${settings.systemUrl}`
        : "未检测到系统代理，将使用直连"
    },
    {
      mode: "direct",
      title: "始终直连",
      detail: "清除继承的代理环境变量，Codex 直接访问网络"
    },
    {
      mode: "custom",
      title: "自定义代理",
      detail: "适合代理端口固定或系统代理无法被识别的情况"
    }
  ];

  return (
    <div className="modal-backdrop" role="presentation">
      <form
        className="modal modal--proxy"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSave(mode, url);
        }}
      >
        <div className="modal-header">
          <span className="modal-icon">
            <Icon name="layers" />
          </span>
          <div>
            <h2>Codex 网络代理</h2>
            <p>仅影响 Vibe Web 启动的 Codex，不会修改 Windows 系统设置。</p>
          </div>
          <button
            aria-label="关闭"
            className="icon-button"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="proxy-options">
          {choices.map((choice) => (
            <label
              className={`proxy-option ${mode === choice.mode ? "is-active" : ""}`}
              key={choice.mode}
            >
              <input
                checked={mode === choice.mode}
                disabled={busy}
                name="proxy-mode"
                onChange={() => setMode(choice.mode)}
                type="radio"
                value={choice.mode}
              />
              <span className="proxy-radio">
                {mode === choice.mode ? <span /> : null}
              </span>
              <span>
                <strong>{choice.title}</strong>
                <small>{choice.detail}</small>
              </span>
            </label>
          ))}
        </div>
        {mode === "custom" ? (
          <label className="proxy-input">
            <span>代理地址</span>
            <input
              autoFocus
              disabled={busy}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="http://127.0.0.1:7897"
              value={url}
            />
          </label>
        ) : null}
        <div className="proxy-current">
          <span className={settings.effectiveUrl ? "status-light" : "direct-dot"} />
          当前生效：
          <strong>{settings.effectiveUrl || "直连"}</strong>
        </div>
        <div className="modal-footer">
          <span>保存后，下一次 Codex 请求立即使用新配置</span>
          <button
            className="primary-action primary-action--small"
            disabled={busy || (mode === "custom" && !url.trim())}
            type="submit"
          >
            {busy ? <span className="spinner" /> : <Icon name="check" />}
            {busy ? "正在保存…" : "保存代理设置"}
          </button>
        </div>
      </form>
    </div>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ExportDialog({
  busy,
  exported,
  framework,
  logs,
  onClose,
  onReveal,
  onStart
}: {
  busy: boolean;
  exported: WebsiteExport | null;
  framework: ProjectInfo["framework"];
  logs: string[];
  onClose: () => void;
  onReveal: (filePath: string) => void;
  onStart: (kind: ExportKind) => void;
}) {
  const publishSupported = !["next", "sveltekit"].includes(framework.id);
  const [kind, setKind] = useState<ExportKind>(
    publishSupported ? "publish" : "source"
  );

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal modal--export">
        <div className="modal-header">
          <span className="modal-icon">
            <Icon name={exported ? "check" : "download"} />
          </span>
          <div>
            <h2>{exported ? "网站已经导出" : "导出网站"}</h2>
            <p>
              {exported
                ? "ZIP 可以保存、传给别人或上传到网站托管平台。"
                : "选择你这次需要交付的内容。"}
            </p>
          </div>
          <button
            aria-label="关闭"
            className="icon-button"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </div>

        {exported ? (
          <div className="export-success">
            <span className="export-success-mark">
              <Icon name="check" size={28} />
            </span>
            <strong>
              {exported.kind === "publish" ? "最终网站 ZIP" : "网站源码 ZIP"}
            </strong>
            <p title={exported.filePath}>{exported.filePath}</p>
            <div>
              <span>{formatBytes(exported.bytes)}</span>
              <span>·</span>
              <span>{new Date(exported.createdAt).toLocaleString("zh-CN")}</span>
            </div>
            <button
              className="primary-action primary-action--small"
              onClick={() => onReveal(exported.filePath)}
              type="button"
            >
              <Icon name="folder" />
              在文件夹中显示
            </button>
          </div>
        ) : (
          <>
            <div className="export-options">
              <button
                className={`export-option ${kind === "publish" ? "is-active" : ""}`}
                disabled={!publishSupported || busy}
                onClick={() => setKind("publish")}
                type="button"
              >
                <span className="export-option-icon">
                  <Icon name="sparkles" />
                </span>
                <span>
                  <strong>
                    发布版网站
                    <em>推荐</em>
                  </strong>
                  <small>
                    {publishSupported
                      ? framework.id === "static"
                        ? "整理 HTML、CSS、图片等最终文件，生成可分享 ZIP"
                        : "自动执行生产构建，再把 dist 发布目录压缩为 ZIP"
                      : "Next.js 静态发布将在后续版本支持"}
                  </small>
                </span>
                <span className="export-check">
                  {kind === "publish" ? <Icon name="check" size={13} /> : null}
                </span>
              </button>
              <button
                className={`export-option ${kind === "source" ? "is-active" : ""}`}
                disabled={busy}
                onClick={() => setKind("source")}
                type="button"
              >
                <span className="export-option-icon export-option-icon--source">
                  <Icon name="code" />
                </span>
                <span>
                  <strong>源码备份</strong>
                  <small>
                    保存可继续开发的工程；排除 .env、密钥、依赖、Git 和缓存
                  </small>
                </span>
                <span className="export-check">
                  {kind === "source" ? <Icon name="check" size={13} /> : null}
                </span>
              </button>
            </div>
            {busy ? (
              <div className="export-progress">
                <div className="export-progress-title">
                  <span className="spinner spinner--dark" />
                  <strong>正在生成导出文件</strong>
                </div>
                <div className="export-log">
                  {logs.slice(-6).map((line, index) => (
                    <span key={`${index}-${line}`}>{line}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="export-note">
                <Icon name="check" size={14} />
                导出不会修改你的源代码；发布版构建产物会留在项目原有输出目录。
              </div>
            )}
            <div className="modal-footer">
              <span>下一步选择 ZIP 的保存位置</span>
              <button
                className="primary-action primary-action--small"
                disabled={busy}
                onClick={() => onStart(kind)}
                type="button"
              >
                {busy ? <span className="spinner" /> : <Icon name="download" />}
                {busy ? "正在导出…" : "选择位置并导出"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SnapshotDrawer({
  busyId,
  onClose,
  onRestore,
  snapshots
}: {
  busyId: string;
  onClose: () => void;
  onRestore: (snapshot: Snapshot) => void;
  snapshots: Snapshot[];
}) {
  return (
    <div className="drawer-backdrop" onMouseDown={onClose} role="presentation">
      <aside
        aria-label="版本快照"
        className="snapshot-drawer"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">Version history</p>
            <h2>版本快照</h2>
          </div>
          <button className="icon-button" onClick={onClose} type="button">
            <Icon name="x" />
          </button>
        </div>
        <p className="drawer-intro">
          每次 Codex 修改前后都会自动保存。默认保留最近 20 个版本。
        </p>
        <div className="snapshot-list">
          {snapshots.length ? (
            snapshots.map((snapshot, index) => (
              <article className="snapshot-card" key={snapshot.id}>
                <span
                  className={`snapshot-dot snapshot-dot--${snapshot.kind}`}
                />
                <div className="snapshot-card-body">
                  <div className="snapshot-card-top">
                    <strong>{snapshot.label}</strong>
                    {index === 0 ? <span className="current-badge">最新</span> : null}
                  </div>
                  <p>
                    {timeAgo(snapshot.createdAt)} · {snapshot.commitSha.slice(0, 7)}
                    {snapshot.selectionCount
                      ? ` · ${snapshot.selectionCount} 个元素`
                      : ""}
                  </p>
                  {snapshot.prompt ? (
                    <blockquote>{snapshot.prompt}</blockquote>
                  ) : null}
                  <button
                    className="restore-button"
                    disabled={Boolean(busyId)}
                    onClick={() => onRestore(snapshot)}
                    type="button"
                  >
                    {busyId === snapshot.id ? (
                      <span className="spinner spinner--dark" />
                    ) : (
                      <Icon name="clock" size={14} />
                    )}
                    恢复到这里
                  </button>
                </div>
              </article>
            ))
          ) : (
            <div className="drawer-empty">
              <Icon name="clock" size={30} />
              <p>完成第一次修改后，快照会出现在这里。</p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function ReviewDrawer({
  onClose,
  onRevert,
  onSnapshots,
  result
}: {
  onClose: () => void;
  onRevert: () => void;
  onSnapshots: () => void;
  result: CodexRunResult;
}) {
  const statusLabels = {
    added: "新增",
    modified: "修改",
    deleted: "删除",
    renamed: "重命名",
    unknown: "变更"
  };

  return (
    <div className="drawer-backdrop" onMouseDown={onClose} role="presentation">
      <aside
        aria-label="修改审阅"
        className="snapshot-drawer review-drawer"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">Change review</p>
            <h2>本次修改</h2>
          </div>
          <button className="icon-button" onClick={onClose} type="button">
            <Icon name="x" />
          </button>
        </div>
        <div className="review-summary">
          <span className="review-summary-mark">
            <Icon name="check" size={22} />
          </span>
          <div>
            <strong>
              {result.changes.files.length
                ? `${result.changes.files.length} 个文件发生变化`
                : "Codex 已完成，未检测到文件变化"}
            </strong>
            <p>
              <span className="diff-add">+{result.changes.additions}</span>
              <span className="diff-delete">−{result.changes.deletions}</span>
              修改前后都已自动保存
            </p>
          </div>
        </div>
        {result.finalResponse ? (
          <section className="review-message">
            <span>Codex 总结</span>
            <p>{result.finalResponse}</p>
          </section>
        ) : null}
        <div className="review-files">
          {result.changes.files.map((file) => (
            <article key={`${file.status}-${file.path}`}>
              <span className={`file-status file-status--${file.status}`}>
                {statusLabels[file.status]}
              </span>
              <strong title={file.path}>{file.path}</strong>
              <small>
                <em>+{file.additions}</em>
                <b>−{file.deletions}</b>
              </small>
            </article>
          ))}
        </div>
        {result.changes.patch ? (
          <details className="review-patch">
            <summary>查看代码 Diff</summary>
            <pre>{result.changes.patch}</pre>
            {result.changes.truncated ? (
              <small>Diff 较长，这里只显示前 16,000 个字符。</small>
            ) : null}
          </details>
        ) : null}
        <div className="review-actions">
          <button className="review-secondary" onClick={onSnapshots} type="button">
            <Icon name="clock" size={15} />
            全部快照
          </button>
          <button className="review-revert" onClick={onRevert} type="button">
            <Icon name="undo" size={15} />
            恢复修改前
          </button>
          <button className="primary-action primary-action--small" onClick={onClose} type="button">
            <Icon name="check" size={15} />
            接受并继续
          </button>
        </div>
      </aside>
    </div>
  );
}

export default function App() {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [address, setAddress] = useState("");
  const [preloadUrl, setPreloadUrl] = useState("");
  const [outline, setOutline] = useState<RuntimeOutline | null>(null);
  const [selections, setSelections] = useState<ElementSelection[]>([]);
  const [prompt, setPrompt] = useState("");
  const [intent, setIntent] = useState<EditIntent>("change");
  const [viewport, setViewport] = useState<ViewportPreset>("desktop");
  const [selectMode, setSelectMode] = useState(true);
  const [leftTab, setLeftTab] = useState<"page" | "source">("page");
  const [activity, setActivity] = useState<Activity[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [opening, setOpening] = useState(false);
  const [running, setRunning] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [needsInstall, setNeedsInstall] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showProxy, setShowProxy] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [lastRun, setLastRun] = useState<CodexRunResult | null>(null);
  const [proxySettings, setProxySettings] = useState<ProxySettings | null>(null);
  const [savingProxy, setSavingProxy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportLogs, setExportLogs] = useState<string[]>([]);
  const [exportedWebsite, setExportedWebsite] =
    useState<WebsiteExport | null>(null);
  const [restoringId, setRestoringId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const startupAttempted = useRef(false);

  const applyPreviewViewport = useCallback(
    async (webview: ElectronWebviewElement, preset: ViewportPreset) => {
      try {
        const webContentsId = webview.getWebContentsId?.();
        if (!webContentsId) return;
        const result = await window.vibe.setPreviewViewport(webContentsId, preset);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        window.setTimeout(() => webview.send("vibeweb:request-outline"), 80);
      } catch {
        // The guest may not be attached yet. Its dom-ready handler retries this.
      }
    },
    []
  );

  const addActivity = useCallback((next: Activity) => {
    setActivity((current) => [...current, next].slice(-80));
  }, []);

  useEffect(() => {
    window.vibe.getRuntimeInfo().then((result) => {
      if (result.ok) setPreloadUrl(result.webviewPreloadUrl);
      else setError(result.error);
    });
    window.vibe.getProxySettings().then((result) => {
      if (result.ok) setProxySettings(result.settings);
      else setError(result.error);
    });
    if (!startupAttempted.current) {
      startupAttempted.current = true;
      window.vibe.getStartupProject().then(async (result) => {
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (!result.project) return;
        setOpening(true);
        setProject(result.project);
        setSelections([]);
        setOutline(null);
        try {
          await Promise.all([
            startPreview(result.project),
            loadSnapshots(result.project.root)
          ]);
        } finally {
          setOpening(false);
        }
      });
    }
    const offCodex = window.vibe.onCodexActivity(addActivity);
    const offPreview = window.vibe.onPreviewLog(({ text }) => {
      const clean = text.trim();
      if (clean) addActivity({ type: "log", text: clean });
    });
    const offInstall = window.vibe.onInstallProgress(({ text }) => {
      const clean = text.trim();
      if (clean) addActivity({ type: "status", text: clean });
    });
    const offExport = window.vibe.onExportProgress(({ text }) => {
      const clean = text.replace(/\x1b\[[0-9;]*m/g, "").trim();
      if (clean) {
        setExportLogs((current) => [...current, clean].slice(-30));
      }
    });
    return () => {
      offCodex();
      offPreview();
      offInstall();
      offExport();
    };
  }, [addActivity]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3_200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview || !previewUrl) return;

    const onReady = async () => {
      await applyPreviewViewport(webview, viewport);
      webview.send("vibeweb:set-select-mode", selectMode);
      webview.send(
        "vibeweb:set-selections",
        selections.map((selection) => selection.selector)
      );
      webview.send("vibeweb:request-outline");
      setAddress(webview.getURL() || previewUrl);
    };
    const onIpc = (
      event: Event & { channel?: string; args?: unknown[] }
    ) => {
      if (event.channel === "vibeweb:outline") {
        setOutline(event.args?.[0] as RuntimeOutline);
      }
      if (event.channel === "vibeweb:selection") {
        const selection = event.args?.[0] as ElementSelection;
        if (!selection?.id) return;
        setSelections((current) => mergeSelections(current, [selection]));
      }
      if (event.channel === "vibeweb:selections") {
        const incoming = event.args?.[0] as ElementSelection[];
        if (!Array.isArray(incoming)) return;
        setSelections((current) => mergeSelections(current, incoming));
      }
    };
    const onNavigate = () => {
      setAddress(webview.getURL() || previewUrl);
      window.setTimeout(() => webview.send("vibeweb:request-outline"), 250);
    };

    webview.addEventListener("dom-ready", onReady);
    webview.addEventListener("ipc-message", onIpc as EventListener);
    webview.addEventListener("did-navigate", onNavigate);
    webview.addEventListener("did-navigate-in-page", onNavigate);
    return () => {
      webview.removeEventListener("dom-ready", onReady);
      webview.removeEventListener("ipc-message", onIpc as EventListener);
      webview.removeEventListener("did-navigate", onNavigate);
      webview.removeEventListener("did-navigate-in-page", onNavigate);
    };
  }, [applyPreviewViewport, previewUrl, selections, selectMode, viewport]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview || !previewUrl) return;
    void applyPreviewViewport(webview, viewport);
  }, [applyPreviewViewport, previewUrl, viewport]);

  useEffect(() => {
    webviewRef.current?.send("vibeweb:set-select-mode", selectMode);
  }, [selectMode]);

  useEffect(() => {
    webviewRef.current?.send(
      "vibeweb:set-selections",
      selections.map((selection) => selection.selector)
    );
  }, [selections]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.key.toLowerCase() === "v" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !target?.matches("input, textarea, [contenteditable='true']")
      ) {
        setSelectMode((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function loadSnapshots(root: string) {
    const result = await window.vibe.listSnapshots(root);
    if (result.ok) setSnapshots(result.snapshots);
  }

  async function startPreview(nextProject: ProjectInfo) {
    setError("");
    const result = await window.vibe.startPreview(nextProject.root);
    if (!result.ok) {
      if (result.code === "DEPENDENCIES_MISSING") {
        setNeedsInstall(true);
        setActivity((current) => [
          ...current,
          { type: "status", text: "项目依赖尚未安装，安装后即可预览。" }
        ]);
        return;
      }
      setError(result.error);
      if (result.details) {
        addActivity({ type: "log", text: result.details });
      }
      return;
    }
    setProject(result.project);
    setPreviewUrl(result.preview.url);
    setAddress(result.preview.url);
    setNeedsInstall(false);
    setNotice("网站预览已就绪");
  }

  async function openProject() {
    setOpening(true);
    setError("");
    setActivity([]);
    try {
      const result = await window.vibe.selectProject();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.canceled || !result.project) return;
      setProject(result.project);
      setSelections([]);
      setLastRun(null);
      setShowReview(false);
      setViewport("desktop");
      setOutline(null);
      await Promise.all([
        startPreview(result.project),
        loadSnapshots(result.project.root)
      ]);
    } finally {
      setOpening(false);
    }
  }

  async function createProject(createPrompt: string) {
    setRunning(true);
    setActivity([
      { type: "status", text: "等待你选择新网站的保存位置…" }
    ]);
    setError("");
    try {
      const result = await window.vibe.createProject(createPrompt);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.canceled || !result.project) return;
      setShowCreate(false);
      setProject(result.project);
      setSelections([]);
      setLastRun(result.result || null);
      setViewport("desktop");
      await loadSnapshots(result.project.root);
      await startPreview(result.project);
    } finally {
      setRunning(false);
    }
  }

  async function installDependencies() {
    if (!project) return;
    setInstalling(true);
    setError("");
    addActivity({ type: "status", text: "正在安装项目依赖…" });
    try {
      const result = await window.vibe.installDependencies(project.root);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setProject(result.project);
      await startPreview(result.project);
    } finally {
      setInstalling(false);
    }
  }

  async function saveProxy(mode: ProxySettings["mode"], url: string) {
    setSavingProxy(true);
    setError("");
    try {
      const result = await window.vibe.setProxySettings({ mode, url });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setProxySettings(result.settings);
      setShowProxy(false);
      setNotice(
        result.settings.effectiveUrl
          ? `Codex 已使用代理 ${result.settings.effectiveUrl}`
          : "Codex 已切换为直连"
      );
    } finally {
      setSavingProxy(false);
    }
  }

  function openExport() {
    setExportLogs([]);
    setExportedWebsite(null);
    setShowExport(true);
  }

  async function exportWebsite(kind: ExportKind) {
    if (!project || exporting) return;
    setExporting(true);
    setError("");
    setExportLogs([
      kind === "publish" ? "准备生成最终网站…" : "准备整理网站源码…"
    ]);
    try {
      const result = await window.vibe.exportWebsite(project.root, kind);
      if (!result.ok) {
        setError(result.error);
        if (result.details) {
          setExportLogs((current) => [...current, result.details!]);
        }
        return;
      }
      if (result.canceled || !result.exported) return;
      setExportedWebsite(result.exported);
      setNotice(
        result.exported.kind === "publish"
          ? "最终网站 ZIP 已生成"
          : "网站源码 ZIP 已生成"
      );
    } finally {
      setExporting(false);
    }
  }

  function selectOutlineNode(node: RuntimeOutlineNode) {
    const webview = webviewRef.current;
    if (!webview) return;
    webview.send("vibeweb:select-selector", node.selector);
  }

  function removeSelection(id: string) {
    setSelections((current) => current.filter((item) => item.id !== id));
  }

  function revealSelection(selection: ElementSelection) {
    webviewRef.current?.send("vibeweb:reveal-selector", selection.selector);
  }

  function selectRelated(
    selection: ElementSelection,
    relation: "parent" | "section" | "similar"
  ) {
    webviewRef.current?.send("vibeweb:select-related", {
      selector: selection.selector,
      relation
    });
  }

  async function submitEdit(event: FormEvent) {
    event.preventDefault();
    if (!project || !prompt.trim() || running) return;
    setRunning(true);
    setError("");
    setActivity([{ type: "status", text: "正在准备本次修改…" }]);
    try {
      const result = await window.vibe.runCodex({
        root: project.root,
        prompt: prompt.trim(),
        selections,
        intent
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setProject(result.project);
      setSnapshots(result.snapshots);
      setLastRun(result.result);
      setShowReview(true);
      setPrompt("");
      setNotice("Codex 已完成修改，并保存了快照");
      window.setTimeout(() => {
        webviewRef.current?.reload();
      }, 450);
    } finally {
      setRunning(false);
    }
  }

  async function restoreSnapshot(snapshot: Snapshot) {
    if (!project || restoringId) return;
    const confirmed = window.confirm(
      `确定恢复到“${snapshot.label}”吗？\n\n恢复前，Vibe Web 会先保留当前版本。`
    );
    if (!confirmed) return;
    setRestoringId(snapshot.id);
    setError("");
    try {
      const result = await window.vibe.restoreSnapshot(
        project.root,
        snapshot.id
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setProject(result.project);
      setSnapshots(result.snapshots);
      setShowSnapshots(false);
      setNotice(`已恢复到：${snapshot.label}`);
      window.setTimeout(() => webviewRef.current?.reload(), 250);
    } finally {
      setRestoringId("");
    }
  }

  const visibleActivity = useMemo(
    () => activity.filter((item) => item.text.trim()).slice(-7),
    [activity]
  );

  if (!project) {
    return (
      <div className="app">
        <EmptyState
          onCreate={() => setShowCreate(true)}
          onOpen={openProject}
          onProxy={() => proxySettings && setShowProxy(true)}
          opening={opening}
          proxyLabel={
            proxySettings?.effectiveUrl
              ? `代理 ${new URL(proxySettings.effectiveUrl).port}`
              : "直连"
          }
        />
        {showCreate ? (
          <CreateDialog
            busy={running}
            onClose={() => setShowCreate(false)}
            onSubmit={createProject}
          />
        ) : null}
        {showProxy && proxySettings ? (
          <ProxyDialog
            busy={savingProxy}
            onClose={() => setShowProxy(false)}
            onSave={saveProxy}
            settings={proxySettings}
          />
        ) : null}
        {error ? (
          <div className="toast toast--error">
            <span>{error}</span>
            <button onClick={() => setError("")} type="button">
              <Icon name="x" size={15} />
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="app app--workspace">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <span />
            <span />
          </span>
          <span>vibe web</span>
        </div>
        <span className="topbar-divider" />
        <button
          className="project-switcher"
          disabled={opening || running}
          onClick={openProject}
          title="切换项目"
          type="button"
        >
          <span className="project-avatar">{project.name.slice(0, 1).toUpperCase()}</span>
          <span>
            <strong>{project.name}</strong>
            <small>{project.framework.label}</small>
          </span>
          <Icon name="chevron" size={14} />
        </button>
        <div className="topbar-spacer" />
        <button
          className="codex-state codex-state--button"
          onClick={() => proxySettings && setShowProxy(true)}
          title="点击设置 Codex 网络代理"
          type="button"
        >
          <span className={`status-light ${running ? "is-busy" : ""}`} />
          {running
            ? "Codex 工作中"
            : proxySettings?.effectiveUrl
              ? `代理 ${new URL(proxySettings.effectiveUrl).port}`
              : "Codex 直连"}
        </button>
        <button
          className="topbar-button topbar-button--export"
          onClick={openExport}
          type="button"
        >
          <Icon name="download" size={16} />
          导出网站
        </button>
        {lastRun ? (
          <button
            className="topbar-button topbar-button--review"
            onClick={() => setShowReview(true)}
            type="button"
          >
            <Icon name="check" size={16} />
            最近修改
            <span className="count-badge">{lastRun.changes.files.length}</span>
          </button>
        ) : null}
        <button
          className="topbar-button"
          onClick={() => {
            loadSnapshots(project.root);
            setShowSnapshots(true);
          }}
          type="button"
        >
          <Icon name="clock" size={16} />
          快照
          {snapshots.length ? (
            <span className="count-badge">{snapshots.length}</span>
          ) : null}
        </button>
        <button
          aria-label="在文件夹中显示"
          className="icon-button"
          onClick={() => window.vibe.showInFolder(project.root)}
          title="在文件夹中显示"
          type="button"
        >
          <Icon name="folder" size={17} />
        </button>
      </header>

      <div className="workspace">
        <aside className="left-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Website map</p>
              <h2>网站骨架</h2>
            </div>
            <button
              aria-label="重新扫描"
              className="icon-button"
              onClick={async () => {
                const result = await window.vibe.rescanProject(project.root);
                if (result.ok) {
                  setProject(result.project);
                  webviewRef.current?.send("vibeweb:request-outline");
                  setNotice("网站骨架已刷新");
                }
              }}
              title="重新扫描"
              type="button"
            >
              <Icon name="refresh" size={15} />
            </button>
          </div>
          <div className="segmented">
            <button
              className={leftTab === "page" ? "is-active" : ""}
              onClick={() => setLeftTab("page")}
              type="button"
            >
              <Icon name="layers" size={14} />
              页面结构
            </button>
            <button
              className={leftTab === "source" ? "is-active" : ""}
              onClick={() => setLeftTab("source")}
              type="button"
            >
              <Icon name="code" size={14} />
              源码
            </button>
          </div>
          <div className="tree-scroll">
            {leftTab === "page" ? (
              outline?.nodes?.length ? (
                <>
                  <div className="page-root">
                    <span className="page-root-icon">
                      <Icon name="layers" size={15} />
                    </span>
                    <span>
                      <strong>{outline.title || "当前页面"}</strong>
                      <small>{pathLabel(outline.url)}</small>
                    </span>
                  </div>
                  <div className="tree">
                    {outline.nodes.map((node) => (
                      <RuntimeNode
                        key={node.id}
                        node={node}
                        onSelect={selectOutlineNode}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="tree-empty">
                  <span className="mini-loader" />
                  <p>预览载入后，这里会出现可点击的网站结构。</p>
                </div>
              )
            ) : project.sourceOutline.length ? (
              <div className="tree tree--source">
                {project.sourceOutline.map((node) => (
                  <ProjectNode key={node.id} node={node} />
                ))}
              </div>
            ) : (
              <div className="tree-empty">
                <Icon name="code" size={26} />
                <p>还没有识别到组件结构。</p>
              </div>
            )}
          </div>
          <div className="panel-footnote">
            <span className="status-light" />
            {countOutlineNodes(outline?.nodes)} 个页面节点
          </div>
        </aside>

        <main className="preview-panel">
          <div className="browser-toolbar">
            <div className="browser-controls">
              <button
                aria-label="后退"
                className="browser-button"
                onClick={() => webviewRef.current?.goBack()}
                type="button"
              >
                <Icon name="arrow-left" size={16} />
              </button>
              <button
                aria-label="前进"
                className="browser-button"
                onClick={() => webviewRef.current?.goForward()}
                type="button"
              >
                <Icon name="arrow-right" size={16} />
              </button>
              <button
                aria-label="刷新"
                className="browser-button"
                onClick={() => webviewRef.current?.reload()}
                type="button"
              >
                <Icon name="refresh" size={15} />
              </button>
            </div>
            <div className="address-bar" title={address}>
              <span className="secure-dot" />
              <span>{trimMiddle(address || previewUrl, 70)}</span>
            </div>
            <div className="viewport-switcher" aria-label="预览尺寸">
              {(Object.keys(VIEWPORTS) as ViewportPreset[]).map((preset) => (
                <button
                  aria-label={VIEWPORTS[preset].label}
                  className={viewport === preset ? "is-active" : ""}
                  key={preset}
                  onClick={() => setViewport(preset)}
                  title={VIEWPORTS[preset].label}
                  type="button"
                >
                  <Icon name={VIEWPORTS[preset].icon} size={14} />
                </button>
              ))}
            </div>
            <button
              className={`select-toggle ${selectMode ? "is-active" : ""}`}
              onClick={() => setSelectMode((current) => !current)}
              type="button"
            >
              <Icon name={selectMode ? "cursor" : "check"} size={15} />
              {selectMode ? "正在点选" : "浏览模式"}
              <kbd>V</kbd>
            </button>
          </div>

          <div className={`preview-stage preview-stage--${viewport}`}>
            {previewUrl && preloadUrl ? (
              <div
                className="preview-viewport"
                style={{
                  width: VIEWPORTS[viewport].width
                    ? `${VIEWPORTS[viewport].width}px`
                    : "100%"
                }}
              >
                <webview
                  className="site-webview"
                  partition="vibeweb-preview"
                  preload={preloadUrl}
                  ref={(element) => {
                    webviewRef.current =
                      element as unknown as ElectronWebviewElement | null;
                  }}
                  src={previewUrl}
                />
              </div>
            ) : needsInstall ? (
              <div className="preview-message">
                <span className="preview-message-icon">
                  <Icon name="code" size={26} />
                </span>
                <h2>还差一步即可预览</h2>
                <p>
                  这是一个 {project.framework.label} 项目，需要先安装依赖。
                  Vibe Web 会使用 {project.packageManager} 在项目目录中完成安装。
                </p>
                <button
                  className="primary-action primary-action--small"
                  disabled={installing}
                  onClick={installDependencies}
                  type="button"
                >
                  {installing ? (
                    <span className="spinner" />
                  ) : (
                    <Icon name="plus" />
                  )}
                  {installing ? "正在安装依赖…" : "安装依赖并启动"}
                </button>
              </div>
            ) : (
              <div className="preview-message">
                <span className="spinner spinner--dark spinner--large" />
                <h2>正在启动网站预览</h2>
              </div>
            )}
            {selectMode && previewUrl ? (
              <div className="select-hint">
                <Icon name="cursor" size={14} />
                点击网页中的元素，将它加入右侧修改范围
              </div>
            ) : null}
          </div>
        </main>

        <aside className="right-panel">
          <div className="panel-heading panel-heading--right">
            <div>
              <p className="eyebrow">Direct Codex</p>
              <h2>告诉我怎么改</h2>
            </div>
            <span className="selection-counter">{selections.length}/20</span>
          </div>

          <section className="selection-section">
            <div className="section-title">
              <span>修改范围</span>
              {selections.length ? (
                <button onClick={() => setSelections([])} type="button">
                  清空
                </button>
              ) : null}
            </div>
            <div className="selection-list">
              {selections.length ? (
                selections.map((selection, index) => (
                  <article className="selection-card" key={selection.id}>
                    <button
                      className="selection-card-main"
                      onClick={() => revealSelection(selection)}
                      title="在页面中定位"
                      type="button"
                    >
                      <span className="selection-index">{index + 1}</span>
                      <span>
                        <strong>
                          {selection.name ||
                            selection.text ||
                            selection.ariaLabel ||
                            `<${selection.tag}>`}
                        </strong>
                        <small>
                          {selection.componentStack?.[0]
                            ? `${selection.componentStack[0]} · `
                            : selection.role
                              ? `${selection.role} · `
                              : ""}
                          {selection.page?.viewport?.width
                            ? `${selection.page.viewport.width}px · `
                            : ""}
                          {trimMiddle(selection.selector, 28)}
                        </small>
                      </span>
                    </button>
                    <button
                      aria-label="移除选择"
                      className="selection-remove"
                      onClick={() => removeSelection(selection.id)}
                      type="button"
                    >
                      <Icon name="x" size={13} />
                    </button>
                    <div className="selection-card-actions">
                      <button
                        onClick={() => selectRelated(selection, "parent")}
                        title="把直接父元素加入修改范围"
                        type="button"
                      >
                        父级
                      </button>
                      <button
                        onClick={() => selectRelated(selection, "section")}
                        title="把最近的 Section 或语义容器加入修改范围"
                        type="button"
                      >
                        整区
                      </button>
                      <button
                        onClick={() => selectRelated(selection, "similar")}
                        title="选择当前区域中相同标签与样式类的元素"
                        type="button"
                      >
                        同类
                      </button>
                      <span title={selection.fingerprint}>
                        {selection.fingerprint || "context v2"}
                      </span>
                    </div>
                  </article>
                ))
              ) : (
                <div className="selection-empty">
                  <span className="dashed-cursor">
                    <Icon name="cursor" size={19} />
                  </span>
                  <p>在中间网页或左侧骨架中点击元素</p>
                  <small>也可以不选元素，直接提出全局修改</small>
                </div>
              )}
            </div>
          </section>

          <form className="prompt-form" onSubmit={submitEdit}>
            <div className="intent-picker" aria-label="任务类型">
              {EDIT_INTENTS.map((option) => (
                <button
                  className={intent === option.id ? "is-active" : ""}
                  disabled={running}
                  key={option.id}
                  onClick={() => setIntent(option.id)}
                  title={option.hint}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="prompt-box">
              <textarea
                disabled={running}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey) &&
                    prompt.trim()
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={
                  selections.length
                    ? `${EDIT_INTENTS.find((item) => item.id === intent)?.hint}，然后描述期望结果…`
                    : "描述一次全局任务；也可以先在页面中点选具体元素…"
                }
                value={prompt}
              />
              <div className="prompt-tools">
                <span>Ctrl ↵ 发送</span>
                <button
                  aria-label="交给 Codex"
                  disabled={!prompt.trim() || running}
                  type="submit"
                >
                  {running ? <span className="spinner" /> : <Icon name="send" />}
                </button>
              </div>
            </div>
          </form>

          <section className="activity-section">
            <div className="section-title">
              <span>Codex 动态</span>
              {running ? <span className="working-label">正在执行</span> : null}
            </div>
            <div className="activity-list">
              {visibleActivity.length ? (
                visibleActivity.map((item, index) => (
                  <div className="activity-item" key={`${item.type}-${index}`}>
                    <span
                      className={`activity-icon activity-icon--${item.type}`}
                    >
                      {item.type === "file" || item.type === "command" ? (
                        <Icon name="code" size={13} />
                      ) : item.type === "message" ? (
                        <Icon name="sparkles" size={13} />
                      ) : item.type === "usage" ? (
                        <Icon name="check" size={13} />
                      ) : (
                        <span className={running ? "pulse-dot" : ""} />
                      )}
                    </span>
                    <span>{item.text}</span>
                  </div>
                ))
              ) : (
                <div className="activity-empty">
                  <span className="status-light" />
                  Codex 已准备好
                </div>
              )}
            </div>
          </section>

          <div className="snapshot-shortcut">
            <span className="snapshot-shortcut-icon">
              <Icon name="clock" size={16} />
            </span>
            <span>
              <strong>修改会自动保存</strong>
              <small>出问题时，随时回到前一个版本</small>
            </span>
            <button onClick={() => setShowSnapshots(true)} type="button">
              查看
            </button>
          </div>
        </aside>
      </div>

      {showSnapshots ? (
        <SnapshotDrawer
          busyId={restoringId}
          onClose={() => setShowSnapshots(false)}
          onRestore={restoreSnapshot}
          snapshots={snapshots}
        />
      ) : null}
      {showReview && lastRun ? (
        <ReviewDrawer
          onClose={() => setShowReview(false)}
          onRevert={() => {
            setShowReview(false);
            restoreSnapshot(lastRun.before);
          }}
          onSnapshots={() => {
            setShowReview(false);
            loadSnapshots(project.root);
            setShowSnapshots(true);
          }}
          result={lastRun}
        />
      ) : null}
      {showExport ? (
        <ExportDialog
          busy={exporting}
          exported={exportedWebsite}
          framework={project.framework}
          logs={exportLogs}
          onClose={() => setShowExport(false)}
          onReveal={(filePath) => window.vibe.showExportInFolder(filePath)}
          onStart={exportWebsite}
        />
      ) : null}
      {showProxy && proxySettings ? (
        <ProxyDialog
          busy={savingProxy}
          onClose={() => setShowProxy(false)}
          onSave={saveProxy}
          settings={proxySettings}
        />
      ) : null}
      {error ? (
        <div className="toast toast--error">
          <span>{error}</span>
          <button onClick={() => setError("")} type="button">
            <Icon name="x" size={15} />
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className="toast toast--success">
          <Icon name="check" size={16} />
          <span>{notice}</span>
        </div>
      ) : null}
    </div>
  );
}
