const MAX_SELECTIONS = 20;

function cleanString(value, max = 240) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function cleanNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : fallback;
}

function cleanStringArray(value, maxItems = 12, maxLength = 160) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maxItems)
    .map((item) => cleanString(item, maxLength))
    .filter(Boolean);
}

function cleanRecord(value, maxEntries = 24, maxLength = 240) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, maxEntries)
      .map(([key, item]) => [cleanString(key, 80), cleanString(item, maxLength)])
      .filter(([key, item]) => key && item)
  );
}

function safeUrl(value) {
  try {
    const parsed = new URL(String(value || ""));
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    return parsed.toString();
  } catch {
    return cleanString(value, 500);
  }
}

function cleanSource(value) {
  if (!value || typeof value !== "object") return null;
  const fileName = cleanString(value.fileName, 500);
  if (!fileName) return null;
  return {
    fileName,
    lineNumber: cleanNumber(value.lineNumber),
    columnNumber: cleanNumber(value.columnNumber)
  };
}

function normalizeElementSelection(value, index = 0) {
  const selection = value && typeof value === "object" ? value : {};
  const page = selection.page && typeof selection.page === "object" ? selection.page : {};
  const viewport = page.viewport && typeof page.viewport === "object"
    ? page.viewport
    : {};
  const scroll = page.scroll && typeof page.scroll === "object" ? page.scroll : {};
  const rect = selection.rect && typeof selection.rect === "object"
    ? selection.rect
    : {};

  return {
    id: cleanString(selection.id, 700) || `selection-${index + 1}`,
    fingerprint: cleanString(selection.fingerprint, 120),
    capturedAt: cleanString(selection.capturedAt, 80),
    url: safeUrl(selection.url),
    page: {
      title: cleanString(page.title, 240),
      path: cleanString(page.path, 500),
      viewport: {
        width: cleanNumber(viewport.width),
        height: cleanNumber(viewport.height),
        devicePixelRatio: cleanNumber(viewport.devicePixelRatio, 1)
      },
      scroll: {
        x: cleanNumber(scroll.x),
        y: cleanNumber(scroll.y)
      }
    },
    tag: cleanString(selection.tag, 40).toLowerCase(),
    role: cleanString(selection.role, 80),
    name: cleanString(selection.name, 320),
    text: cleanString(selection.text, 800),
    ariaLabel: cleanString(selection.ariaLabel, 320),
    selector: cleanString(selection.selector, 1_000),
    locatorCandidates: cleanStringArray(selection.locatorCandidates, 10, 500),
    ancestry: cleanStringArray(selection.ancestry, 10, 240),
    componentStack: cleanStringArray(selection.componentStack, 12, 160),
    source: cleanSource(selection.source),
    nearby: cleanRecord(selection.nearby, 10, 400),
    attributes: cleanRecord(selection.attributes, 24, 400),
    state: cleanRecord(selection.state, 20, 120),
    parent: cleanRecord(selection.parent, 8, 320),
    children: Array.isArray(selection.children)
      ? selection.children.slice(0, 12).map((child) => cleanRecord(child, 6, 240))
      : [],
    rect: {
      x: cleanNumber(rect.x),
      y: cleanNumber(rect.y),
      width: cleanNumber(rect.width),
      height: cleanNumber(rect.height)
    },
    styles: cleanRecord(selection.styles, 32, 300),
    outerHTML: cleanString(selection.outerHTML, 3_000)
  };
}

function createContextPacket(selections, metadata = {}) {
  const normalized = (Array.isArray(selections) ? selections : [])
    .slice(0, MAX_SELECTIONS)
    .map(normalizeElementSelection);
  const pages = [...new Set(normalized.map((item) => item.url).filter(Boolean))];

  return {
    version: 2,
    capturedAt: new Date().toISOString(),
    intent: cleanString(metadata.intent || "change", 40),
    project: {
      name: cleanString(metadata.projectName, 200),
      framework: cleanString(metadata.framework, 120)
    },
    summary: {
      selectionCount: normalized.length,
      pageCount: pages.length,
      pages
    },
    selections: normalized
  };
}

module.exports = {
  MAX_SELECTIONS,
  cleanString,
  createContextPacket,
  normalizeElementSelection,
  safeUrl
};
