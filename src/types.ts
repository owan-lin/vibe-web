export type FrameworkInfo = {
  id: string;
  label: string;
  supported: boolean;
  note?: string;
};

export type ProjectTreeNode = {
  id: string;
  name: string;
  path: string;
  type: "directory" | "file" | "component";
  children?: ProjectTreeNode[];
};

export type ProjectInfo = {
  root: string;
  name: string;
  framework: FrameworkInfo;
  packageManager: string;
  hasPackageJson: boolean;
  hasNodeModules: boolean;
  scripts: Record<string, string>;
  fileTree: ProjectTreeNode[];
  sourceOutline: ProjectTreeNode[];
  warnings: string[];
};

export type RuntimeOutlineNode = {
  id: string;
  label: string;
  tag: string;
  role?: string;
  selector: string;
  children: RuntimeOutlineNode[];
};

export type RuntimeOutline = {
  url: string;
  title: string;
  nodes: RuntimeOutlineNode[];
};

export type ElementSelection = {
  id: string;
  fingerprint: string;
  capturedAt: string;
  url: string;
  page: {
    title: string;
    path: string;
    viewport: {
      width: number;
      height: number;
      devicePixelRatio: number;
    };
    scroll: {
      x: number;
      y: number;
    };
  };
  selector: string;
  locatorCandidates: string[];
  tag: string;
  role: string;
  name: string;
  text: string;
  ariaLabel: string;
  outerHTML: string;
  ancestry: string[];
  componentStack: string[];
  nearby: Record<string, string>;
  attributes: Record<string, string>;
  state: Record<string, string>;
  parent: Record<string, string>;
  children: Record<string, string>[];
  source?: {
    fileName?: string;
    lineNumber?: number;
    columnNumber?: number;
  } | null;
  rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  styles: Record<string, string>;
};

export type EditIntent =
  | "change"
  | "fix"
  | "responsive"
  | "polish"
  | "refactor";

export type ChangeFile = {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed" | "unknown";
  additions: number;
  deletions: number;
};

export type ChangeSummary = {
  files: ChangeFile[];
  additions: number;
  deletions: number;
  patch: string;
  truncated: boolean;
};

export type Snapshot = {
  id: string;
  commitSha: string;
  createdAt: string;
  label: string;
  kind: "before" | "after" | "restore" | "manual";
  prompt: string;
  selectionCount: number;
  pinned: boolean;
};

export type Activity = {
  type: "status" | "message" | "command" | "file" | "tool" | "usage" | "log";
  text: string;
  status?: string;
  usage?: Record<string, number>;
};

export type IpcResult<T extends object = Record<string, never>> =
  | ({ ok: true; canceled?: boolean } & T)
  | {
      ok: false;
      error: string;
      code: string;
      details?: string;
    };

export type PreviewInfo = {
  url: string;
  type: "static" | "dev";
};

export type ProxySettings = {
  mode: "auto" | "direct" | "custom";
  url: string;
  systemUrl: string;
  effectiveUrl: string;
  source: "system" | "custom" | "direct";
  error?: string;
};

export type ExportKind = "publish" | "source";

export type WebsiteExport = {
  filePath: string;
  bytes: number;
  kind: ExportKind;
  projectName: string;
  createdAt: string;
};

export type VibeApi = {
  getStartupProject: () => Promise<
    IpcResult<{
      project?: ProjectInfo;
    }>
  >;
  selectProject: () => Promise<IpcResult<{ project: ProjectInfo }>>;
  createProject: (
    prompt: string
  ) => Promise<IpcResult<{ project: ProjectInfo; result: CodexRunResult }>>;
  rescanProject: (
    root: string
  ) => Promise<IpcResult<{ project: ProjectInfo }>>;
  showInFolder: (root: string) => Promise<IpcResult>;
  startPreview: (
    root: string
  ) => Promise<IpcResult<{ preview: PreviewInfo; project: ProjectInfo }>>;
  setPreviewViewport: (
    webContentsId: number,
    preset: "desktop" | "tablet" | "mobile"
  ) => Promise<
    IpcResult<{
      viewport: { width: number; height: number } | null;
    }>
  >;
  stopPreview: () => Promise<IpcResult>;
  installDependencies: (
    root: string
  ) => Promise<IpcResult<{ project: ProjectInfo }>>;
  runCodex: (payload: {
    root: string;
    prompt: string;
    selections: ElementSelection[];
    intent: EditIntent;
  }) => Promise<
    IpcResult<{
      result: CodexRunResult;
      project: ProjectInfo;
      snapshots: Snapshot[];
    }>
  >;
  listSnapshots: (
    root: string
  ) => Promise<IpcResult<{ snapshots: Snapshot[] }>>;
  restoreSnapshot: (
    root: string,
    snapshotId: string
  ) => Promise<
    IpcResult<{
      snapshot: Snapshot;
      project: ProjectInfo;
      snapshots: Snapshot[];
    }>
  >;
  getRuntimeInfo: () => Promise<
    IpcResult<{
      webviewPreloadUrl: string;
    }>
  >;
  getProxySettings: () => Promise<
    IpcResult<{
      settings: ProxySettings;
    }>
  >;
  setProxySettings: (settings: {
    mode: ProxySettings["mode"];
    url?: string;
  }) => Promise<
    IpcResult<{
      settings: ProxySettings;
    }>
  >;
  exportWebsite: (
    root: string,
    kind: ExportKind
  ) => Promise<
    IpcResult<{
      exported: WebsiteExport;
    }>
  >;
  showExportInFolder: (filePath: string) => Promise<IpcResult>;
  onCodexActivity: (callback: (activity: Activity) => void) => () => void;
  onPreviewLog: (callback: (payload: { text: string }) => void) => () => void;
  onInstallProgress: (
    callback: (payload: { text: string }) => void
  ) => () => void;
  onExportProgress: (
    callback: (payload: {
      stage: "prepare" | "build" | "zip" | "done";
      text: string;
    }) => void
  ) => () => void;
};

export type CodexRunResult = {
  before: Snapshot;
  after: Snapshot;
  finalResponse: string;
  changes: ChangeSummary;
};
