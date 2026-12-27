// Tests for the architecture check and its ratchet.
//
// Every case builds a throwaway tree with its own baseline, so each assertion is about one rule
// rather than about today's debt. The negative cases are the point: a ratchet that cannot fail
// is a comment.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { BASELINE_FILE, evaluate, readPureModules } from "./architecture.mjs";

/**
 * @typedef {{thresholds: {cyclomaticComplexity: number, fanOut: number, hooks: number},
 *   complexity: Record<string, number>, fanOut: Record<string, number>,
 *   hooks: Record<string, number>, layerViolations: string[]}} Baseline
 */

/** A baseline that records no debt and allows a little room. */
const CLEAN_BASELINE = /** @type {Baseline} */ ({
  thresholds: { cyclomaticComplexity: 5, fanOut: 2, hooks: 2 },
  complexity: {},
  fanOut: {},
  hooks: {},
  layerViolations: [],
});

/** A function with five branches, which is complexity 6. */
const BRANCHY_FUNCTION = [
  "export function f(a: number) {",
  "  if (a === 1) return 1;",
  "  if (a === 2) return 2;",
  "  if (a === 3) return 3;",
  "  if (a === 4) return 4;",
  "  if (a === 5) return 5;",
  "  return 0;",
  "}",
  "",
].join("\n");

/**
 * Builds a temporary workspace.
 *
 * @param {Record<string, string>} files Path to contents, relative to the root.
 * @param {Baseline} [baseline] Baseline to write, when the case needs one.
 * @returns {{root: string, remove: () => void}} The root and a cleanup function.
 */
function makeWorkspace(files, baseline = CLEAN_BASELINE) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "architecture-"));
  const contents = {
    "eslint.config.ts": "const PURE_MODULES = [];\nexport default PURE_MODULES;\n",
    ...files,
    [BASELINE_FILE]: JSON.stringify(baseline, null, 2),
  };
  for (const [relative, text] of Object.entries(contents)) {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, text);
  }
  return { root, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

/**
 * Asserts that one failure message is reported.
 *
 * @param {import("./architecture.mjs").Evaluation} evaluation The verdict.
 * @param {string} fragment Text the failing message must contain.
 * @returns {void}
 */
function assertFailsWith(evaluation, fragment) {
  assert.equal(evaluation.ok, false, "the check should have failed");
  assert.ok(
    evaluation.errors.some((error) => error.includes(fragment)),
    `no failure mentioned "${fragment}":\n${evaluation.errors.join("\n")}`,
  );
}

test("a clean tree passes", () => {
  const workspace = makeWorkspace({
    "src/canvas/a.ts": "export const a = 1;\n",
    "src/workspace/b.ts": 'import { a } from "../canvas/a.ts";\nexport const b = a;\n',
  });

  try {
    const evaluation = evaluate(workspace.root);
    assert.deepEqual(evaluation.errors, []);
    assert.equal(evaluation.ok, true);
  } finally {
    workspace.remove();
  }
});

test("a function over the budget without a baseline entry fails", () => {
  const workspace = makeWorkspace({ "src/canvas/a.ts": BRANCHY_FUNCTION });

  try {
    assertFailsWith(evaluate(workspace.root), "src/canvas/a.ts::f` is 6 and has no baseline entry");
  } finally {
    workspace.remove();
  }
});

test("a function above its baseline complexity fails as a regression", () => {
  const workspace = makeWorkspace(
    { "src/canvas/a.ts": BRANCHY_FUNCTION },
    { ...CLEAN_BASELINE, complexity: { "src/canvas/a.ts::f": 5 } },
  );

  try {
    assertFailsWith(evaluate(workspace.root), "rose from 5 to 6");
  } finally {
    workspace.remove();
  }
});

test("a function under its baseline complexity fails as a stale entry", () => {
  const workspace = makeWorkspace(
    { "src/canvas/a.ts": "export function f() {\n  return 1;\n}\n" },
    { ...CLEAN_BASELINE, complexity: { "src/canvas/a.ts::f": 9 } },
  );

  try {
    assertFailsWith(evaluate(workspace.root), "within the budget — remove its 9 baseline entry");
  } finally {
    workspace.remove();
  }
});

test("a baseline entry exactly at the budget threshold is still stale", () => {
  const workspace = makeWorkspace(
    { "src/canvas/a.ts": BRANCHY_FUNCTION },
    {
      ...CLEAN_BASELINE,
      thresholds: { ...CLEAN_BASELINE.thresholds, cyclomaticComplexity: 6 },
      complexity: { "src/canvas/a.ts::f": 6 },
    },
  );

  try {
    assertFailsWith(evaluate(workspace.root), "within the budget — remove its 6 baseline entry");
  } finally {
    workspace.remove();
  }
});

test("a baseline entry for a function that no longer exists fails", () => {
  const workspace = makeWorkspace(
    { "src/canvas/a.ts": "export const a = 1;\n" },
    { ...CLEAN_BASELINE, complexity: { "src/canvas/a.ts::gone": 9 } },
  );

  try {
    assertFailsWith(evaluate(workspace.root), "no longer exists");
  } finally {
    workspace.remove();
  }
});

test("fan-out and hook concentration use the same ratchet", () => {
  const workspace = makeWorkspace({
    "src/canvas/a.ts": [
      'import { b } from "./b.ts";',
      'import { c } from "./c.ts";',
      'import { d } from "./d.ts";',
      "export const a = b + c + d;",
      "",
    ].join("\n"),
    "src/canvas/b.ts": "export const b = 1;\n",
    "src/canvas/c.ts": "export const c = 1;\n",
    "src/canvas/d.ts": "export const d = 1;\n",
    "src/canvas/hooks.tsx": [
      "export function Component() {",
      "  const [a, setA] = useState(0);",
      "  const [b, setB] = useState(0);",
      "  const [c, setC] = useState(0);",
      "  return a + b + c + setA + setB + setC;",
      "}",
      "",
    ].join("\n"),
  });

  try {
    const evaluation = evaluate(workspace.root);
    assertFailsWith(evaluation, "fan-out: `src/canvas/a.ts` is 3 and has no baseline entry");
    assertFailsWith(evaluation, "hooks: `src/canvas/hooks.tsx` is 3 and has no baseline entry");
  } finally {
    workspace.remove();
  }
});

test("a new layer inversion fails and an obsolete one is reported", () => {
  const workspace = makeWorkspace(
    {
      "src/editing/c.ts": 'import { b } from "../workspace/b.ts";\nexport const c = b;\n',
      "src/workspace/b.ts": "export const b = 1;\n",
    },
    { ...CLEAN_BASELINE, layerViolations: ["src/editing/old.ts -> src/workspace/b.ts"] },
  );

  try {
    const evaluation = evaluate(workspace.root);
    assertFailsWith(evaluation, "src/editing/c.ts -> src/workspace/b.ts` inverts a dependency");
    assertFailsWith(
      evaluation,
      "src/editing/old.ts -> src/workspace/b.ts`, which no longer exists",
    );
  } finally {
    workspace.remove();
  }
});

test("a recorded layer inversion in the baseline is allowed", () => {
  const workspace = makeWorkspace(
    {
      "src/editing/c.ts": 'import { b } from "../workspace/b.ts";\nexport const c = b;\n',
      "src/workspace/b.ts": "export const b = 1;\n",
    },
    {
      ...CLEAN_BASELINE,
      layerViolations: ["src/editing/c.ts -> src/workspace/b.ts"],
    },
  );

  try {
    assert.deepEqual(evaluate(workspace.root).errors, []);
  } finally {
    workspace.remove();
  }
});

test("the shared, worker and src islands reject value edges across their boundaries", () => {
  const workspace = makeWorkspace({
    "src/config.ts": "export const config = 1;\n",
    "worker/w.ts": 'import { config } from "../src/config.ts";\nexport const w = config;\n',
    "shared/s.ts": 'import { config } from "../src/config.ts";\nexport const s = config;\n',
    "src/canvas/c.ts": 'import { w } from "../../worker/w.ts";\nexport const c = w;\n',
  });

  try {
    const evaluation = evaluate(workspace.root);
    assertFailsWith(evaluation, "worker/w.ts -> src/config.ts");
    assertFailsWith(evaluation, "shared/s.ts -> src/config.ts");
    assertFailsWith(evaluation, "src/canvas/c.ts -> worker/w.ts");
  } finally {
    workspace.remove();
  }
});

test("only session and composition may import the session adapter as a value", () => {
  const workspace = makeWorkspace({
    "src/session/wasm-session.ts": "export const session = 1;\n",
    "src/editing/e.ts":
      'import { session } from "../session/wasm-session.ts";\nexport const e = session;\n',
    "src/canvas/c.ts":
      'import { session } from "../session/wasm-session.ts";\nexport const c = session;\n',
    "src/App.tsx":
      'import { session } from "./session/wasm-session.ts";\nexport const app = session;\n',
    "src/session/other.ts":
      'import { session } from "./wasm-session.ts";\nexport const other = session;\n',
  });

  try {
    const evaluation = evaluate(workspace.root);
    assertFailsWith(evaluation, "src/editing/e.ts -> src/session/wasm-session.ts");
    assertFailsWith(evaluation, "src/canvas/c.ts -> src/session/wasm-session.ts");
    assert.ok(!evaluation.errors.some((error) => error.includes("src/App.tsx")));
    assert.ok(!evaluation.errors.some((error) => error.includes("src/session/other.ts")));
  } finally {
    workspace.remove();
  }
});

test("an import cycle fails", () => {
  const workspace = makeWorkspace({
    "src/canvas/a.ts": 'import { b } from "./b.ts";\nexport const a = b;\n',
    "src/canvas/b.ts": 'import { a } from "./a.ts";\nexport const b = a;\n',
  });

  try {
    assertFailsWith(evaluate(workspace.root), "cycles: src/canvas/a.ts <-> src/canvas/b.ts");
  } finally {
    workspace.remove();
  }
});

test("a PURE_MODULES entry with no file behind it fails", () => {
  const workspace = makeWorkspace({
    "eslint.config.ts":
      'const PURE_MODULES = ["src/canvas/a.ts", "src/canvas/ghost.ts"];\nexport default [];\n',
    "src/canvas/a.ts": "export const a = 1;\n",
  });

  try {
    assertFailsWith(evaluate(workspace.root), "`src/canvas/ghost.ts` does not exist");
  } finally {
    workspace.remove();
  }
});

test("readPureModules rejects an entry that is not a string literal", () => {
  const workspace = makeWorkspace({
    "eslint.config.ts": 'const NAME = "src/canvas/a.ts";\nconst PURE_MODULES = [NAME];\n',
    "src/canvas/a.ts": "export const a = 1;\n",
  });

  try {
    assert.throws(
      () => readPureModules(workspace.root),
      /PURE_MODULES entries must be string literals/u,
    );
  } finally {
    workspace.remove();
  }
});

test("readPureModules reads the list from the config's syntax tree", () => {
  const workspace = makeWorkspace({
    "eslint.config.ts":
      'const OTHER = [];\nconst PURE_MODULES = ["src/canvas/a.ts", "src/canvas/b.ts"];\n',
    "src/canvas/a.ts": "export const a = 1;\n",
  });

  try {
    assert.deepEqual(readPureModules(workspace.root), ["src/canvas/a.ts", "src/canvas/b.ts"]);
  } finally {
    workspace.remove();
  }
});
