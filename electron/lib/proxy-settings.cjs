const fs = require("node:fs/promises");
const path = require("node:path");

const PROXY_ENV_KEYS = new Set([
  "all_proxy",
  "http_proxy",
  "https_proxy",
  "no_proxy"
]);

function normalizeProxyUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : `http://${raw}`;
  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error("代理地址格式无效，请使用例如 http://127.0.0.1:7897。");
  }
  if (!["http:", "https:", "socks:", "socks4:", "socks5:"].includes(parsed.protocol)) {
    throw new Error("仅支持 HTTP、HTTPS、SOCKS4 或 SOCKS5 代理。");
  }
  if (!parsed.hostname) throw new Error("代理地址缺少主机名。");
  if (!parsed.port) throw new Error("代理地址缺少端口号。");
  return parsed.toString().replace(/\/$/, "");
}

function proxyUrlFromRules(rules) {
  const entries = String(rules || "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const entry of entries) {
    const match = entry.match(/^(PROXY|HTTPS|SOCKS|SOCKS4|SOCKS5)\s+(.+)$/i);
    if (!match) continue;
    const type = match[1].toUpperCase();
    const protocol =
      type === "SOCKS" || type === "SOCKS5"
        ? "socks5"
        : type === "SOCKS4"
          ? "socks4"
          : type === "HTTPS"
            ? "https"
            : "http";
    try {
      return normalizeProxyUrl(`${protocol}://${match[2]}`);
    } catch {
      // Continue to the next proxy rule.
    }
  }
  return "";
}

function codexEnvironment(baseEnvironment, proxyUrl) {
  const environment = {};
  for (const [key, value] of Object.entries(baseEnvironment || {})) {
    if (value === undefined || PROXY_ENV_KEYS.has(key.toLowerCase())) continue;
    environment[key] = String(value);
  }

  const noProxy = "localhost,127.0.0.1,::1";
  environment.NO_PROXY = noProxy;
  environment.no_proxy = noProxy;
  if (!proxyUrl) return environment;

  if (/^socks/i.test(proxyUrl)) {
    environment.ALL_PROXY = proxyUrl;
    environment.all_proxy = proxyUrl;
  } else {
    environment.HTTP_PROXY = proxyUrl;
    environment.HTTPS_PROXY = proxyUrl;
    environment.http_proxy = proxyUrl;
    environment.https_proxy = proxyUrl;
  }
  return environment;
}

class ProxySettingsService {
  constructor(settingsPath, resolveSystemProxy) {
    this.settingsPath = settingsPath;
    this.resolveSystemProxy = resolveSystemProxy;
  }

  async read() {
    try {
      const parsed = JSON.parse(await fs.readFile(this.settingsPath, "utf8"));
      const mode = ["auto", "direct", "custom"].includes(parsed?.mode)
        ? parsed.mode
        : "auto";
      return {
        mode,
        url: mode === "custom" ? normalizeProxyUrl(parsed.url) : ""
      };
    } catch {
      return { mode: "auto", url: "" };
    }
  }

  async get() {
    const stored = await this.read();
    let systemUrl = "";
    let error = "";
    try {
      systemUrl = proxyUrlFromRules(await this.resolveSystemProxy());
    } catch (proxyError) {
      error = proxyError?.message || String(proxyError);
    }
    const effectiveUrl =
      stored.mode === "custom"
        ? stored.url
        : stored.mode === "auto"
          ? systemUrl
          : "";
    return {
      ...stored,
      systemUrl,
      effectiveUrl,
      source:
        stored.mode === "custom"
          ? "custom"
          : stored.mode === "direct"
            ? "direct"
            : systemUrl
              ? "system"
              : "direct",
      error
    };
  }

  async set(next) {
    const mode = ["auto", "direct", "custom"].includes(next?.mode)
      ? next.mode
      : null;
    if (!mode) throw new Error("未知的代理模式。");
    const value = {
      mode,
      url: mode === "custom" ? normalizeProxyUrl(next.url) : ""
    };
    await fs.mkdir(path.dirname(this.settingsPath), { recursive: true });
    await fs.writeFile(this.settingsPath, JSON.stringify(value, null, 2), "utf8");
    return this.get();
  }

  async environment(baseEnvironment = process.env) {
    const settings = await this.get();
    return {
      settings,
      environment: codexEnvironment(baseEnvironment, settings.effectiveUrl)
    };
  }
}

module.exports = {
  ProxySettingsService,
  codexEnvironment,
  normalizeProxyUrl,
  proxyUrlFromRules
};
