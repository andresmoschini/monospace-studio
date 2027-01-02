// Mermaid diagram verification: real parser syntax, reference freshness, and 1:1 module parity.
//
// Three questions, asked of every tracked Markdown file rather than of a reviewer's eye:
//
// 1. Does every fenced `mermaid` block close cleanly and parse under the real Mermaid 13 grammar?
//    Running `mermaid.parse` over a minimal `jsdom` window in Node catches the exact syntax errors
//    GitHub would refuse to render, without launching a headless browser.
// 2. Does every flowchart label its nodes and name real files on disk? An unlabeled node renders a
//    raw identifier instead of a title, and a stale path under `src/`, `shared/`, or `worker/`
//    points at a file that was moved or deleted.
// 3. Does the module dependency flowchart in `docs/architecture.md` (the flowchart declaring
//    `src/main.tsx`) match the TypeScript syntax tree 1:1? It reuses `scanRepository` from
//    `tools/checks/ast-metrics.mjs` so measured modules, solid value edges (`-->`), and dashed
//    type-only edges (`-.->`) stay aligned with the code.
//
// Design notes:
// - This script imports `mermaid`, `jsdom`, and `typescript` (via `ast-metrics.mjs`), so it lives
//   under `tools/checks/` and runs from a gate step with `needsNodeTooling: true`.
// - The `jsdom` global shim and dynamic `import("mermaid")` are initialized lazily inside
//   `loadMermaidParser()` so importing this module in unit tests has no top-level side effects.
// - Non-TS nodes are explicitly narrowed to non-source local assets and external packages actually
//   imported by measured modules (`src/index.css`, `monospace-wasm 0.2.0`), and the cross-island
//   HTTP edge (`src/` -> `worker/` labeled with an HTTP `/api/...` route) must use a solid `-->`
//   arrow while local paths are still checked on disk.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { JSDOM } from "jsdom";

import { isEntryPoint } from "../lib/entry-point.mjs";
import { cleanGitEnv, errorMessage } from "../lib/process.mjs";
import { scanRepository, toPosix, workspaceRoot } from "./ast-metrics.mjs";

/**
 * @typedef {import("./ast-metrics.mjs").FileMetrics} FileMetrics
 * @typedef {{path: string, line: number, code: string}} MermaidBlock
 * @typedef {"value" | "type" | "other"} DiagramEdgeKind
 * @typedef {{source: string, target: string, kind: DiagramEdgeKind, label: string | null}}
 *   FlowchartEdge
 * @typedef {{nodes: Map<string, string>, referencedNodes: Set<string>, subgraphIds: Set<string>,
 *   edges: FlowchartEdge[]}} ParsedFlowchart
 * @typedef {{parse: (code: string) => Promise<{diagramType: string}>, close: () => void}}
 *   MermaidParser
 * @typedef {{ok: boolean, errors: string[], files: number, blocks: number}} Evaluation
 */

/** Entry-point module path that identifies the 1:1 module dependency flowchart. */
const MODULE_GRAPH_ENTRY = "src/main.tsx";

/** File extensions treated as measured TypeScript/JavaScript source modules. */
const SOURCE_EXTENSION_RE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs)$/u;

/** Local repository file paths with extensions under the three source roots. */
const LOCAL_FILE_PATH_RE =
  /(?:^|[\s"'`([>])((?:src|shared|worker)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)(?=$|[\s"'`)\]<,:;])/gu;

/** Exact match for one local repository file path with an extension under the three source roots. */
const EXACT_LOCAL_FILE_PATH_RE = /^(?:src|shared|worker)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+$/u;

/** Explicit cross-island HTTP API edge label (e.g. `POST /api/generate`). */
const HTTP_API_EDGE_RE = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/api\//u;

/** Directives that do not introduce flowchart nodes or edges (matched case-sensitively). */
const IGNORED_DIRECTIVE_RE =
  /^(?:direction|classDef|class|style|linkStyle|click|accTitle|accDescr)(?=\s|:|$)/u;

/**
 * Multi-character and single-character Mermaid node shape delimiters, ordered longest opener first
 * so `(["..."])` is matched before `("...")`.
 *
 * @type {readonly {open: string, closers: readonly string[]}[]}
 */
const NODE_SHAPES = [
  { open: "([", closers: ["])"] },
  { open: "[(", closers: [")]"] },
  { open: "((", closers: ["))"] },
  { open: "{{", closers: ["}}"] },
  { open: "[[", closers: ["]]"] },
  { open: "[/", closers: ["/]", "\\]"] },
  { open: "[\\", closers: ["\\]", "/]"] },
  { open: "[", closers: ["]"] },
  { open: "(", closers: [")"] },
  { open: "{", closers: ["}"] },
  { open: ">", closers: ["]"] },
];

/** @type {Promise<MermaidParser> | null} */
let cachedParserPromise = null;

/**
 * Lazily initializes the `jsdom` globals and loads `mermaid` once per process.
 *
 * @returns {Promise<MermaidParser>} Memoized parser handle.
 */
export function loadMermaidParser() {
  if (cachedParserPromise !== null) {
    return cachedParserPromise;
  }

  cachedParserPromise = (async () => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    /** @type {readonly (readonly [string, unknown])[]} */
    const globals = [
      ["window", dom.window],
      ["document", dom.window.document],
      ["navigator", dom.window.navigator],
      ["DOMParser", dom.window.DOMParser],
      ["Element", dom.window.Element],
      ["HTMLElement", dom.window.HTMLElement],
      ["XMLSerializer", dom.window.XMLSerializer],
    ];

    for (const [key, value] of globals) {
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
      });
    }

    const { default: mermaid } = await import("mermaid");

    return {
      async parse(code) {
        const result = await mermaid.parse(code);
        return { diagramType: result.diagramType };
      },
      close() {
        dom.window.close();
      },
    };
  })();

  return cachedParserPromise;
}

/**
 * Closes the memoized `jsdom` window if one was initialized, releasing DOM resources on CLI exit.
 *
 * @returns {Promise<void>}
 */
export async function closeMermaidParser() {
  if (cachedParserPromise === null) {
    return;
  }
  const pending = cachedParserPromise;
  cachedParserPromise = null;
  try {
    const parser = await pending;
    parser.close();
  } catch {
    // Initialization failed before a window existed; nothing to close.
  }
}

/**
 * Lists tracked Markdown files via `git ls-files -- "*.md"`.
 *
 * @param {string} root Workspace root.
 * @returns {string[]} Workspace-relative POSIX paths.
 */
export function discoverMarkdownFiles(root) {
  const output = execFileSync("git", ["ls-files", "--", "*.md"], {
    cwd: root,
    env: cleanGitEnv(),
    encoding: "utf8",
  });

  return output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && fs.existsSync(path.join(root, line)));
}

/**
 * Extracts fenced `mermaid` blocks from one Markdown file, respecting outer non-Mermaid fences
 * (such as four-backtick documentation examples) and reporting unclosed `mermaid` fences.
 *
 * @param {string} relativePath Workspace-relative POSIX path for diagnostics.
 * @param {string} content Full Markdown contents.
 * @returns {{blocks: MermaidBlock[], errors: string[]}} Extracted blocks and fence errors.
 */
export function extractMermaidBlocks(relativePath, content) {
  const lines = content.split(/\r?\n/u);
  /** @type {MermaidBlock[]} */
  const blocks = [];
  /** @type {string[]} */
  const errors = [];

  /** @type {{char: string, len: number, isMermaid: boolean, startLine: number, code: string[]} | null} */
  let fence = null;

  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;
    if (fence === null) {
      const open = /^\s*(`{3,}|~{3,})(.*)$/u.exec(line);
      if (open === null) {
        continue;
      }
      const marker = open[1] ?? "";
      const info = (open[2] ?? "").trim();
      const char = marker[0] ?? "`";
      // CommonMark forbids backticks inside the info string of a backtick code fence.
      if (char === "`" && info.includes("`")) {
        continue;
      }
      fence = {
        char,
        len: marker.length,
        isMermaid: /^mermaid(?:\s|$)/u.test(info),
        startLine: lineNumber,
        code: [],
      };
      continue;
    }

    const close = /^\s*(`{3,}|~{3,})\s*$/u.exec(line);
    if (
      close !== null &&
      (close[1] ?? "")[0] === fence.char &&
      (close[1] ?? "").length >= fence.len
    ) {
      if (fence.isMermaid) {
        blocks.push({
          path: relativePath,
          line: fence.startLine,
          code: fence.code.join("\n"),
        });
      }
      fence = null;
      continue;
    }

    if (fence.isMermaid) {
      fence.code.push(line);
    }
  }

  if (fence !== null && fence.isMermaid) {
    errors.push(`${relativePath}:${String(fence.startLine)}: unclosed mermaid code fence`);
  }

  return { blocks, errors };
}

/**
 * Strips inline Mermaid `%%` comments outside quoted strings.
 *
 * @param {string} line Single diagram line.
 * @returns {string} Line without trailing comment.
 */
function stripInlineComment(line) {
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== "\\") {
      inQuotes = !inQuotes;
    } else if (!inQuotes && ch === "%" && line[i + 1] === "%") {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Splits a flowchart line on `;` outside quotes, brackets, parentheses, braces, and pipe labels.
 *
 * @param {string} line Comment-stripped line.
 * @returns {string[]} Non-empty trimmed statements.
 */
function splitFlowchartStatements(line) {
  /** @type {string[]} */
  const statements = [];
  let current = "";
  let inQuotes = false;
  let inPipes = false;
  let depth = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== "\\") {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === "|") {
        inPipes = !inPipes;
      } else if (!inPipes) {
        if (ch === "[" || ch === "(" || ch === "{") {
          depth += 1;
        } else if (ch === "]" || ch === ")" || ch === "}") {
          depth = Math.max(0, depth - 1);
        } else if (ch === ";" && depth === 0) {
          const trimmed = current.trim();
          if (trimmed.length > 0) {
            statements.push(trimmed);
          }
          current = "";
          continue;
        }
      }
    }
    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed.length > 0) {
    statements.push(trimmed);
  }
  return statements;
}

/**
 * Normalizes a Mermaid label by trimming whitespace and removing surrounding double quotes.
 *
 * @param {string} raw Raw text between shape or pipe delimiters.
 * @returns {string} Unquoted, trimmed label.
 */
function cleanLabel(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Advances `pos` past horizontal whitespace.
 *
 * @param {string} text Input string.
 * @param {number} pos Starting offset.
 * @returns {number} First non-whitespace offset.
 */
function skipSpaces(text, pos) {
  let cursor = pos;
  while (cursor < text.length && /\s/u.test(text[cursor] ?? "")) {
    cursor += 1;
  }
  return cursor;
}

/**
 * Reads a balanced Mermaid node shape starting at `pos`, respecting quoted strings inside labels.
 *
 * @param {string} text Statement text.
 * @param {number} pos Offset immediately after a node identifier.
 * @returns {{label: string, nextPos: number} | null} Parsed label and end offset, or `null`.
 */
function readNodeShape(text, pos) {
  for (const shape of NODE_SHAPES) {
    if (!text.startsWith(shape.open, pos)) {
      continue;
    }
    let cursor = pos + shape.open.length;
    let inQuotes = false;

    while (cursor < text.length) {
      const ch = text[cursor];
      if (ch === '"' && text[cursor - 1] !== "\\") {
        inQuotes = !inQuotes;
        cursor += 1;
        continue;
      }
      if (!inQuotes) {
        for (const closer of shape.closers) {
          if (text.startsWith(closer, cursor)) {
            const raw = text.slice(pos + shape.open.length, cursor);
            return {
              label: cleanLabel(raw),
              nextPos: cursor + closer.length,
            };
          }
        }
      }
      cursor += 1;
    }
    return null;
  }

  return null;
}

/**
 * Reads one node operand (`Id`, `Id["Label"]`, or `Id["Label"]:::cssClass`) starting at `pos`.
 *
 * @param {string} text Statement text.
 * @param {number} pos Starting offset.
 * @returns {{id: string, label: string | null, nextPos: number} | null} Parsed node token.
 */
function readNodeToken(text, pos) {
  let cursor = skipSpaces(text, pos);
  const idMatch = /^[A-Za-z_](?:[A-Za-z0-9_]|-(?!-|\.|>))*/u.exec(text.slice(cursor));
  if (idMatch === null) {
    return null;
  }

  const id = idMatch[0];
  cursor += id.length;

  /** @type {string | null} */
  let label = null;
  const shape = readNodeShape(text, cursor);
  if (shape !== null) {
    label = shape.label;
    cursor = shape.nextPos;
  }

  const classSuffix = /^:::[A-Za-z_][A-Za-z0-9_-]*/u.exec(text.slice(cursor));
  if (classSuffix !== null) {
    cursor += classSuffix[0].length;
  }

  return { id, label, nextPos: cursor };
}

/**
 * Reads one or more `&`-separated node operands.
 *
 * @param {string} text Statement text.
 * @param {number} pos Starting offset.
 * @returns {{tokens: {id: string, label: string | null}[], nextPos: number} | null}
 */
function readOperandGroup(text, pos) {
  const first = readNodeToken(text, pos);
  if (first === null) {
    return null;
  }

  const tokens = [{ id: first.id, label: first.label }];
  let cursor = first.nextPos;

  for (;;) {
    const afterSpaces = skipSpaces(text, cursor);
    if (text[afterSpaces] !== "&") {
      break;
    }
    const next = readNodeToken(text, afterSpaces + 1);
    if (next === null) {
      break;
    }
    tokens.push({ id: next.id, label: next.label });
    cursor = next.nextPos;
  }

  return { tokens, nextPos: cursor };
}

/**
 * Reads a Mermaid flowchart edge operator (`-->`, `-.->`, inline-text variants, or undirected
 * links) and any trailing `|label|`.
 *
 * @param {string} text Statement text.
 * @param {number} pos Starting offset.
 * @returns {{kind: DiagramEdgeKind, label: string | null, nextPos: number} | null}
 */
function readEdgeOperator(text, pos) {
  let cursor = skipSpaces(text, pos);
  const rest = text.slice(cursor);

  /** @type {DiagramEdgeKind | null} */
  let kind = null;
  /** @type {string | null} */
  let label = null;
  let matchedLength = 0;

  const dotted = /^-\.+->/u.exec(rest);
  const dottedInline = /^-\.(?!\.*-)\s*((?:"[^"\n]*"|[^.\n])+?)\s*\.->/u.exec(rest);
  const solidInline = /^--\s+([^-\n]+?)\s+-->/u.exec(rest);
  const solid = /^(?:--+>|==+>)/u.exec(rest);
  const other = /^(?:<--+>|<-\.+->|---+|===+|-\.+-)/u.exec(rest);

  if (dotted !== null) {
    kind = "type";
    matchedLength = dotted[0].length;
  } else if (dottedInline !== null) {
    kind = "type";
    label = cleanLabel(dottedInline[1] ?? "");
    matchedLength = dottedInline[0].length;
  } else if (solidInline !== null) {
    kind = "value";
    label = cleanLabel(solidInline[1] ?? "");
    matchedLength = solidInline[0].length;
  } else if (solid !== null) {
    kind = "value";
    matchedLength = solid[0].length;
  } else if (other !== null) {
    kind = "other";
    matchedLength = other[0].length;
  }

  if (kind === null) {
    return null;
  }

  cursor += matchedLength;
  const afterOp = skipSpaces(text, cursor);
  const pipeLabel = /^\|([^|\n]*)\|/u.exec(text.slice(afterOp));
  if (pipeLabel !== null) {
    label = cleanLabel(pipeLabel[1] ?? "");
    cursor = afterOp + pipeLabel[0].length;
  }

  return { kind, label, nextPos: cursor };
}

/**
 * Parses a Mermaid `flowchart` / `graph` block into declared node labels, referenced node IDs,
 * subgraph IDs, and directed edges. Returns `null` for non-flowchart diagrams.
 *
 * @param {string} code Diagram source inside a `mermaid` fence.
 * @returns {ParsedFlowchart | null} Structured flowchart data, or `null` when not a flowchart.
 */
export function parseFlowchart(code) {
  const lines = code.split(/\r?\n/u);
  let headerSeen = false;

  /** @type {Map<string, string>} */
  const nodes = new Map();
  /** @type {Set<string>} */
  const referencedNodes = new Set();
  /** @type {Set<string>} */
  const subgraphIds = new Set();
  /** @type {FlowchartEdge[]} */
  const edges = [];

  /**
   * @param {{id: string, label: string | null}[]} tokens Node operands from a statement.
   */
  const recordTokens = (tokens) => {
    for (const token of tokens) {
      referencedNodes.add(token.id);
      if (token.label !== null) {
        nodes.set(token.id, token.label);
      }
    }
  };

  for (const rawLine of lines) {
    const cleaned = stripInlineComment(rawLine).trim();
    if (cleaned.length === 0) {
      continue;
    }

    if (!headerSeen) {
      if (!/^(?:flowchart|graph)\b/u.test(cleaned)) {
        return null;
      }
      headerSeen = true;
      continue;
    }

    for (const statement of splitFlowchartStatements(cleaned)) {
      if (statement === "end" || IGNORED_DIRECTIVE_RE.test(statement)) {
        continue;
      }

      if (/^subgraph(?:\s|$)/u.test(statement)) {
        const subId = /^subgraph\s+([A-Za-z_][A-Za-z0-9_-]*)/u.exec(statement)?.[1];
        if (subId !== undefined) {
          subgraphIds.add(subId);
        }
        continue;
      }

      let left = readOperandGroup(statement, 0);
      if (left === null) {
        continue;
      }
      recordTokens(left.tokens);

      let cursor = left.nextPos;
      for (;;) {
        const operator = readEdgeOperator(statement, cursor);
        if (operator === null) {
          break;
        }
        const right = readOperandGroup(statement, operator.nextPos);
        if (right === null) {
          break;
        }
        recordTokens(right.tokens);

        for (const source of left.tokens) {
          for (const target of right.tokens) {
            edges.push({
              source: source.id,
              target: target.id,
              kind: operator.kind,
              label: operator.label,
            });
          }
        }

        left = right;
        cursor = right.nextPos;
      }
    }
  }

  return headerSeen ? { nodes, referencedNodes, subgraphIds, edges } : null;
}

/**
 * Extracts the first visual line of a Mermaid node label (before `<br/>` / `<br>`).
 *
 * @param {string} label Cleaned Mermaid label text.
 * @returns {string} First line of the label.
 */
function firstLabelLine(label) {
  return (label.split(/<br\s*\/?>/iu)[0] ?? "").trim();
}

/**
 * Checks flowchart node hygiene (no unlabeled nodes) and verifies that every explicit repository
 * file path under `src/`, `shared/`, or `worker/` exists on disk with matching casing.
 *
 * @param {MermaidBlock} block Diagram block.
 * @param {ParsedFlowchart | null} flowchart Parsed flowchart, or `null` for other diagram types.
 * @param {string} root Workspace root.
 * @param {string} realRoot Canonical realpath of `root`.
 * @returns {string[]} Diagnostics for this block.
 */
export function checkBlockHygiene(block, flowchart, root, realRoot) {
  const location = `${block.path}:${String(block.line)}`;
  /** @type {string[]} */
  const errors = [];

  if (flowchart !== null) {
    const unlabeled = [...flowchart.referencedNodes]
      .filter((id) => !flowchart.subgraphIds.has(id) && !flowchart.nodes.has(id))
      .sort();
    for (const id of unlabeled) {
      errors.push(`${location}: node \`${id}\` has no label`);
    }
  }

  /** @type {Set<string>} */
  const seenPaths = new Set();
  for (const match of block.code.matchAll(LOCAL_FILE_PATH_RE)) {
    const candidate = match[1];
    if (candidate !== undefined) {
      seenPaths.add(candidate);
    }
  }

  for (const candidate of [...seenPaths].sort()) {
    const absolute = path.join(root, candidate);
    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
      errors.push(`${location}: diagram names \`${candidate}\`, which does not exist`);
      continue;
    }
    const canonical = toPosix(path.relative(realRoot, fs.realpathSync.native(absolute)));
    if (canonical !== candidate) {
      errors.push(
        `${location}: diagram names \`${candidate}\`, which does not match the file on disk ` +
          `(\`${canonical}\`)`,
      );
    }
  }

  return errors;
}

/**
 * Whether a parsed flowchart declares `src/main.tsx` as one of its module nodes.
 *
 * @param {ParsedFlowchart} flowchart Parsed flowchart.
 * @returns {boolean} Whether this flowchart is the 1:1 module dependency graph.
 */
export function isModuleDependencyFlowchart(flowchart) {
  for (const label of flowchart.nodes.values()) {
    if (firstLabelLine(label) === MODULE_GRAPH_ENTRY) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts the npm package name from an external import specifier (`@scope/pkg/sub` ->
 * `@scope/pkg`, `pkg/sub` -> `pkg`).
 *
 * @param {string} specifier External import specifier.
 * @returns {string} Package name.
 */
function externalPackageName(specifier) {
  const parts = specifier.split("/");
  if (specifier.startsWith("@") && parts.length >= 2) {
    return `${parts[0] ?? ""}/${parts[1] ?? ""}`;
  }
  return parts[0] ?? specifier;
}

/**
 * Whether a non-measured node's first label line names an imported non-source local asset (such as
 * `src/index.css`) or an imported external package with an optional version suffix (such as
 * `monospace-wasm 0.2.0`).
 *
 * @param {string} firstLine First line of the node label.
 * @param {Set<string>} importedLocalAssets Non-source local files imported by measured modules.
 * @param {Set<string>} importedExternalPackages External package names imported by measured modules.
 * @returns {boolean} Whether the node is an allowed non-TS dependency in the module graph.
 */
function isExemptNonSourceNode(firstLine, importedLocalAssets, importedExternalPackages) {
  if (importedLocalAssets.has(firstLine)) {
    return true;
  }
  const packageMatch =
    /^((?:@[^/\s]+\/)?[^/\s]+)(?:\s+v?\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?)?$/u.exec(firstLine);
  if (packageMatch === null) {
    return false;
  }
  const packageName = packageMatch[1];
  return packageName !== undefined && importedExternalPackages.has(packageName);
}

/**
 * Whether an edge represents the explicit solid cross-island HTTP API call (`src/` -> `worker/`).
 *
 * @param {string} sourceModule Source module path.
 * @param {string} targetModule Target module path.
 * @param {FlowchartEdge} edge Diagram edge.
 * @returns {boolean} Whether the edge is exempt from TypeScript import parity.
 */
function isCrossIslandHttpEdge(sourceModule, targetModule, edge) {
  return (
    edge.kind === "value" &&
    edge.label !== null &&
    HTTP_API_EDGE_RE.test(edge.label) &&
    sourceModule.startsWith("src/") &&
    targetModule.startsWith("worker/")
  );
}

/**
 * Compares the module dependency flowchart 1:1 against `scanRepository(root)` metrics.
 *
 * @param {MermaidBlock} block Diagram block.
 * @param {ParsedFlowchart} flowchart Parsed flowchart.
 * @param {FileMetrics[]} metrics Measured production modules and their imports.
 * @param {string} root Workspace root (used to avoid double-reporting nonexistent paths).
 * @returns {string[]} Parity diagnostics for this diagram.
 */
export function checkModuleGraph(block, flowchart, metrics, root) {
  const location = `${block.path}:${String(block.line)}`;
  /** @type {string[]} */
  const errors = [];

  const measured = new Set(metrics.map((file) => file.path));
  /** @type {Set<string>} */
  const importedLocalAssets = new Set();
  /** @type {Set<string>} */
  const importedExternalPackages = new Set();
  for (const file of metrics) {
    for (const imp of file.imports) {
      if (imp.external) {
        importedExternalPackages.add(externalPackageName(imp.specifier));
      } else if (
        imp.resolved !== null &&
        !measured.has(imp.resolved) &&
        !SOURCE_EXTENSION_RE.test(imp.resolved)
      ) {
        importedLocalAssets.add(imp.resolved);
      }
    }
  }

  /** @type {Map<string, string>} */
  const nodeToModule = new Map();
  /** @type {Map<string, string>} */
  const moduleToNode = new Map();

  for (const [nodeId, label] of flowchart.nodes.entries()) {
    const firstLine = firstLabelLine(label);
    if (measured.has(firstLine)) {
      const existingNode = moduleToNode.get(firstLine);
      if (existingNode !== undefined && existingNode !== nodeId) {
        errors.push(
          `${location}: module \`${firstLine}\` is declared by both \`${existingNode}\` and ` +
            `\`${nodeId}\``,
        );
        continue;
      }
      nodeToModule.set(nodeId, firstLine);
      moduleToNode.set(firstLine, nodeId);
      continue;
    }

    if (firstLine.includes("*")) {
      errors.push(
        `${location}: node \`${nodeId}\` uses wildcard \`${firstLine}\`; list each module ` +
          "individually",
      );
      continue;
    }

    if (isExemptNonSourceNode(firstLine, importedLocalAssets, importedExternalPackages)) {
      continue;
    }

    if (EXACT_LOCAL_FILE_PATH_RE.test(firstLine)) {
      const absolute = path.join(root, firstLine);
      if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
        continue;
      }
    }

    errors.push(
      `${location}: node \`${nodeId}\` names \`${firstLine}\`, which is not a measured ` +
        "production module",
    );
  }

  for (const modulePath of [...measured].sort()) {
    if (!moduleToNode.has(modulePath)) {
      errors.push(`${location}: module \`${modulePath}\` is missing from the dependency diagram`);
    }
  }

  /** @type {Map<string, "value" | "type">} */
  const actualEdges = new Map();
  for (const file of metrics) {
    for (const imp of file.imports) {
      if (imp.resolved === null || !measured.has(imp.resolved)) {
        continue;
      }
      const key = `${file.path} -> ${imp.resolved}`;
      const previous = actualEdges.get(key);
      actualEdges.set(key, previous === "value" || imp.kind === "value" ? "value" : "type");
    }
  }

  /** @type {Map<string, "value" | "type">} */
  const diagramEdges = new Map();
  for (const edge of flowchart.edges) {
    const sourceModule = nodeToModule.get(edge.source);
    const targetModule = nodeToModule.get(edge.target);
    if (sourceModule === undefined || targetModule === undefined) {
      continue;
    }
    if (isCrossIslandHttpEdge(sourceModule, targetModule, edge)) {
      continue;
    }
    if (edge.kind !== "value" && edge.kind !== "type") {
      errors.push(
        `${location}: edge \`${sourceModule}\` -> \`${targetModule}\` must use \`-->\` (value) ` +
          "or `-.->` (type-only)",
      );
      continue;
    }

    const key = `${sourceModule} -> ${targetModule}`;
    if (diagramEdges.has(key)) {
      errors.push(`${location}: duplicate edge \`${sourceModule}\` -> \`${targetModule}\``);
      continue;
    }
    diagramEdges.set(key, edge.kind);
  }

  for (const [key, actualKind] of [...actualEdges.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const [source, target] = key.split(" -> ");
    const actualArrow = actualKind === "value" ? "-->" : "-.->";
    const diagramKind = diagramEdges.get(key);
    if (diagramKind === undefined) {
      errors.push(
        `${location}: missing ${actualKind} import edge \`${source ?? ""}\` ${actualArrow} ` +
          `\`${target ?? ""}\``,
      );
    } else if (diagramKind !== actualKind) {
      const diagramArrow = diagramKind === "value" ? "-->" : "-.->";
      errors.push(
        `${location}: edge \`${source ?? ""}\` -> \`${target ?? ""}\` is drawn as ` +
          `${diagramKind} (\`${diagramArrow}\`), expected ${actualKind} (\`${actualArrow}\`)`,
      );
    }
  }

  for (const [key, diagramKind] of [...diagramEdges.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    if (!actualEdges.has(key)) {
      const [source, target] = key.split(" -> ");
      const diagramArrow = diagramKind === "value" ? "-->" : "-.->";
      errors.push(
        `${location}: diagram edge \`${source ?? ""}\` ${diagramArrow} \`${target ?? ""}\` is ` +
          "not an import",
      );
    }
  }

  return errors;
}

/**
 * Runs all Mermaid checks against the workspace (or an injected fixture).
 *
 * @param {string} root Workspace root.
 * @param {{files?: string[], parser?: MermaidParser, metrics?: FileMetrics[]}} [options]
 *   Optional overrides for unit tests.
 * @returns {Promise<Evaluation>} Combined verdict, diagnostics, and counts.
 */
export async function evaluate(root, options = {}) {
  const markdownFiles = options.files ?? discoverMarkdownFiles(root);
  /** @type {MermaidBlock[]} */
  const blocks = [];
  /** @type {string[]} */
  const errors = [];

  for (const relativePath of markdownFiles) {
    const content = fs.readFileSync(path.join(root, relativePath), "utf8");
    const extracted = extractMermaidBlocks(relativePath, content);
    blocks.push(...extracted.blocks);
    errors.push(...extracted.errors);
  }

  if (blocks.length > 0) {
    const parser = options.parser ?? (await loadMermaidParser());
    for (const block of blocks) {
      try {
        await parser.parse(block.code);
      } catch (error) {
        const firstLine = errorMessage(error).split(/\r?\n/u)[0] ?? errorMessage(error);
        errors.push(`${block.path}:${String(block.line)}: ${firstLine}`);
      }
    }
  }

  const realRoot = fs.realpathSync.native(root);
  const metrics = options.metrics ?? scanRepository(root);
  let moduleGraphCount = 0;

  for (const block of blocks) {
    const flowchart = parseFlowchart(block.code);
    errors.push(...checkBlockHygiene(block, flowchart, root, realRoot));
    if (flowchart !== null && isModuleDependencyFlowchart(flowchart)) {
      moduleGraphCount += 1;
      errors.push(...checkModuleGraph(block, flowchart, metrics, root));
    }
  }

  if (moduleGraphCount === 0) {
    errors.push(
      `no module dependency diagram found (expected a flowchart declaring \`${MODULE_GRAPH_ENTRY}\`)`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    files: markdownFiles.length,
    blocks: blocks.length,
  };
}

/**
 * Prints the evaluation summary.
 *
 * @param {Evaluation} evaluation Verdict and diagnostics.
 */
export function report(evaluation) {
  console.log(
    `mermaid: ${String(evaluation.blocks)} diagram(s) across ${String(evaluation.files)} ` +
      "Markdown file(s)",
  );

  for (const error of evaluation.errors) {
    console.error(`  x ${error}`);
  }

  if (evaluation.ok) {
    console.log("mermaid: all diagrams parse and match the source tree");
  } else {
    console.error(`mermaid: ${String(evaluation.errors.length)} problem(s)`);
  }
}

/** Runs the check as a standalone CLI program. */
async function main() {
  const root = workspaceRoot();
  try {
    const evaluation = await evaluate(root);
    report(evaluation);
    process.exitCode = evaluation.ok ? 0 : 1;
  } catch (error) {
    console.error(`mermaid: ${errorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    await closeMermaidParser();
  }
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  void main();
}
