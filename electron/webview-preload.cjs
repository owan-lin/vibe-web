const { ipcRenderer } = require("electron");

let selectMode = false;
let overlay = null;
let outlineTimer = null;
const SEMANTIC_SELECTOR = [
  "header",
  "nav",
  "main",
  "section",
  "article",
  "aside",
  "footer",
  "form",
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
  "[data-vibe-name]"
].join(",");

function cleanText(value, max = 160) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function escapeCss(value) {
  if (globalThis.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function cssPath(element) {
  if (!(element instanceof Element)) return "";
  if (element.id) return `#${escapeCss(element.id)}`;

  const parts = [];
  let current = element;
  while (current && current.nodeType === Node.ELEMENT_NODE && parts.length < 8) {
    let part = current.tagName.toLowerCase();
    const stableClasses = [...current.classList]
      .filter((name) => name.length < 48 && !/^(active|hover|focus|selected)$/i.test(name))
      .slice(0, 2);
    if (stableClasses.length) {
      part += stableClasses.map((name) => `.${escapeCss(name)}`).join("");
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
    if (current.matches("main, section, article, header, footer, nav")) break;
    current = parent;
  }
  return parts.join(" > ");
}

function reactContext(element) {
  const componentStack = [];
  let source = null;
  const fiberKey = Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
  let fiber = fiberKey ? element[fiberKey] : null;

  while (fiber && componentStack.length < 10) {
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
  while (current && result.length < 8) {
    let label = current.tagName.toLowerCase();
    if (current.id) label += `#${current.id}`;
    else if (current.classList.length) label += `.${[...current.classList].slice(0, 2).join(".")}`;
    result.unshift(label);
    current = current.parentElement;
  }
  return result;
}

function selectionFor(element) {
  const rect = element.getBoundingClientRect();
  const computed = getComputedStyle(element);
  const react = reactContext(element);
  return {
    id: `${location.href}|${cssPath(element)}`,
    url: location.href,
    selector: cssPath(element),
    tag: element.tagName.toLowerCase(),
    text: cleanText(element.innerText || element.textContent, 320),
    ariaLabel: cleanText(
      element.getAttribute("aria-label") ||
        element.getAttribute("alt") ||
        element.getAttribute("title"),
      160
    ),
    outerHTML: String(element.outerHTML || "").slice(0, 1_500),
    ancestry: ancestry(element),
    componentStack: react.componentStack,
    source: react.source,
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
      display: computed.display,
      position: computed.position
    }
  };
}

function ensureOverlay() {
  if (overlay?.isConnected) return overlay;
  overlay = document.createElement("div");
  overlay.setAttribute("data-vibeweb-overlay", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483647",
    border: "2px solid #b4f46f",
    background: "rgba(180, 244, 111, 0.12)",
    boxShadow: "0 0 0 1px rgba(11,13,16,.7), 0 8px 30px rgba(0,0,0,.18)",
    borderRadius: "4px",
    display: "none",
    transition: "all 70ms linear"
  });
  document.documentElement.appendChild(overlay);
  return overlay;
}

function highlight(element, temporary = false) {
  if (!(element instanceof Element)) return;
  const box = ensureOverlay();
  const rect = element.getBoundingClientRect();
  Object.assign(box.style, {
    display: "block",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${Math.max(0, rect.width)}px`,
    height: `${Math.max(0, rect.height)}px`
  });
  if (temporary) {
    setTimeout(() => {
      if (!selectMode && box) box.style.display = "none";
    }, 1_400);
  }
}

function labelFor(element, index) {
  const named = element.getAttribute("data-vibe-name");
  if (named) return cleanText(named, 80);
  if (/^H[1-6]$/.test(element.tagName)) {
    return cleanText(element.textContent, 80) || element.tagName;
  }
  if (["BUTTON", "A"].includes(element.tagName)) {
    return cleanText(element.innerText || element.textContent, 80) || element.tagName;
  }
  if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)) {
    return (
      cleanText(
        element.getAttribute("aria-label") ||
          element.getAttribute("placeholder") ||
          element.getAttribute("name"),
        80
      ) || element.tagName
    );
  }
  const directHeading = [...element.children].find((child) =>
    /^H[1-6]$/.test(child.tagName)
  );
  if (directHeading) return cleanText(directHeading.textContent, 80);
  if (element.id) return `${element.tagName.toLowerCase()}#${element.id}`;
  return `${element.tagName.toLowerCase()} ${index + 1}`;
}

function buildOutline() {
  const elements = [...document.querySelectorAll(SEMANTIC_SELECTOR)]
    .filter((element) => !element.closest("[data-vibeweb-overlay]"))
    .slice(0, 260);
  const nodeByElement = new Map();
  const roots = [];

  elements.forEach((element, index) => {
    const node = {
      id: cssPath(element),
      label: labelFor(element, index),
      tag: element.tagName.toLowerCase(),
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
      url: location.href,
      title: document.title,
      nodes: buildOutline()
    });
  }, 180);
}

window.addEventListener(
  "mousemove",
  (event) => {
    if (!selectMode) return;
    const target = event.target;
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
    const target = event.target;
    if (!(target instanceof Element) || target.closest("[data-vibeweb-overlay]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    highlight(target);
    ipcRenderer.sendToHost("vibeweb:selection", selectionFor(target));
  },
  true
);

window.addEventListener("scroll", () => {
  if (overlay) overlay.style.display = "none";
}, true);

ipcRenderer.on("vibeweb:set-select-mode", (_event, enabled) => {
  selectMode = Boolean(enabled);
  document.documentElement.style.cursor = selectMode ? "crosshair" : "";
  if (!selectMode && overlay) overlay.style.display = "none";
});

ipcRenderer.on("vibeweb:request-outline", sendOutline);

ipcRenderer.on("vibeweb:reveal-selector", (_event, selector) => {
  try {
    const element = document.querySelector(selector);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    setTimeout(() => highlight(element, true), 220);
  } catch {
    // Ignore stale selectors after a hot reload.
  }
});

ipcRenderer.on("vibeweb:select-selector", (_event, selector) => {
  try {
    const element = document.querySelector(selector);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    setTimeout(() => {
      highlight(element, true);
      ipcRenderer.sendToHost("vibeweb:selection", selectionFor(element));
    }, 220);
  } catch {
    // Ignore stale selectors after a hot reload.
  }
});

window.addEventListener("DOMContentLoaded", () => {
  sendOutline();
  const observer = new MutationObserver(sendOutline);
  observer.observe(document.documentElement, { childList: true, subtree: true });
});
