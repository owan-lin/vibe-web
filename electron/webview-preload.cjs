const { ipcRenderer } = require("electron");

let selectMode = false;
let hoverOverlay = null;
let selectionLayer = null;
let outlineTimer = null;
let selectionFrame = null;
let selectedSelectors = [];

const SEMANTIC_SELECTOR = [
  "header",
  "nav",
  "main",
  "section",
  "article",
  "aside",
  "footer",
  "form",
  "fieldset",
  "dialog",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "button",
  "a[href]",
  "input",
  "textarea",
  "select",
  "summary",
  "img[alt]",
  "[role]",
  "[data-vibe-name]",
  "[data-testid]",
  "[data-test]",
  "[data-cy]"
].join(",");

const STABLE_ATTRIBUTES = [
  "data-vibe-name",
  "data-testid",
  "data-test",
  "data-cy",
  "aria-label",
  "aria-expanded",
  "aria-pressed",
  "aria-selected",
  "alt",
  "title",
  "name",
  "type",
  "href",
  "placeholder"
];

function cleanText(value, max = 160) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function pageUrl() {
  try {
    const parsed = new URL(location.href);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    return parsed.toString();
  } catch {
    return location.href;
  }
}

function escapeCss(value) {
  if (globalThis.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function quotedAttribute(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function stableClasses(element) {
  return [...element.classList]
    .filter((name) => name.length < 64)
    .filter((name) => !/^(active|hover|focus|selected|open|closed|visible|hidden)$/i.test(name))
    .filter((name) => !/^[a-z_-]*[0-9a-f]{7,}$/i.test(name))
    .slice(0, 3);
}

function cssPath(element) {
  if (!(element instanceof Element)) return "";
  if (element.id) return `#${escapeCss(element.id)}`;

  for (const attribute of ["data-vibe-name", "data-testid", "data-test", "data-cy"]) {
    const value = element.getAttribute(attribute);
    if (value) return `[${attribute}="${quotedAttribute(value)}"]`;
  }

  const parts = [];
  let current = element;
  while (current && current.nodeType === Node.ELEMENT_NODE && parts.length < 9) {
    let part = current.tagName.toLowerCase();
    const classes = stableClasses(current).slice(0, 2);
    if (classes.length) {
      part += classes.map((name) => `.${escapeCss(name)}`).join("");
    }
    const parent = current.parentElement;
    if (parent) {
      const siblings = [...parent.children].filter(
        (child) => child.tagName === current.tagName
      );
      if (siblings.length > 1) {
        part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
    }
    parts.unshift(part);
    if (current.matches("main, section, article, header, footer, nav, dialog")) break;
    current = parent;
  }
  return parts.join(" > ");
}

function implicitRole(element) {
  const explicit = element.getAttribute("role");
  if (explicit) return explicit;
  const tag = element.tagName.toLowerCase();
  if (tag === "a" && element.hasAttribute("href")) return "link";
  if (tag === "button") return "button";
  if (tag === "nav") return "navigation";
  if (tag === "main") return "main";
  if (tag === "header") return "banner";
  if (tag === "footer") return "contentinfo";
  if (tag === "form") return "form";
  if (tag === "img") return "img";
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "textarea") return "textbox";
  if (tag === "select") return "combobox";
  if (tag === "input") {
    const type = (element.getAttribute("type") || "text").toLowerCase();
    if (["button", "submit", "reset"].includes(type)) return "button";
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "range") return "slider";
    return "textbox";
  }
  return "";
}

function labelledByText(element) {
  const ids = cleanText(element.getAttribute("aria-labelledby"), 240).split(/\s+/);
  return cleanText(
    ids.map((id) => document.getElementById(id)?.textContent || "").join(" "),
    240
  );
}

function associatedLabel(element) {
  if (!(element instanceof HTMLElement)) return "";
  if (element.labels?.length) {
    return cleanText([...element.labels].map((label) => label.textContent).join(" "), 240);
  }
  const parentLabel = element.closest("label");
  return cleanText(parentLabel?.textContent, 240);
}

function accessibleName(element) {
  return cleanText(
    element.getAttribute("aria-label") ||
      labelledByText(element) ||
      associatedLabel(element) ||
      element.getAttribute("alt") ||
      element.getAttribute("title") ||
      element.getAttribute("placeholder") ||
      element.innerText ||
      element.textContent,
    320
  );
}

function reactContext(element) {
  const componentStack = [];
  let source = null;
  const fiberKey = Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
  let fiber = fiberKey ? element[fiberKey] : null;

  while (fiber && componentStack.length < 12) {
    const type = fiber.elementType || fiber.type;
    const name =
      typeof type === "function"
        ? type.displayName || type.name
        : typeof type === "string"
          ? null
          : type?.displayName || type?.name;
    if (name && !componentStack.includes(name)) componentStack.push(name);
    if (!source && fiber._debugSource) {
      source = {
        fileName: fiber._debugSource.fileName,
        lineNumber: fiber._debugSource.lineNumber,
        columnNumber: fiber._debugSource.columnNumber
      };
    }
    fiber = fiber.return;
  }
  return { componentStack, source };
}

function ancestry(element) {
  const result = [];
  let current = element;
  while (current && result.length < 10) {
    let label = current.tagName.toLowerCase();
    if (current.id) label += `#${current.id}`;
    else {
      const classes = stableClasses(current).slice(0, 2);
      if (classes.length) label += `.${classes.join(".")}`;
    }
    result.unshift(label);
    current = current.parentElement;
  }
  return result;
}

function stableAttributes(element) {
  const result = {};
  for (const name of STABLE_ATTRIBUTES) {
    const value = cleanText(element.getAttribute(name), 400);
    if (value) result[name] = value;
  }
  if (element.id) result.id = cleanText(element.id, 200);
  const classes = stableClasses(element);
  if (classes.length) result.class = classes.join(" ");
  return result;
}

function locatorCandidates(element) {
  const candidates = [];
  for (const attribute of ["data-vibe-name", "data-testid", "data-test", "data-cy"]) {
    const value = element.getAttribute(attribute);
    if (value) candidates.push(`[${attribute}="${quotedAttribute(value)}"]`);
  }
  if (element.id) candidates.push(`#${escapeCss(element.id)}`);
  const role = implicitRole(element);
  const name = accessibleName(element);
  if (role && name) candidates.push(`role=${role}[name="${name.slice(0, 100)}"]`);
  if (element.getAttribute("name")) {
    candidates.push(`${element.tagName.toLowerCase()}[name="${quotedAttribute(element.getAttribute("name"))}"]`);
  }
  candidates.push(cssPath(element));
  return [...new Set(candidates.filter(Boolean))].slice(0, 10);
}

function elementSummary(element) {
  if (!(element instanceof Element)) return {};
  return {
    tag: element.tagName.toLowerCase(),
    role: implicitRole(element),
    name: accessibleName(element),
    selector: cssPath(element)
  };
}

function nearbyContext(element) {
  const landmark = element.closest(
    "section, article, main, nav, header, footer, aside, form, dialog, [aria-label], [data-vibe-name]"
  );
  const heading = landmark?.querySelector("h1, h2, h3, h4, h5, h6") ||
    element.closest("section, article")?.querySelector("h1, h2, h3, h4, h5, h6");
  const previous = element.previousElementSibling;
  const next = element.nextElementSibling;
  return {
    heading: cleanText(heading?.textContent, 240),
    landmark: landmark ? accessibleName(landmark) || elementSummary(landmark).tag : "",
    previousSibling: cleanText(previous?.textContent, 200),
    nextSibling: cleanText(next?.textContent, 200)
  };
}

function elementState(element, computed) {
  return {
    visible: String(Boolean(computed && computed.display !== "none" && computed.visibility !== "hidden")),
    disabled: String(Boolean(element.matches(":disabled") || element.getAttribute("aria-disabled") === "true")),
    checked: String(Boolean(element.matches(":checked") || element.getAttribute("aria-checked") === "true")),
    expanded: cleanText(element.getAttribute("aria-expanded"), 20),
    pressed: cleanText(element.getAttribute("aria-pressed"), 20),
    selected: String(Boolean(element.matches(":checked") || element.getAttribute("aria-selected") === "true")),
    editable: String(Boolean(element.matches("input, textarea, [contenteditable='true']")))
  };
}

function fingerprintFor(element, details) {
  const input = [
    location.pathname,
    details.role,
    details.name,
    details.locators[0],
    details.ancestry.slice(-4).join("/")
  ].join("|");
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `vw-${(hash >>> 0).toString(36)}`;
}

function selectionFor(element) {
  const rect = element.getBoundingClientRect();
  const computed = getComputedStyle(element);
  const react = reactContext(element);
  const role = implicitRole(element);
  const name = accessibleName(element);
  const locators = locatorCandidates(element);
  const ancestors = ancestry(element);
  const fingerprint = fingerprintFor(element, {
    role,
    name,
    locators,
    ancestry: ancestors
  });
  return {
    id: `${pageUrl()}|${fingerprint}`,
    fingerprint,
    capturedAt: new Date().toISOString(),
    url: pageUrl(),
    page: {
      title: document.title,
      path: `${location.pathname}${location.hash}`,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1
      },
      scroll: { x: window.scrollX, y: window.scrollY }
    },
    selector: cssPath(element),
    locatorCandidates: locators,
    tag: element.tagName.toLowerCase(),
    role,
    name,
    text: cleanText(element.innerText || element.textContent, 800),
    ariaLabel: cleanText(element.getAttribute("aria-label"), 320),
    outerHTML: String(element.outerHTML || "").slice(0, 3_000),
    ancestry: ancestors,
    componentStack: react.componentStack,
    source: react.source,
    nearby: nearbyContext(element),
    attributes: stableAttributes(element),
    state: elementState(element, computed),
    parent: elementSummary(element.parentElement),
    children: [...element.children].slice(0, 12).map(elementSummary),
    rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    },
    styles: {
      color: computed.color,
      backgroundColor: computed.backgroundColor,
      fontFamily: computed.fontFamily,
      fontSize: computed.fontSize,
      fontWeight: computed.fontWeight,
      lineHeight: computed.lineHeight,
      letterSpacing: computed.letterSpacing,
      display: computed.display,
      position: computed.position,
      width: computed.width,
      height: computed.height,
      margin: computed.margin,
      padding: computed.padding,
      gap: computed.gap,
      border: computed.border,
      borderRadius: computed.borderRadius,
      opacity: computed.opacity,
      transform: computed.transform,
      transition: computed.transition,
      alignItems: computed.alignItems,
      justifyContent: computed.justifyContent,
      zIndex: computed.zIndex
    }
  };
}

function ensureHoverOverlay() {
  if (hoverOverlay?.isConnected) return hoverOverlay;
  hoverOverlay = document.createElement("div");
  hoverOverlay.setAttribute("data-vibeweb-overlay", "hover");
  Object.assign(hoverOverlay.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483647",
    border: "2px solid #b4f46f",
    background: "rgba(180, 244, 111, 0.12)",
    boxShadow: "0 0 0 1px rgba(11,13,16,.7), 0 8px 30px rgba(0,0,0,.18)",
    borderRadius: "4px",
    display: "none",
    transition: "all 60ms linear"
  });
  document.documentElement.appendChild(hoverOverlay);
  return hoverOverlay;
}

function ensureSelectionLayer() {
  if (selectionLayer?.isConnected) return selectionLayer;
  selectionLayer = document.createElement("div");
  selectionLayer.setAttribute("data-vibeweb-overlay", "selections");
  Object.assign(selectionLayer.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "2147483646"
  });
  document.documentElement.appendChild(selectionLayer);
  return selectionLayer;
}

function positionBox(box, rect) {
  Object.assign(box.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${Math.max(0, rect.width)}px`,
    height: `${Math.max(0, rect.height)}px`
  });
}

function highlight(element, temporary = false) {
  if (!(element instanceof Element)) return;
  const box = ensureHoverOverlay();
  box.style.display = "block";
  positionBox(box, element.getBoundingClientRect());
  if (temporary) {
    setTimeout(() => {
      if (!selectMode && box) box.style.display = "none";
    }, 1_400);
  }
}

function drawSelected() {
  selectionFrame = null;
  const layer = ensureSelectionLayer();
  layer.replaceChildren();
  selectedSelectors.forEach((selector, index) => {
    let element = null;
    try {
      element = document.querySelector(selector);
    } catch {
      return;
    }
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    const mark = document.createElement("div");
    mark.setAttribute("data-vibeweb-overlay", "selection-mark");
    Object.assign(mark.style, {
      position: "fixed",
      border: "2px solid #b4f46f",
      background: "rgba(180, 244, 111, 0.06)",
      boxShadow: "0 0 0 1px rgba(11,13,16,.65)",
      borderRadius: "4px"
    });
    positionBox(mark, rect);
    const badge = document.createElement("span");
    badge.textContent = String(index + 1);
    Object.assign(badge.style, {
      position: "absolute",
      left: "-2px",
      top: "-22px",
      minWidth: "20px",
      height: "20px",
      padding: "0 5px",
      display: "grid",
      placeItems: "center",
      borderRadius: "5px 5px 5px 0",
      background: "#b4f46f",
      color: "#0b0d10",
      font: "700 11px/1 system-ui, sans-serif"
    });
    mark.appendChild(badge);
    layer.appendChild(mark);
  });
}

function scheduleSelectedDraw() {
  if (selectionFrame) return;
  // Background/minimized Electron guests can pause requestAnimationFrame.
  // A short timer keeps persistent selections reliable in those states too.
  selectionFrame = setTimeout(drawSelected, 16);
}

function labelFor(element, index) {
  const named = element.getAttribute("data-vibe-name");
  if (named) return cleanText(named, 80);
  const name = accessibleName(element);
  if (name) return name.slice(0, 80);
  if (element.id) return `${element.tagName.toLowerCase()}#${element.id}`;
  return `${element.tagName.toLowerCase()} ${index + 1}`;
}

function buildOutline() {
  const elements = [...document.querySelectorAll(SEMANTIC_SELECTOR)]
    .filter((element) => !element.closest("[data-vibeweb-overlay]"))
    .slice(0, 360);
  const nodeByElement = new Map();
  const roots = [];

  elements.forEach((element, index) => {
    const node = {
      id: `${cssPath(element)}|${implicitRole(element)}`,
      label: labelFor(element, index),
      tag: element.tagName.toLowerCase(),
      role: implicitRole(element),
      selector: cssPath(element),
      children: []
    };
    nodeByElement.set(element, node);

    let parent = element.parentElement;
    while (parent && !nodeByElement.has(parent)) parent = parent.parentElement;
    if (parent && nodeByElement.has(parent)) nodeByElement.get(parent).children.push(node);
    else roots.push(node);
  });

  return roots;
}

function sendOutline() {
  clearTimeout(outlineTimer);
  outlineTimer = setTimeout(() => {
    ipcRenderer.sendToHost("vibeweb:outline", {
      url: pageUrl(),
      title: document.title,
      nodes: buildOutline()
    });
  }, 180);
}

function querySelectorSafe(selector) {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function relatedElements(element, relation) {
  if (!(element instanceof Element)) return [];
  if (relation === "parent") return element.parentElement ? [element.parentElement] : [];
  if (relation === "section") {
    let current = element;
    while (current) {
      if (
        current !== element &&
        current.matches("section, article, main, header, footer, nav, form, dialog, [data-vibe-name]")
      ) {
        return [current];
      }
      current = current.parentElement;
    }
    return [];
  }
  if (relation === "similar") {
    const stable = ["data-vibe-name", "data-testid", "data-test", "data-cy"]
      .map((name) => [name, element.getAttribute(name)])
      .find(([, value]) => value);
    if (stable) {
      return [...document.querySelectorAll(`[${stable[0]}="${quotedAttribute(stable[1])}"]`)].slice(0, 20);
    }
    const classes = stableClasses(element).slice(0, 2);
    const selector = `${element.tagName.toLowerCase()}${classes.map((name) => `.${escapeCss(name)}`).join("")}`;
    const scope = element.closest("main, section, article, form") || document;
    return [...scope.querySelectorAll(selector)].slice(0, 20);
  }
  return [];
}

function selectElement(element, temporary = true) {
  if (!(element instanceof Element)) return;
  element.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  setTimeout(() => {
    highlight(element, temporary);
    ipcRenderer.sendToHost("vibeweb:selection", selectionFor(element));
  }, 220);
}

window.addEventListener(
  "mousemove",
  (event) => {
    if (!selectMode) return;
    const target = event.composedPath?.().find((item) => item instanceof Element) || event.target;
    if (target instanceof Element && !target.closest("[data-vibeweb-overlay]")) {
      highlight(target);
    }
  },
  true
);

window.addEventListener(
  "click",
  (event) => {
    if (!selectMode) return;
    const target = event.composedPath?.().find((item) => item instanceof Element) || event.target;
    if (!(target instanceof Element) || target.closest("[data-vibeweb-overlay]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    highlight(target);
    ipcRenderer.sendToHost("vibeweb:selection", selectionFor(target));
  },
  true
);

window.addEventListener(
  "scroll",
  () => {
    if (hoverOverlay) hoverOverlay.style.display = "none";
    scheduleSelectedDraw();
  },
  true
);
window.addEventListener("resize", scheduleSelectedDraw);

ipcRenderer.on("vibeweb:set-select-mode", (_event, enabled) => {
  selectMode = Boolean(enabled);
  document.documentElement.style.cursor = selectMode ? "crosshair" : "";
  if (!selectMode && hoverOverlay) hoverOverlay.style.display = "none";
});

ipcRenderer.on("vibeweb:set-selections", (_event, selectors) => {
  selectedSelectors = Array.isArray(selectors)
    ? [...new Set(selectors.filter((item) => typeof item === "string"))].slice(0, 20)
    : [];
  scheduleSelectedDraw();
});

ipcRenderer.on("vibeweb:request-outline", sendOutline);

ipcRenderer.on("vibeweb:reveal-selector", (_event, selector) => {
  const element = querySelectorSafe(selector);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  setTimeout(() => highlight(element, true), 220);
});

ipcRenderer.on("vibeweb:select-selector", (_event, selector) => {
  const element = querySelectorSafe(selector);
  if (element) selectElement(element);
});

ipcRenderer.on("vibeweb:select-related", (_event, payload) => {
  const element = querySelectorSafe(payload?.selector);
  const related = relatedElements(element, payload?.relation);
  if (!related.length) return;
  const selections = related.map(selectionFor);
  related[0].scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  setTimeout(() => highlight(related[0], true), 220);
  ipcRenderer.sendToHost("vibeweb:selections", selections);
});

window.addEventListener("DOMContentLoaded", () => {
  sendOutline();
  scheduleSelectedDraw();
  const observer = new MutationObserver((mutations) => {
    if (
      mutations.every(
        (mutation) =>
          mutation.target instanceof Element &&
          mutation.target.closest("[data-vibeweb-overlay]")
      )
    ) {
      return;
    }
    sendOutline();
    scheduleSelectedDraw();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    childList: true,
    subtree: true
  });
});
