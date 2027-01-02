// The tests for the gate's own shape, which is the thing CI trusts to mean what it says.
//
// Nothing here runs a step. What it checks are the properties CONTRIBUTING.md asks every change
// to `GATE` and `FIX` to keep, read back out of the arrays rather than remembered: a repeated
// step name reports twice under one heading, a fixer for a step that no longer exists runs a
// command nobody checks the answer to, and a test file the glob cannot reach is a file whose
// tests never ran while the gate still said they did.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { FIX, GATE, runVerify, selectGateSteps, usesNodeTooling } from "./gate.mjs";
import { cleanGitEnv, parseJson } from "./lib/process.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The pattern a glob stands for, as something that can be matched against a path.
 *
 * `**` crosses directories and `*` does not. The pattern is compared rather than run, because
 * the claim under test is that a name is reachable by the pattern — running the glob would only
 * prove that today's files pass.
 *
 * @param {string} pattern Glob as the gate spells it, with `/` separators.
 * @returns {RegExp} A matcher for the paths it reaches.
 */
function globToRegExp(pattern) {
  const segments = pattern.split("/");
  let source = "";
  let separatorPending = false;

  // `**` is a whole segment here, and it carries the separator that follows it: `a/**/b` is `a/`,
  // then any number of whole directories each ending in one, then `b`. Emitting that separator
  // after the group as well would ask for `a//b` in the zero-directory case, which is the case
  // the gate's own pattern depends on — `tools/**/*.test.mjs` has to reach a test file sitting
  // directly in `tools/`.
  for (const [at, segment] of segments.entries()) {
    if (segment === "**") {
      // The separator before the group is the one the previous segment left pending: without
      // it the group would have to match a leading slash, which its character class forbids.
      source += (at > 0 ? "/" : "") + (at === segments.length - 1 ? "(?:[^/]+/)?" : "(?:[^/]+/)*");
      separatorPending = false;
    } else {
      if (separatorPending) {
        source += "/";
      }
      source += segment.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, "[^/]*");
      separatorPending = true;
    }
  }

  return new RegExp(`^${source}$`, "u");
}

// The summary line names how many steps ran, so two steps under one name would make that count
// wrong as well as the output ambiguous.
test("no two steps of the gate share a name", () => {
  const names = GATE.map((step) => step.name);

  assert.deepEqual(
    names.filter((name, at) => names.indexOf(name) !== at),
    [],
    "a repeated step name makes the summary count wrong",
  );
});

// Every fixer corresponds to a check. A fixer with no check is a command that rewrites files on
// a schedule nothing verifies, and the gate would report green either way.
test("every fixer is a step the gate checks", () => {
  const checked = GATE.map((step) => step.name);

  for (const step of FIX) {
    assert.ok(
      checked.includes(step.name),
      `\`fix\` has a \`${step.name}\` step that \`check\` does not run`,
    );
  }
});

// A step is a command or a function of this repository's code, and a third shape is a step
// `run()` cannot execute: it throws on an unknown kind, which would stop the gate mid-pass
// rather than report that step as failed.
test("every step is an action `run` knows how to execute", () => {
  const kinds = ["spawn", "tool", "here"];

  for (const step of GATE) {
    assert.ok(
      kinds.includes(step.action.kind),
      `step \`${step.name}\` has action kind \`${step.action.kind}\``,
    );
  }
});

// The steps that run an npm-installed tool have to name a package this repository depends on,
// or the step fails at run time over a tool that was never installed. Fixers are asked the same
// question: a fixer-only tool that nothing declares would fail `fix` over a package nobody
// installed while `check` stayed green.
test("every tool step and fixer names a package this repository depends on", () => {
  /** @type {{devDependencies: Record<string, string>}} */
  const packageJson = parseJson(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const declared = Object.keys(packageJson.devDependencies);

  for (const step of [...GATE, ...FIX]) {
    if (step.action.kind !== "tool") {
      continue;
    }
    assert.ok(
      declared.includes(step.action.packageName),
      `step \`${step.name}\` runs \`${step.action.packageName}\`, which package.json does not list`,
    );
  }
});

// The glob decides which tests run. A test file that does not match it is dead weight that
// still reads as coverage, and nothing else in the gate would notice.
test("every test file in the tree is one the test step reaches", () => {
  const step = GATE.find((candidate) => candidate.name === "gate-test");
  assert.ok(step, "the gate has no `gate-test` step");
  const pattern = step.action.kind === "spawn" ? step.action.args[1] : "";
  assert.ok(pattern, "the `gate-test` step is a spawn step carrying its glob");
  const matcher = globToRegExp(pattern);

  const found = fs
    .readdirSync(path.join(ROOT, "tools"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
    .map((entry) => path.join(entry.parentPath, entry.name).split(path.sep).join("/"))
    .map((absolute) => path.relative(ROOT, absolute).split(path.sep).join("/"));

  assert.ok(found.length > 0, "the glob reached no test files at all");

  for (const file of found) {
    assert.match(file, matcher, `${file} is not one the \`gate-test\` step runs`);
  }
});

// Setup, check, fix and verify have to keep the same name in the npm scripts and in the gate
// dispatch, because CONTRIBUTING.md tells the reader to run `npm run check` / `npm run verify`
// while CI runs the gate itself. The app scripts (`dev`, `build`, `test`) are focused runs and are
// not gate commands.
test("the gate's npm scripts are commands the gate dispatches", () => {
  const source = fs.readFileSync(path.join(ROOT, "tools", "gate.mjs"), "utf8");
  /** @type {{scripts: Record<string, string>}} */
  const packageJson = parseJson(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const scripts = packageJson.scripts;

  for (const name of ["setup", "check", "fix", "verify"]) {
    assert.match(
      scripts[name],
      new RegExp(`gate\\.mjs ${name}\\b`, "u"),
      `npm script \`${name}\` does not call \`gate.mjs ${name}\``,
    );
    assert.match(source, new RegExp(`case "${name}":`, "u"), `gate.mjs dispatches no \`${name}\``);
  }
});

// The answer has to leave the process: `npm run check`, the `pre-commit` hook and CI each act on
// nothing but the exit code, and a gate that prints failures and then exits 0 enforces nothing.
test("the gate's answer is the process's exit code", () => {
  const source = fs.readFileSync(path.join(ROOT, "tools", "gate.mjs"), "utf8");

  assert.match(source, /main\(\)\.then\(/u, "`main`'s answer is discarded rather than used");

  const settled = spawnSync(process.execPath, [path.join(ROOT, "tools", "gate.mjs"), "help"], {
    cwd: ROOT,
    encoding: "utf8",
  });

  assert.equal(
    settled.status,
    0,
    "`gate.mjs help` should succeed, and say so through its exit code",
  );
  assert.match(settled.stdout, /check \[step\.\.\.\]/u);
  assert.match(settled.stdout, /\bverify\b/u);
  assert.match(settled.stdout, /Steps:/u);

  const refused = spawnSync(
    process.execPath,
    [path.join(ROOT, "tools", "gate.mjs"), "no-such-command"],
    { cwd: ROOT, encoding: "utf8" },
  );

  assert.equal(refused.status, 1, "a command the gate does not know must exit non-zero");
});

test("selectGateSteps deduplicates and preserves canonical GATE order", () => {
  const all = selectGateSteps([]);
  assert.ok("selected" in all);
  assert.deepEqual(all.selected, GATE);
  assert.deepEqual(all.skipped, []);

  const subset = selectGateSteps(["build", "prettier", "build"]);
  assert.ok("selected" in subset);
  assert.deepEqual(
    subset.selected.map((step) => step.name),
    ["prettier", "build"],
  );
  assert.equal(subset.skipped.length, GATE.length - 2);
  assert.ok(!subset.skipped.includes("prettier"));
  assert.ok(!subset.skipped.includes("build"));

  const invalid = selectGateSteps(["prettier", "nonexistent", "nonexistent"]);
  assert.ok("unknown" in invalid);
  assert.deepEqual(invalid.unknown, ["nonexistent"]);
});

test("usesNodeTooling is true only when a selected step needs installed tooling", () => {
  const pureOnly = selectGateSteps(["git-state", "spec"]);
  assert.ok("selected" in pureOnly);
  assert.equal(usesNodeTooling(pureOnly.selected), false);

  const withTool = selectGateSteps(["spec", "prettier"]);
  assert.ok("selected" in withTool);
  assert.equal(usesNodeTooling(withTool.selected), true);

  // Spawn steps whose scripts or tests import devDependencies declare their tooling need so the
  // lockfile guard runs before they execute.
  for (const stepName of ["mermaid", "architecture", "gate-test"]) {
    const withDeclaredTooling = selectGateSteps([stepName]);
    assert.ok("selected" in withDeclaredTooling);
    assert.equal(
      usesNodeTooling(withDeclaredTooling.selected),
      true,
      `\`${stepName}\` must require installed Node tooling`,
    );
  }
});

test("the mermaid step runs the check script and declares its tooling need", () => {
  const step = GATE.find((candidate) => candidate.name === "mermaid");
  assert.ok(step, "the gate has no `mermaid` step");
  assert.equal(step.needsNodeTooling, true, "`mermaid` imports devDependencies");
  assert.equal(step.action.kind, "spawn");
  if (step.action.kind !== "spawn") {
    return;
  }
  assert.equal(step.action.program, process.execPath);
  assert.deepEqual(step.action.args, ["tools/checks/mermaid.mjs"]);
  assert.ok(
    fs.existsSync(path.join(ROOT, step.action.args[0] ?? "")),
    "the `mermaid` step names a script that does not exist",
  );
});

test("the architecture step runs the check script and declares its tooling need", () => {
  const step = GATE.find((candidate) => candidate.name === "architecture");
  assert.ok(step, "the gate has no `architecture` step");
  assert.equal(step.needsNodeTooling, true, "`architecture` imports a devDependency");
  assert.equal(step.action.kind, "spawn");
  if (step.action.kind !== "spawn") {
    return;
  }
  assert.equal(step.action.program, process.execPath);
  assert.deepEqual(step.action.args, ["tools/checks/architecture.mjs"]);
  assert.ok(
    fs.existsSync(path.join(ROOT, step.action.args[0] ?? "")),
    "the `architecture` step names a script that does not exist",
  );
});

test("check [step...] runs a partial subset with warning and rejects unknown steps", (t) => {
  // The gate resolves its workspace from the script's location. Run the CLI in a fixture so
  // invalid specs staged by a contributor fail the spec step without failing this CLI test too.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "monospace-gate-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const gate = path.join(root, "tools", "gate.mjs");
  fs.cpSync(path.join(ROOT, "tools", "lib"), path.join(root, "tools", "lib"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "tools", "gate.mjs"), gate);
  fs.mkdirSync(path.join(root, "specs"));
  const spec = "specs/0001-fixture.md";
  fs.writeFileSync(
    path.join(root, spec),
    "---\nid: 0001\nstatus: implemented\ntitle: Fixture\n---\n",
  );
  /** @type {import("node:child_process").ExecFileSyncOptions} */
  const git = { cwd: root, env: cleanGitEnv(), stdio: "pipe" };
  execFileSync("git", ["init", "-q"], git);
  execFileSync("git", ["add", "--", spec], git);

  const partial = spawnSync(process.execPath, [gate, "check", "spec"], {
    cwd: root,
    encoding: "utf8",
  });

  assert.equal(partial.status, 0, "a passing single-step check should exit 0");
  assert.match(partial.stdout, /--- spec ---/u);
  assert.match(partial.stdout, /skipped \(\d+\):/u);
  assert.match(partial.stdout, /partial run/u);

  const unknown = spawnSync(process.execPath, [gate, "check", "nonexistent"], {
    cwd: root,
    encoding: "utf8",
  });

  assert.equal(unknown.status, 1, "an unknown check step must exit non-zero");
  assert.match(unknown.stderr, /unknown check step\(s\): nonexistent/u);
  assert.match(unknown.stderr, /Available steps:/u);
});

test("fix, verify and setup reject unexpected CLI arguments", () => {
  for (const command of ["fix", "verify", "setup"]) {
    const result = spawnSync(
      process.execPath,
      [path.join(ROOT, "tools", "gate.mjs"), command, "prettier"],
      { cwd: ROOT, encoding: "utf8" },
    );

    assert.equal(result.status, 1, `\`gate.mjs ${command} prettier\` must exit non-zero`);
    assert.match(
      result.stderr,
      new RegExp(`\`${command}\` takes no arguments \\(got: prettier\\)`, "u"),
    );
  }
});

test("verify runs fix followed by check and propagates non-zero exit codes", async () => {
  const freshTooling = () => undefined;

  /** @type {string[]} */
  const order = [];
  const ok = await runVerify(
    () => {
      order.push("fix");
      return Promise.resolve(0);
    },
    () => {
      order.push("check");
      return Promise.resolve(0);
    },
    freshTooling,
  );
  assert.equal(ok, 0);
  assert.deepEqual(order, ["fix", "check"]);

  /** @type {string[]} */
  const fixFailedOrder = [];
  const fixFailed = await runVerify(
    () => {
      fixFailedOrder.push("fix");
      return Promise.resolve(1);
    },
    () => {
      fixFailedOrder.push("check");
      return Promise.resolve(0);
    },
    freshTooling,
  );
  assert.equal(fixFailed, 1);
  assert.deepEqual(fixFailedOrder, ["fix", "check"]);

  /** @type {string[]} */
  const bothFailedOrder = [];
  const bothFailed = await runVerify(
    () => {
      bothFailedOrder.push("fix");
      return Promise.resolve(1);
    },
    () => {
      bothFailedOrder.push("check");
      return Promise.resolve(2);
    },
    freshTooling,
  );
  assert.equal(bothFailed, 2);
  assert.deepEqual(bothFailedOrder, ["fix", "check"]);

  /** @type {string[]} */
  const checkFailedOrder = [];
  const checkFailed = await runVerify(
    () => {
      checkFailedOrder.push("fix");
      return Promise.resolve(0);
    },
    () => {
      checkFailedOrder.push("check");
      return Promise.resolve(2);
    },
    freshTooling,
  );
  assert.equal(checkFailed, 2);
  assert.deepEqual(checkFailedOrder, ["fix", "check"]);

  /** @type {string[]} */
  const staleOrder = [];
  const stale = await runVerify(
    () => {
      staleOrder.push("fix");
      return Promise.resolve(0);
    },
    () => {
      staleOrder.push("check");
      return Promise.resolve(0);
    },
    () => "gate: the Node tooling is not installed.",
  );
  assert.equal(stale, 1);
  assert.deepEqual(staleOrder, []);
});
