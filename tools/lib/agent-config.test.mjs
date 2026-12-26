// Contract tests for agent harness hook configurations.
//
// Each client installs `.githooks` when a session opens. Keeping all three installers aligned in
// one test catches path drift or a missing `--local` flag before a contributor's global git
// configuration or Windows shell setup is affected.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const HARNESS_HOOK_FILES = [
  path.join(ROOT, ".claude", "settings.json"),
  path.join(ROOT, ".agents", "hooks.json"),
  path.join(ROOT, ".opencode", "plugins", "install-git-hooks.js"),
];

test("every agent harness installer points git config --local at .githooks", () => {
  for (const filePath of HARNESS_HOOK_FILES) {
    const text = fs.readFileSync(filePath, "utf8");
    const relative = path.relative(ROOT, filePath).split(path.sep).join("/");

    assert.ok(text.includes(".githooks"), `${relative} must reference .githooks`);
    assert.ok(text.includes("--local"), `${relative} must pass --local to git config`);
  }
});

test("the Claude Code hook does not force bash as its shell", () => {
  const text = fs.readFileSync(path.join(ROOT, ".claude", "settings.json"), "utf8");

  assert.ok(
    !text.includes('"shell": "bash"'),
    '.claude/settings.json must not force `"shell": "bash"`',
  );
});
