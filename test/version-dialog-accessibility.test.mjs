import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const path of ["../lib/redteam/client.js", "../client.js"]) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const start = source.indexOf("function VersionBar(props)");
  const end = source.indexOf("重新检查 npm 上的最新版本", start);
  const dialog = source.slice(start, end + 7000);
  test(path + ": update dialog exposes accessible name and keyboard focus", () => {
    assert.ok(start >= 0 && end > start);
    assert.ok(dialog.includes("role: 'dialog', 'aria-modal': 'true', 'aria-label': '版本更新'"));
    assert.ok(!dialog.includes("className: 'rt-modal', 'aria-hidden': 'true'"));
    assert.ok(dialog.includes("if (e.key === 'Escape')"));
    assert.ok(dialog.includes("if (e.key !== 'Tab'"));
    assert.ok(dialog.includes("previous.isConnected"));
    assert.ok(dialog.includes("ref: updateCloseRef"));
  });
}
