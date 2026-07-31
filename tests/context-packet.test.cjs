const assert = require("node:assert/strict");
const test = require("node:test");
const {
  MAX_SELECTIONS,
  createContextPacket,
  normalizeElementSelection
} = require("../electron/lib/context-packet.cjs");

test("normalizes rich element context and removes URL query secrets", () => {
  const selection = normalizeElementSelection({
    id: "hero-cta",
    fingerprint: "vw-abc123",
    url: "http://127.0.0.1:4173/pricing?token=secret#plans",
    page: {
      title: "Pricing",
      path: "/pricing#plans",
      viewport: { width: 390, height: 844, devicePixelRatio: 2 },
      scroll: { x: 0, y: 120 }
    },
    role: "button",
    name: "Start now",
    locatorCandidates: ["[data-testid=cta]", "role=button[name=Start now]"],
    attributes: { "data-testid": "cta", onclick: "do-not-trust()" },
    outerHTML: `<button>${"x".repeat(5_000)}</button>`,
    ignored: "not part of the contract"
  });

  assert.equal(selection.url, "http://127.0.0.1:4173/pricing#plans");
  assert.equal(selection.page.viewport.width, 390);
  assert.equal(selection.role, "button");
  assert.equal(selection.locatorCandidates.length, 2);
  assert.ok(selection.outerHTML.length <= 3_000);
  assert.equal("ignored" in selection, false);
});

test("context packets cap selection count and include project metadata", () => {
  const packet = createContextPacket(
    Array.from({ length: MAX_SELECTIONS + 5 }, (_, index) => ({
      id: `item-${index}`,
      url: `http://localhost:3000/page-${index % 2}`,
      selector: `#item-${index}`
    })),
    { intent: "responsive", projectName: "demo", framework: "Vue + Vite" }
  );

  assert.equal(packet.version, 2);
  assert.equal(packet.selections.length, MAX_SELECTIONS);
  assert.equal(packet.summary.selectionCount, MAX_SELECTIONS);
  assert.equal(packet.summary.pageCount, 2);
  assert.equal(packet.intent, "responsive");
  assert.deepEqual(packet.project, { name: "demo", framework: "Vue + Vite" });
});
