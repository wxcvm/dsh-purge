import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const layout = read("lib/redteam/workbench-layout.css");
const overrides = read("lib/redteam/local-overrides.css");
const shared = layout + "\n" + overrides;
const theme = read("lib/ui-theme.css");
const inner = read("lib/redteam/client.js");
const outer = read("client.js");

test("shared layout and theme remain present in both client bundles", () => {
  for (const source of [layout, theme, overrides]) {
    assert.equal(inner.split(source).length - 1, 1);
    assert.equal(outer.split(source).length - 1, 2);
  }
});
test("shared card headings reflow and use theme typography", () => {
  assert.ok(shared.includes("margin-block:0 var(--ui-space-3)"));
  assert.ok(shared.includes("line-height:var(--ui-leading-title)"));
  assert.ok(shared.includes("overflow-wrap:anywhere"));
  assert.ok(shared.includes("font-size:var(--ui-text-section)"));
});
test("shared toolbar wraps and dialog focus is visible in forced colors", () => {
  assert.ok(shared.includes("flex-wrap:wrap"));
  assert.ok(shared.includes("max-inline-size:100%"));
  assert.ok(shared.includes('[role="dialog"] :focus-visible'));
  assert.ok(shared.includes("outline-color:Highlight"));
});
