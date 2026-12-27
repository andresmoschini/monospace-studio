// Tests for the AST metrics scanner.
//
// Each case builds a throwaway tree, so the assertions describe the syntax the scanner is meant
// to read rather than whatever the repository happens to contain today.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  collectFunctions,
  collectImports,
  collectSourceFiles,
  countHooks,
  parseSource,
  scanFile,
  scanRepository,
} from "./ast-metrics.mjs";

/**
 * Creates a temporary workspace containing the given files.
 *
 * @param {Record<string, string>} files Path to contents, relative to the temporary root.
 * @returns {{root: string, remove: () => void}} The root and a cleanup function.
 */
function makeWorkspace(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ast-metrics-"));
  for (const [relative, contents] of Object.entries(files)) {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, contents);
  }
  return { root, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("classifies value, type-only and mixed imports and counts distinct fan-out", () => {
  const workspace = makeWorkspace({
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export type B = { b: number };\n",
    "src/main.ts": [
      'import { a } from "./a.ts";',
      'import type { B } from "./b.ts";',
      'import { type B as AlsoB } from "./b.ts";',
      'import { a as again } from "./a.ts";',
      'import react from "react";',
      "export const use = a + again;",
      "",
    ].join("\n"),
  });

  try {
    const metrics = scanFile(workspace.root, "src/main.ts");
    const bySpecifier = new Map(metrics.imports.map((edge) => [edge.specifier, edge]));

    assert.equal(bySpecifier.get("./a.ts")?.kind, "value");
    assert.equal(bySpecifier.get("./a.ts")?.resolved, "src/a.ts");
    assert.equal(bySpecifier.get("./b.ts")?.kind, "type");
    assert.equal(bySpecifier.get("react")?.external, true);
    assert.equal(bySpecifier.get("react")?.resolved, null);
    // Two distinct in-tree modules plus `react`: repeated specifiers do not add to fan-out.
    assert.equal(metrics.fanOut, 3);
  } finally {
    workspace.remove();
  }
});

test("marks a mixed default-plus-type import as a value edge", () => {
  const workspace = makeWorkspace({ "src/dep.ts": "export const value = 1;\n" });

  try {
    const source = parseSource(
      "src/x.ts",
      ['import value, { type T } from "./dep.ts";', "export const v = value;", ""].join("\n"),
    );
    const edges = collectImports(workspace.root, "src/x.ts", source);

    assert.equal(edges.length, 1);
    assert.equal(edges[0]?.kind, "value");
    assert.equal(edges[0]?.resolved, "src/dep.ts");
  } finally {
    workspace.remove();
  }
});

test("counts only the hooks the hook budget names", () => {
  const source = parseSource(
    "src/component.tsx",
    [
      "export function Component() {",
      "  const [a, setA] = useState(0);",
      "  const ref = React.useRef(null);",
      "  useEffect(() => {}, []);",
      "  React.useMemo(() => 1, []);",
      "  notAHook();",
      "  React.notAHook();",
      "  return a + ref.current + String(setA);",
      "}",
      "",
    ].join("\n"),
  );

  assert.equal(countHooks(source), 4);
});

test("measures complexity per function and keeps nested functions separate", () => {
  const source = parseSource(
    "src/logic.ts",
    [
      "export function outer(a: number) {",
      "  if (a > 0) {",
      "    return a;",
      "  }",
      "  const nested = (b: number) => (b > 0 && b < 10 ? b : -b);",
      "  return nested(a);",
      "}",
      "",
    ].join("\n"),
  );

  const functions = collectFunctions(source);
  const outer = functions.find((entry) => entry.name === "outer");
  const nested = functions.find((entry) => entry.name === "nested");

  // `outer`: if. `nested`: `&&` and the conditional.
  assert.equal(outer?.complexity, 2);
  assert.equal(nested?.complexity, 3);
});

test("names anonymous functions by container and ordinal, not by line", () => {
  const source = parseSource(
    "src/callbacks.ts",
    [
      "export function container() {",
      "  const first = () => 1;",
      "  const second = () => 2;",
      "  return [first, second];",
      "}",
      "",
      "export const loose = [() => 3].map((fn) => fn());",
      "",
    ].join("\n"),
  );

  const names = collectFunctions(source).map((entry) => entry.name);

  // `first`/`second` are named by their variables; the callback inside `map` is anonymous under
  // the nearest named container.
  assert.ok(names.includes("first"));
  assert.ok(names.includes("second"));
  assert.ok(names.some((name) => name.includes("<anonymous#")));
});

test("collects non-test sources and skips tests, declarations and test support", () => {
  const workspace = makeWorkspace({
    "src/a.ts": "export const a = 1;\n",
    "src/a.test.ts": "export const t = 1;\n",
    "src/types.d.ts": "export type T = 1;\n",
    "src/nested/b.tsx": "export const B = () => null;\n",
    "src/test/support/fake-session.ts": "export const fake = 1;\n",
    "worker/c.ts": "export const c = 1;\n",
    "tools/ignored.ts": "export const ignored = 1;\n",
  });

  try {
    const files = collectSourceFiles(workspace.root);
    assert.deepEqual(files, ["src/a.ts", "src/nested/b.tsx", "worker/c.ts"]);

    const metrics = scanRepository(workspace.root);
    assert.deepEqual(
      metrics.map((entry) => entry.path),
      files,
    );
  } finally {
    workspace.remove();
  }
});

test("treats an empty import and a type-only re-export as the edges they are", () => {
  const workspace = makeWorkspace({
    "src/side-effect.ts": "export const side = 1;\n",
    "src/types.ts": "export type T = { t: number };\n",
  });

  try {
    const source = parseSource(
      "src/x.ts",
      ['import {} from "./side-effect.ts";', 'export { type T } from "./types.ts";', ""].join("\n"),
    );
    const edges = collectImports(workspace.root, "src/x.ts", source);
    const bySpecifier = new Map(edges.map((edge) => [edge.specifier, edge]));

    // `import {}` still runs the module, so it is a value edge; a named list of `type` specifiers
    // erases, so the re-export is a type edge.
    assert.equal(bySpecifier.get("./side-effect.ts")?.kind, "value");
    assert.equal(bySpecifier.get("./types.ts")?.kind, "type");
  } finally {
    workspace.remove();
  }
});

test("names a useCallback and useMemo value after the variable it is assigned to", () => {
  const source = parseSource(
    "src/component.tsx",
    [
      "export function Component() {",
      "  const renderWindow = useCallback(() => 1, []);",
      "  const settle = React.useMemo(() => 2, []);",
      "  return [renderWindow, settle];",
      "}",
      "",
    ].join("\n"),
  );

  const names = collectFunctions(source).map((entry) => entry.name);

  assert.ok(names.includes("renderWindow"), `expected renderWindow in ${names.join(", ")}`);
  assert.ok(names.includes("settle"), `expected settle in ${names.join(", ")}`);
});

test("disambiguates functions that share a declared name in one file", () => {
  const source = parseSource(
    "src/dupes.ts",
    [
      "export class A {",
      "  constructor() {}",
      "}",
      "export class B {",
      "  constructor() {}",
      "}",
      "",
    ].join("\n"),
  );

  const names = collectFunctions(source).map((entry) => entry.name);

  assert.deepEqual(names, ["constructor", "constructor#2"]);
});

test("reports a 1-indexed line and 0-indexed column span for every function", () => {
  const source = parseSource("src/span.ts", "export const f = () => 1;\n");

  const [fn] = collectFunctions(source);

  assert.equal(fn?.startLine, 1);
  assert.equal(fn?.endLine, 1);
  assert.equal(fn?.startColumn, 17);
  assert.equal(fn?.endColumn, 24);
});
