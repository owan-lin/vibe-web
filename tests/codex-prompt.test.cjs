const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildEditPrompt,
  summarizeItem
} = require("../electron/lib/codex-service.cjs");

test("edit prompt preserves the user's exact request and selected DOM context", () => {
  const prompt = buildEditPrompt({
    prompt: "让这个按钮悬停时轻轻上浮",
    selections: [
      {
        url: "http://127.0.0.1:4173/pricing",
        tag: "button",
        selector: "section.pricing > button.cta",
        text: "立即开始",
        ariaLabel: "",
        ancestry: ["html", "body", "main", "section.pricing", "button.cta"],
        componentStack: ["PricingCard", "Pricing"],
        rect: { width: 140, height: 44 },
        styles: { color: "rgb(255, 255, 255)" },
        outerHTML: "<button class=\"cta\">立即开始</button>"
      }
    ]
  });

  assert.match(prompt, /让这个按钮悬停时轻轻上浮/);
  assert.match(prompt, /section\.pricing > button\.cta/);
  assert.match(prompt, /PricingCard > Pricing/);
  assert.match(prompt, /定位参考数据/);
  assert.match(prompt, /直接实现修改/);
});

test("create prompt asks Codex for a runnable React + Vite project", () => {
  const prompt = buildEditPrompt({
    prompt: "做一个摄影师作品集",
    selections: [],
    mode: "create"
  });

  assert.match(prompt, /摄影师作品集/);
  assert.match(prompt, /React \+ Vite/);
  assert.match(prompt, /npm run dev/);
});

test("stream items are reduced to concise UI activities", () => {
  assert.deepEqual(
    summarizeItem({
      type: "file_change",
      status: "completed",
      changes: [{ path: "src/App.tsx" }, { path: "src/styles.css" }]
    }),
    {
      type: "file",
      text: "src/App.tsx, src/styles.css",
      status: "completed"
    }
  );
});

test("edit prompt carries semantic locators, viewport, and task intent", () => {
  const prompt = buildEditPrompt({
    prompt: "只修复手机端按钮溢出",
    intent: "responsive",
    context: {
      version: 2,
      summary: { selectionCount: 1, pageCount: 1 }
    },
    selections: [
      {
        url: "http://127.0.0.1:4173/pricing",
        page: {
          title: "Pricing",
          path: "/pricing",
          viewport: { width: 390, height: 844, devicePixelRatio: 2 }
        },
        tag: "button",
        role: "button",
        name: "立即开始",
        fingerprint: "vw-mobile-cta",
        selector: "button.cta",
        locatorCandidates: ["[data-testid=cta]"],
        ancestry: ["html", "body", "main", "button.cta"],
        componentStack: ["PricingCard"],
        nearby: { heading: "选择方案" },
        state: { visible: "true" },
        attributes: { "data-testid": "cta" },
        rect: { width: 420, height: 44 },
        styles: { display: "flex" },
        outerHTML: '<button data-testid="cta">立即开始</button>'
      }
    ]
  });

  assert.match(prompt, /responsive/);
  assert.match(prompt, /390×844/);
  assert.match(prompt, /vw-mobile-cta/);
  assert.match(prompt, /data-testid=cta/);
  assert.match(prompt, /上下文包版本：v2/);
});
