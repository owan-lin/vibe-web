const assert = require("node:assert/strict");
const test = require("node:test");
const {
  codexEnvironment,
  normalizeProxyUrl,
  proxyUrlFromRules
} = require("../electron/lib/proxy-settings.cjs");

test("turns Electron proxy rules into a URL Codex can consume", () => {
  assert.equal(
    proxyUrlFromRules("PROXY 127.0.0.1:7897; DIRECT"),
    "http://127.0.0.1:7897"
  );
  assert.equal(
    proxyUrlFromRules("SOCKS5 127.0.0.1:1080"),
    "socks5://127.0.0.1:1080"
  );
  assert.equal(proxyUrlFromRules("DIRECT"), "");
});

test("normalizes custom proxy addresses and rejects missing ports", () => {
  assert.equal(normalizeProxyUrl("127.0.0.1:7897"), "http://127.0.0.1:7897");
  assert.throws(() => normalizeProxyUrl("http://127.0.0.1"), /端口号/);
});

test("replaces poisoned inherited proxy values in the Codex environment", () => {
  const environment = codexEnvironment(
    {
      PATH: "C:\\Tools",
      HTTP_PROXY: "http://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9",
      ALL_PROXY: "http://127.0.0.1:9"
    },
    "http://127.0.0.1:7897"
  );

  assert.equal(environment.PATH, "C:\\Tools");
  assert.equal(environment.HTTP_PROXY, "http://127.0.0.1:7897");
  assert.equal(environment.HTTPS_PROXY, "http://127.0.0.1:7897");
  assert.equal(environment.ALL_PROXY, undefined);
  assert.match(environment.NO_PROXY, /127\.0\.0\.1/);
});

test("direct mode strips all inherited proxy variables", () => {
  const environment = codexEnvironment(
    {
      PATH: "C:\\Tools",
      http_proxy: "http://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9"
    },
    ""
  );

  assert.equal(environment.http_proxy, undefined);
  assert.equal(environment.HTTPS_PROXY, undefined);
  assert.equal(environment.PATH, "C:\\Tools");
});
