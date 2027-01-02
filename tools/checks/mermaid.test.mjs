// Unit and integration tests for `tools/checks/mermaid.mjs`.
//
// Pure parsing and graph-comparison tests run without invoking Mermaid so the suite stays fast;
// dedicated parser tests exercise the real `mermaid@13.0.0` + `jsdom` shim once per process.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  checkBlockHygiene,
  checkModuleGraph,
  evaluate,
  extractMermaidBlocks,
  isModuleDependencyFlowchart,
  loadMermaidParser,
  parseFlowchart,
} from "./mermaid.mjs";

/**
 * Builds a minimal temporary workspace with the given files.
 *
 * @param {import("node:test").TestContext} t Test context for cleanup.
 * @param {Record<string, string>} files Map of relative paths to file contents.
 * @returns {string} Absolute path to the temporary root.
 */
function makeFixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "monospace-mermaid-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const [relativePath, content] of Object.entries(files)) {
    const absolute = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf8");
  }
  return root;
}

/**
 * Creates a fake `MermaidParser` for pure tests that do not need the real Mermaid grammar.
 *
 * @returns {import("./mermaid.mjs").MermaidParser} No-op parser.
 */
function noopParser() {
  return {
    parse() {
      return Promise.resolve({ diagramType: "flowchart-v2" });
    },
    close() {},
  };
}

test("extractMermaidBlocks finds fenced blocks, skips nested examples, and rejects unclosed fences", () => {
  const markdown = [
    "# Doc",
    "",
    "```mermaid",
    "flowchart TD",
    '  A["Alpha"] --> B["Beta"]',
    "```",
    "",
    "````markdown",
    "```mermaid",
    "flowchart TD",
    "  NotLive --> Example",
    "```",
    "````",
    "",
    "```mermaid",
    "sequenceDiagram",
    "  User->>App: click",
    "```",
  ].join("\n");

  const { blocks, errors } = extractMermaidBlocks("docs/sample.md", markdown);
  assert.deepEqual(errors, []);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]?.line, 3);
  assert.match(blocks[0]?.code ?? "", /Alpha/u);
  assert.equal(blocks[1]?.line, 15);
  assert.match(blocks[1]?.code ?? "", /sequenceDiagram/u);

  const unclosed = extractMermaidBlocks(
    "docs/broken.md",
    "# Broken\n\n```mermaid\nflowchart TD\n  A --> B\n",
  );
  assert.equal(unclosed.blocks.length, 0);
  assert.deepEqual(unclosed.errors, ["docs/broken.md:3: unclosed mermaid code fence"]);
});

test("parseFlowchart handles shapes, chains, edge labels, subgraphs, and comments", () => {
  const diagram = [
    "flowchart TD",
    "  %% top-level comment",
    '  subgraph Group["My Group"]',
    '    A["src/main.tsx"] --> B["src/App.tsx"] -.->|"type only"| C{"decision { ok }"}',
    '    D(["pill"]) -- "inline" --> E(("circle"))',
    "  end",
    "  F --> G",
    "  classDef muted fill:#eee",
    "  class A muted",
  ].join("\n");

  const parsed = parseFlowchart(diagram);
  assert.ok(parsed);
  assert.equal(parsed.nodes.get("A"), "src/main.tsx");
  assert.equal(parsed.nodes.get("B"), "src/App.tsx");
  assert.equal(parsed.nodes.get("C"), "decision { ok }");
  assert.equal(parsed.nodes.get("D"), "pill");
  assert.equal(parsed.nodes.get("E"), "circle");
  assert.equal(parsed.nodes.has("F"), false);
  assert.equal(parsed.nodes.has("G"), false);
  assert.ok(parsed.subgraphIds.has("Group"));
  assert.deepEqual(parsed.edges, [
    { source: "A", target: "B", kind: "value", label: null },
    { source: "B", target: "C", kind: "type", label: "type only" },
    { source: "D", target: "E", kind: "value", label: "inline" },
    { source: "F", target: "G", kind: "value", label: null },
  ]);

  assert.equal(parseFlowchart("sequenceDiagram\n  User->>App: hi"), null);
});

test("parseFlowchart preserves intermediate nodes on chained dotted edges and quoted dotted labels", (t) => {
  const chained = parseFlowchart(
    [
      "flowchart TD",
      '  A["Alpha"] -.-> B["Beta"] -.-> C["Gamma"]',
      '  D["Delta"] -.- E["Epsilon"] -.-> F["Zeta"]',
      '  G["Eta"] -. "v1.0" .-> H["Theta"]',
    ].join("\n"),
  );
  assert.ok(chained);
  assert.equal(chained.nodes.get("B"), "Beta");
  assert.equal(chained.nodes.get("E"), "Epsilon");
  assert.deepEqual(chained.edges, [
    { source: "A", target: "B", kind: "type", label: null },
    { source: "B", target: "C", kind: "type", label: null },
    { source: "D", target: "E", kind: "other", label: null },
    { source: "E", target: "F", kind: "type", label: null },
    { source: "G", target: "H", kind: "type", label: "v1.0" },
  ]);

  const root = makeFixture(t, {});
  const realRoot = fs.realpathSync.native(root);
  const unlabeledChain = {
    path: "docs/chained.md",
    line: 4,
    code: 'flowchart TD\n  A["Alpha"] -.-> B -.-> C["Gamma"]',
  };
  const parsedUnlabeled = parseFlowchart(unlabeledChain.code);
  assert.ok(parsedUnlabeled);
  assert.ok(parsedUnlabeled.referencedNodes.has("B"));
  assert.deepEqual(checkBlockHygiene(unlabeledChain, parsedUnlabeled, root, realRoot), [
    "docs/chained.md:4: node `B` has no label",
  ]);
});

test("parseFlowchart matches directives case-sensitively and keeps capitalized keyword node IDs", (t) => {
  const code = [
    "flowchart TD",
    "  accTitle: Case sensitivity test",
    "  accDescr: Ensures capitalized keyword node IDs are parsed",
    "  direction LR",
    '  subgraph Panel["Panel"]',
    '    Style["src/style.ts"] --> App["src/App.tsx"]',
    '    Click["Click"] --> UnlabeledTarget',
    '    Class["Class"] --> Direction["Direction"]',
    '    End["End"] --> Subgraph["Subgraph"]',
    "  end",
    "  classDef muted fill:#eee",
    "  class App muted",
    "  style Style fill:#fff",
    "  linkStyle 0 stroke:#333",
    '  click App "https://example.com"',
  ].join("\n");

  const parsed = parseFlowchart(code);
  assert.ok(parsed);
  assert.ok(parsed.subgraphIds.has("Panel"));
  assert.equal(parsed.nodes.get("Style"), "src/style.ts");
  assert.equal(parsed.nodes.get("Click"), "Click");
  assert.equal(parsed.nodes.get("Class"), "Class");
  assert.equal(parsed.nodes.get("Direction"), "Direction");
  assert.equal(parsed.nodes.get("End"), "End");
  assert.equal(parsed.nodes.get("Subgraph"), "Subgraph");
  assert.equal(parsed.referencedNodes.has("UnlabeledTarget"), true);
  assert.deepEqual(parsed.edges, [
    { source: "Style", target: "App", kind: "value", label: null },
    { source: "Click", target: "UnlabeledTarget", kind: "value", label: null },
    { source: "Class", target: "Direction", kind: "value", label: null },
    { source: "End", target: "Subgraph", kind: "value", label: null },
  ]);

  const root = makeFixture(t, {
    "src/style.ts": "export {};\n",
    "src/App.tsx": "export {};\n",
  });
  const realRoot = fs.realpathSync.native(root);
  assert.deepEqual(
    checkBlockHygiene({ path: "docs/keywords.md", line: 2, code }, parsed, root, realRoot),
    ["docs/keywords.md:2: node `UnlabeledTarget` has no label"],
  );
});

test("checkBlockHygiene reports unlabeled nodes and nonexistent local file paths", (t) => {
  const root = makeFixture(t, {
    "src/main.tsx": "export {};\n",
    "src/index.css": "body {}\n",
  });
  const realRoot = fs.realpathSync.native(root);

  const block = {
    path: "docs/architecture.md",
    line: 10,
    code: [
      "flowchart TD",
      '  Main["src/main.tsx"] --> Missing["src/does-not-exist.ts"]',
      '  Main --> Css["src/index.css"]',
      "  Main --> ResizeShape",
    ].join("\n"),
  };

  const flowchart = parseFlowchart(block.code);
  assert.ok(flowchart);
  const errors = checkBlockHygiene(block, flowchart, root, realRoot);

  assert.deepEqual(errors, [
    "docs/architecture.md:10: node `ResizeShape` has no label",
    "docs/architecture.md:10: diagram names `src/does-not-exist.ts`, which does not exist",
  ]);
});

test("checkModuleGraph enforces 1:1 modules, value/type edges, and HTTP/non-TS exemptions", (t) => {
  const root = makeFixture(t, {
    "src/main.tsx": 'import "./index.css";\nimport { App } from "./App.tsx";\nvoid App;\n',
    "src/index.css": "body {}\n",
    "src/App.tsx":
      'import { helper } from "./helper.ts";\nimport type { HelperType } from "./helper.ts";\nimport type { Contract } from "../shared/contract.ts";\nexport type { HelperType, Contract };\nexport const App = () => helper();\n',
    "src/helper.ts": "export type HelperType = string;\nexport const helper = () => 1;\n",
    "src/extra.test.ts": "export {};\n",
    "shared/contract.ts": "export type Contract = { ok: boolean };\n",
    "worker/index.ts":
      'import type { Contract } from "../shared/contract.ts";\nexport type { Contract };\n',
  });

  /** @type {import("./ast-metrics.mjs").FileMetrics[]} */
  const metrics = [
    {
      path: "shared/contract.ts",
      imports: [],
      fanOut: 0,
      hooks: 0,
      functions: [],
    },
    {
      path: "src/App.tsx",
      imports: [
        { specifier: "./helper.ts", resolved: "src/helper.ts", external: false, kind: "value" },
        { specifier: "./helper.ts", resolved: "src/helper.ts", external: false, kind: "type" },
        {
          specifier: "../shared/contract.ts",
          resolved: "shared/contract.ts",
          external: false,
          kind: "type",
        },
        { specifier: "monospace-wasm", resolved: null, external: true, kind: "value" },
      ],
      fanOut: 2,
      hooks: 0,
      functions: [],
    },
    {
      path: "src/helper.ts",
      imports: [],
      fanOut: 0,
      hooks: 0,
      functions: [],
    },
    {
      path: "src/main.tsx",
      imports: [
        { specifier: "./index.css", resolved: "src/index.css", external: false, kind: "value" },
        { specifier: "./App.tsx", resolved: "src/App.tsx", external: false, kind: "value" },
      ],
      fanOut: 2,
      hooks: 0,
      functions: [],
    },
    {
      path: "worker/index.ts",
      imports: [
        {
          specifier: "../shared/contract.ts",
          resolved: "shared/contract.ts",
          external: false,
          kind: "type",
        },
      ],
      fanOut: 1,
      hooks: 0,
      functions: [],
    },
  ];

  // Valid 1:1 diagram: value dominates type on App -> Helper, non-TS nodes & HTTP edge exempt.
  const validCode = [
    "flowchart TD",
    '  Main["src/main.tsx"] --> App["src/App.tsx"]',
    '  Main --> Css["src/index.css"]',
    '  App --> Helper["src/helper.ts<br/>value + type merged"]',
    '  App -.-> Contract["shared/contract.ts"]',
    '  App --> Wasm["monospace-wasm 0.2.0"]',
    '  App -->|"POST /api/generate"| Worker["worker/index.ts"]',
    "  Worker -.-> Contract",
  ].join("\n");
  const validFlowchart = parseFlowchart(validCode);
  assert.ok(validFlowchart);
  assert.equal(isModuleDependencyFlowchart(validFlowchart), true);
  assert.deepEqual(
    checkModuleGraph(
      { path: "docs/architecture.md", line: 1, code: validCode },
      validFlowchart,
      metrics,
      root,
    ),
    [],
  );

  // Broken diagram: missing module, extra non-measured module, wildcard node, inverted edge
  // kinds, missing edge, and unlabeled cross-island edge.
  const brokenCode = [
    "flowchart TD",
    '  Main["src/main.tsx"] --> App["src/App.tsx"]',
    '  App -.-> Helper["src/helper.ts"]',
    '  App --> Wildcard["src/workspace/*"]',
    '  App --> ExtraTest["src/extra.test.ts"]',
    '  Helper --> Worker["worker/index.ts"]',
  ].join("\n");
  const brokenFlowchart = parseFlowchart(brokenCode);
  assert.ok(brokenFlowchart);
  const brokenErrors = checkModuleGraph(
    { path: "docs/architecture.md", line: 5, code: brokenCode },
    brokenFlowchart,
    metrics,
    root,
  );

  assert.deepEqual(brokenErrors, [
    "docs/architecture.md:5: node `Wildcard` uses wildcard `src/workspace/*`; list each module individually",
    "docs/architecture.md:5: node `ExtraTest` names `src/extra.test.ts`, which is not a measured production module",
    "docs/architecture.md:5: module `shared/contract.ts` is missing from the dependency diagram",
    "docs/architecture.md:5: missing type import edge `src/App.tsx` -.-> `shared/contract.ts`",
    "docs/architecture.md:5: edge `src/App.tsx` -> `src/helper.ts` is drawn as type (`-.->`), expected value (`-->`)",
    "docs/architecture.md:5: missing type import edge `worker/index.ts` -.-> `shared/contract.ts`",
    "docs/architecture.md:5: diagram edge `src/helper.ts` --> `worker/index.ts` is not an import",
  ]);

  // Type-only edge mistakenly drawn as a solid value arrow.
  const invertedTypeCode = [
    "flowchart TD",
    '  Main["src/main.tsx"] --> App["src/App.tsx"]',
    '  App --> Helper["src/helper.ts"]',
    '  App --> Contract["shared/contract.ts"]',
    '  Worker["worker/index.ts"] -.-> Contract',
  ].join("\n");
  const invertedTypeFlowchart = parseFlowchart(invertedTypeCode);
  assert.ok(invertedTypeFlowchart);
  assert.deepEqual(
    checkModuleGraph(
      { path: "docs/architecture.md", line: 20, code: invertedTypeCode },
      invertedTypeFlowchart,
      metrics,
      root,
    ),
    [
      "docs/architecture.md:20: edge `src/App.tsx` -> `shared/contract.ts` is drawn as value (`-->`), expected type (`-.->`)",
    ],
  );

  // Prefix-less wildcards, arbitrary non-exempt nodes, and dashed HTTP edges must be rejected;
  // nonexistent local file paths are skipped here so checkBlockHygiene reports them once.
  const nonExemptCode = [
    "flowchart TD",
    '  Main["src/main.tsx"] --> App["src/App.tsx"]',
    '  App --> Helper["src/helper.ts"]',
    '  App -.-> Contract["shared/contract.ts"]',
    '  App --> BareWildcard["workspace/*"]',
    '  App --> Stale["canvas/camera.ts"]',
    '  App --> Dir["src/workspace"]',
    '  App --> Bogus["anything"]',
    '  App --> MissingLocal["src/missing.ts"]',
    '  App -.->|"POST /api/generate"| Worker["worker/index.ts"]',
    "  Worker -.-> Contract",
  ].join("\n");
  const nonExemptFlowchart = parseFlowchart(nonExemptCode);
  assert.ok(nonExemptFlowchart);
  assert.deepEqual(
    checkModuleGraph(
      { path: "docs/architecture.md", line: 30, code: nonExemptCode },
      nonExemptFlowchart,
      metrics,
      root,
    ),
    [
      "docs/architecture.md:30: node `BareWildcard` uses wildcard `workspace/*`; list each module individually",
      "docs/architecture.md:30: node `Stale` names `canvas/camera.ts`, which is not a measured production module",
      "docs/architecture.md:30: node `Dir` names `src/workspace`, which is not a measured production module",
      "docs/architecture.md:30: node `Bogus` names `anything`, which is not a measured production module",
      "docs/architecture.md:30: diagram edge `src/App.tsx` -.-> `worker/index.ts` is not an import",
    ],
  );
});

test("evaluate reports missing module dependency diagram when no flowchart declares src/main.tsx", async (t) => {
  const root = makeFixture(t, {
    "src/main.tsx": "export {};\n",
    "docs/only-sequence.md": "```mermaid\nsequenceDiagram\n  User->>App: hi\n```\n",
  });

  const result = await evaluate(root, {
    files: ["docs/only-sequence.md"],
    parser: noopParser(),
  });

  assert.equal(result.ok, false);
  assert.equal(result.blocks, 1);
  assert.deepEqual(result.errors, [
    "no module dependency diagram found (expected a flowchart declaring `src/main.tsx`)",
  ]);
});

test("real Mermaid 13 parser accepts valid diagrams and rejects syntax errors", async (t) => {
  const parser = await loadMermaidParser();
  const valid = await parser.parse('flowchart TD\n  A["Hello"] --> B["World"]');
  assert.match(valid.diagramType, /^flowchart/u);

  const root = makeFixture(t, {
    "src/main.tsx": "export {};\n",
    "docs/bad.md": [
      "# Bad Mermaid",
      "",
      "```mermaid",
      "flowchart TD",
      '  Main["src/main.tsx"]',
      "```",
      "",
      "```mermaid",
      "sequenceDiagram",
      '  A->>B: broken; "unterminated',
      "  %%% invalid >>>",
      "```",
    ].join("\n"),
  });

  const result = await evaluate(root, {
    files: ["docs/bad.md"],
    parser,
  });

  assert.equal(result.ok, false);
  assert.equal(result.blocks, 2);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0] ?? "", /^docs\/bad\.md:8:/u);
});
