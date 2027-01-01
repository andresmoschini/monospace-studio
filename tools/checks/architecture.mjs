// The structural radar: what the tree looks like today, and whether it got worse.
//
// Four questions, asked of the syntax tree rather than of a reviewer's memory:
//
// 1. Does the import graph point one way? A module may import a module in its own layer or a lower
//    one, never a higher one, and type-only edges carry no runtime dependency so they are exempt.
// 2. Are there import cycles? A cycle is a design knot no amount of naming hides.
// 3. Do the files named in `PURE_MODULES` exist? ESLint silently ignores a glob that matches
//    nothing, so a phantom entry is a purity rule that enforces nothing.
// 4. Does the debt shrink? Functions over the complexity budget, files over the fan-out and hook
//    budgets, and layer inversions are listed in `tools/architecture-baseline.json`. Exceeding an
//    entry fails as a regression; coming *under* it fails as a stale entry, because the ratchet
//    only turns one way.
//
// This module needs the TypeScript compiler, so it lives under `tools/checks/` and runs only from
// a gate step that declares `needsNodeTooling`. `tools/gate.mjs` and `tools/lib/` stay on
// `node:` built-ins.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

import { parseSource, scanRepository, toPosix, workspaceRoot } from "./ast-metrics.mjs";

/** The file the ratchet records live in, relative to the workspace root. */
export const BASELINE_FILE = "tools/architecture-baseline.json";

/**
 * The layer each measured source belongs to, as an ordered rank. Within `src/`, a module may
 * import its own rank or a lower one; a value import of a higher rank is an inversion. The other
 * two layers are islands enforced by name, not by rank: `shared/` imports only `shared/`, and
 * `worker/` imports only `worker/` and `shared/`, so neither may reach into `src/`. No `src/`
 * layer may import `worker/` at all.
 *
 * @type {readonly {pattern: RegExp, rank: number, layer: string}[]}
 */
export const LAYERS = [
  { pattern: /^shared\//u, rank: 0, layer: "shared" },
  { pattern: /^src\/config\.ts$/u, rank: 0, layer: "foundation" },
  { pattern: /^src\/drawing\.ts$/u, rank: 0, layer: "foundation" },
  { pattern: /^src\/shortcuts\.ts$/u, rank: 0, layer: "foundation" },
  {
    pattern: /^src\/(about|session|canvas|editing|generation|ui|share)\//u,
    rank: 1,
    layer: "feature",
  },
  { pattern: /^worker\//u, rank: 1, layer: "worker" },
  { pattern: /^src\/workspace\//u, rank: 2, layer: "workspace" },
  { pattern: /^src\/(App|main)\.tsx?$/u, rank: 3, layer: "composition" },
];

/**
 * @typedef {import("./ast-metrics.mjs").FileMetrics} FileMetrics
 * @typedef {{cyclomaticComplexity: number, fanOut: number, hooks: number}} Thresholds
 * @typedef {{thresholds: Thresholds, complexity: Record<string, number>,
 *   fanOut: Record<string, number>, hooks: Record<string, number>,
 *   layerViolations: string[]}} Baseline
 * @typedef {{ok: boolean, errors: string[], files: number, functions: number,
 *   violations: string[]}} Evaluation
 */

/**
 * The layer a measured path belongs to.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {{rank: number, layer: string} | null} Its layer, or `null` when no rule claims it.
 */
export function classify(relativePath) {
  for (const rule of LAYERS) {
    if (rule.pattern.test(relativePath)) {
      return { rank: rule.rank, layer: rule.layer };
    }
  }
  return null;
}

/**
 * The `PURE_MODULES` list as `eslint.config.ts` holds it, read from the syntax tree rather than
 * from a second copy that could disagree with it.
 *
 * @param {string} root Workspace root.
 * @returns {string[]} The listed paths.
 */
export function readPureModules(root) {
  const file = path.join(root, "eslint.config.ts");
  const sourceFile = parseSource("eslint.config.ts", fs.readFileSync(file, "utf8"));
  /** @type {string[] | null} */
  let found = null;

  /**
   * @param {ts.Node} node Current node.
   * @returns {void}
   */
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (
        node.name.text === "PURE_MODULES" &&
        node.initializer !== undefined &&
        ts.isArrayLiteralExpression(node.initializer)
      ) {
        /** @type {string[]} */
        const paths = [];
        for (const element of node.initializer.elements) {
          if (!ts.isStringLiteral(element)) {
            throw new Error("PURE_MODULES entries must be string literals");
          }
          paths.push(element.text);
        }
        found = paths;
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  if (found === null) {
    throw new Error("eslint.config.ts declares no PURE_MODULES array");
  }
  return found;
}

/** The session adapter that only `session/` and the composition layer may import as a value. */
export const WASM_SESSION = "src/session/wasm-session.ts";

/**
 * Whether an island rule forbids a value edge, independent of the rank ordering.
 *
 * @param {string} sourceLayer The importing file's layer.
 * @param {string} targetLayer The imported file's layer.
 * @returns {boolean} Whether the edge crosses an island boundary.
 */
function crossesIsland(sourceLayer, targetLayer) {
  if (sourceLayer === "shared") {
    return targetLayer !== "shared";
  }
  if (sourceLayer === "worker") {
    return targetLayer !== "worker" && targetLayer !== "shared";
  }
  return targetLayer === "worker";
}

/**
 * Every value import that points at a higher layer than the file it is written in, crosses an
 * island boundary, or imports the session adapter outside `session/` and the composition layer
 * (`src/App.tsx`, `src/main.tsx`).
 *
 * Type-only edges are skipped: a type erases, so it creates no runtime dependency and no cycle
 * hazard. Targets outside the measured sources (a CSS file, a package) are skipped too.
 *
 * @param {FileMetrics[]} metrics Measured files.
 * @returns {string[]} Sorted `source -> target` pairs, one per inversion.
 */
export function layerViolations(metrics) {
  const measured = new Set(metrics.map((file) => file.path));
  /** @type {Set<string>} */
  const violations = new Set();

  for (const file of metrics) {
    const source = classify(file.path);
    if (source === null) {
      continue;
    }
    for (const edge of file.imports) {
      if (edge.kind !== "value" || edge.resolved === null || !measured.has(edge.resolved)) {
        continue;
      }
      const target = classify(edge.resolved);
      if (target === null) {
        continue;
      }
      const adapterImport =
        edge.resolved === WASM_SESSION &&
        !file.path.startsWith("src/session/") &&
        source.layer !== "composition";
      if (target.rank > source.rank || crossesIsland(source.layer, target.layer) || adapterImport) {
        violations.add(`${file.path} -> ${edge.resolved}`);
      }
    }
  }

  return [...violations].sort();
}

/**
 * The import cycles in the value graph, each reported once as its strongly connected component.
 *
 * @param {FileMetrics[]} metrics Measured files.
 * @returns {string[]} Sorted component descriptions.
 */
export function findCycles(metrics) {
  /** @type {Map<string, string[]>} */
  const graph = new Map();
  for (const file of metrics) {
    graph.set(
      file.path,
      file.imports
        .filter((edge) => edge.kind === "value" && edge.resolved !== null)
        .map((edge) => /** @type {string} */ (edge.resolved)),
    );
  }

  /** @type {Map<string, number>} */
  const indices = new Map();
  /** @type {Map<string, number>} */
  const lowLinks = new Map();
  /** @type {string[]} */
  const stack = [];
  /** @type {Set<string>} */
  const onStack = new Set();
  /** @type {string[][]} */
  const components = [];
  let nextIndex = 0;

  /**
   * @param {string} vertex Node to visit.
   * @returns {void}
   */
  const strongConnect = (vertex) => {
    indices.set(vertex, nextIndex);
    lowLinks.set(vertex, nextIndex);
    nextIndex += 1;
    stack.push(vertex);
    onStack.add(vertex);

    for (const neighbor of graph.get(vertex) ?? []) {
      if (!graph.has(neighbor)) {
        continue;
      }
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        lowLinks.set(vertex, Math.min(lowLinks.get(vertex) ?? 0, lowLinks.get(neighbor) ?? 0));
      } else if (onStack.has(neighbor)) {
        lowLinks.set(vertex, Math.min(lowLinks.get(vertex) ?? 0, indices.get(neighbor) ?? 0));
      }
    }

    if (lowLinks.get(vertex) === indices.get(vertex)) {
      /** @type {string[]} */
      const component = [];
      for (;;) {
        const member = stack.pop();
        if (member === undefined) {
          break;
        }
        onStack.delete(member);
        component.push(member);
        if (member === vertex) {
          break;
        }
      }
      const selfLoop = (graph.get(vertex) ?? []).includes(vertex);
      if (component.length > 1 || selfLoop) {
        components.push(component.sort());
      }
    }
  };

  for (const vertex of graph.keys()) {
    if (!indices.has(vertex)) {
      strongConnect(vertex);
    }
  }

  return components.map((component) => component.join(" <-> ")).sort();
}

/**
 * Reads and validates the baseline file.
 *
 * @param {string} root Workspace root.
 * @returns {Baseline} The parsed baseline.
 */
export function readBaseline(root) {
  const file = path.join(root, BASELINE_FILE);
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`${BASELINE_FILE} is not a JSON object`);
  }
  return /** @type {Baseline} */ (parsed);
}

/**
 * Applies the bidirectional ratchet to one measurement table.
 *
 * @param {string} label What the table measures, for the message.
 * @param {Record<string, number>} actual Measured values, by key.
 * @param {Record<string, number>} ceiling Values recorded in the baseline, by key.
 * @param {(value: number) => boolean} over Whether a value breaks the budget.
 * @returns {string[]} One message per regression, stale entry or missing entry.
 */
function ratchet(label, actual, ceiling, over) {
  /** @type {string[]} */
  const errors = [];

  for (const [key, value] of Object.entries(actual)) {
    if (!over(value)) {
      continue;
    }
    const allowed = ceiling[key];
    if (allowed === undefined) {
      errors.push(`${label}: \`${key}\` is ${String(value)} and has no baseline entry`);
    } else if (value > allowed) {
      errors.push(`${label}: \`${key}\` rose from ${String(allowed)} to ${String(value)}`);
    }
  }

  for (const [key, allowed] of Object.entries(ceiling)) {
    const value = actual[key];
    if (value === undefined) {
      errors.push(`${label}: baseline names \`${key}\`, which no longer exists`);
    } else if (!over(value)) {
      // At or under the budget the entry enforces nothing, whether it sits at the threshold or
      // below it, so keeping it would hide the next regression behind a stale ceiling.
      errors.push(
        `${label}: \`${key}\` is now ${String(value)}, within the budget — remove its ` +
          `${String(allowed)} baseline entry`,
      );
    } else if (value < allowed) {
      errors.push(
        `${label}: \`${key}\` is now ${String(value)}, below its ${String(allowed)} baseline — ` +
          "lower the baseline",
      );
    }
  }

  return errors;
}

/**
 * Measures the tree and answers whether it still fits the baseline.
 *
 * @param {string} root Workspace root.
 * @param {Baseline} [baseline] Already-read baseline, when the caller has one.
 * @returns {Evaluation} The verdict, every failure, and the counts behind it.
 */
export function evaluate(root, baseline = readBaseline(root)) {
  const metrics = scanRepository(root);
  const { thresholds } = baseline;
  /** @type {string[]} */
  const errors = [];

  for (const file of metrics) {
    if (classify(file.path) === null) {
      errors.push(`layers: \`${file.path}\` belongs to no layer`);
    }
  }

  const realRoot = fs.realpathSync.native(root);
  for (const pureModule of readPureModules(root)) {
    const absolute = path.join(root, pureModule);
    if (!fs.existsSync(absolute)) {
      errors.push(`PURE_MODULES: \`${pureModule}\` does not exist`);
      continue;
    }
    // `fs.existsSync` is case-insensitive on Windows, so a mistyped capital would pass locally
    // and break ESLint's globs on Linux. Compare the canonical on-disk path instead.
    const canonical = toPosix(path.relative(realRoot, fs.realpathSync.native(absolute)));
    if (canonical !== pureModule) {
      errors.push(
        `PURE_MODULES: \`${pureModule}\` does not match the file on disk (\`${canonical}\`)`,
      );
    }
  }

  for (const cycle of findCycles(metrics)) {
    errors.push(`cycles: ${cycle}`);
  }

  const violations = layerViolations(metrics);
  for (const violation of violations) {
    if (!baseline.layerViolations.includes(violation)) {
      errors.push(`layers: \`${violation}\` inverts a dependency and has no baseline entry`);
    }
  }
  for (const recorded of baseline.layerViolations) {
    if (!violations.includes(recorded)) {
      errors.push(`layers: baseline records \`${recorded}\`, which no longer exists — remove it`);
    }
  }

  // Every measurement is recorded, not only the ones over budget: the stale-entry half of the
  // ratchet has to compare a recorded number against what the code measures now, including when
  // that number has fallen under the budget entirely.
  /** @type {Record<string, number>} */
  const complexity = {};
  let functions = 0;
  for (const file of metrics) {
    for (const fn of file.functions) {
      functions += 1;
      complexity[`${file.path}::${fn.name}`] = fn.complexity;
    }
  }

  /** @type {Record<string, number>} */
  const fanOut = {};
  for (const file of metrics) {
    fanOut[file.path] = file.fanOut;
  }

  /** @type {Record<string, number>} */
  const hooks = {};
  for (const file of metrics) {
    hooks[file.path] = file.hooks;
  }

  errors.push(
    ...ratchet(
      "complexity",
      complexity,
      baseline.complexity,
      (value) => value > thresholds.cyclomaticComplexity,
    ),
    ...ratchet("fan-out", fanOut, baseline.fanOut, (value) => value > thresholds.fanOut),
    ...ratchet("hooks", hooks, baseline.hooks, (value) => value > thresholds.hooks),
  );

  return {
    ok: errors.length === 0,
    errors,
    files: metrics.length,
    functions,
    violations,
  };
}

/**
 * Prints the verdict, or the summary as JSON.
 *
 * @param {Evaluation} evaluation What was measured.
 * @param {Baseline} baseline The thresholds in force.
 * @param {{json: boolean}} options Output mode.
 * @returns {void}
 */
export function report(evaluation, baseline, options) {
  if (options.json) {
    console.log(JSON.stringify({ ...evaluation, thresholds: baseline.thresholds }, null, 2));
    return;
  }

  const { thresholds } = baseline;
  console.log(
    `architecture: ${String(evaluation.files)} files, ${String(evaluation.functions)} functions, ` +
      `budgets CC <= ${String(thresholds.cyclomaticComplexity)}, ` +
      `fan-out <= ${String(thresholds.fanOut)}, hooks <= ${String(thresholds.hooks)}`,
  );

  for (const error of evaluation.errors) {
    console.error(`  x ${error}`);
  }

  if (evaluation.ok) {
    console.log("architecture: no regressions and no stale baseline entries");
  } else {
    console.error(`architecture: ${String(evaluation.errors.length)} problem(s)`);
  }
}

/** Runs the check as a program. */
function main() {
  const json = process.argv.includes("--json");
  const root = workspaceRoot();

  try {
    const baseline = readBaseline(root);
    const evaluation = evaluate(root, baseline);
    report(evaluation, baseline, { json });
    process.exitCode = evaluation.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`architecture: ${message}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
