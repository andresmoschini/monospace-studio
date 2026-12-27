// Structural metrics of the source tree, read from the TypeScript syntax tree.
//
// The quality gate's own orchestrator (`tools/gate.mjs`, `tools/lib/`) may not import anything
// outside `node:` built-ins, because `npm run setup` runs it before `node_modules` exists. This
// module is the other half of that split: it needs the `typescript` compiler, so it lives under
// `tools/checks/`, where a devDependency is allowed, and only the gate steps that declare
// `needsNodeTooling` invoke it.
//
// Everything here is syntax-only on purpose. No type checker, no program, no resolution of
// `node_modules`: the questions asked are what a file imports, how many distinct modules that is,
// how many React hooks it calls, and how complex each function's control flow is. A syntax tree
// answers all four without the seconds a full program build costs, and without failing on code
// that does not typecheck (TypeScript's own step owns that).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

/** Directories whose non-test sources the metrics cover, relative to the workspace root. */
export const SOURCE_DIRECTORIES = ["src", "shared", "worker"];

/** Source extensions an import specifier may resolve to, in the order they are tried. */
const RESOLVE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs"];

/** File extensions the scanner reads. */
const SOURCE_EXTENSIONS = new Set(RESOLVE_EXTENSIONS);

/** The React hooks counted per file, as the hook-concentration budget measures them. */
const REACT_HOOKS = new Set([
  "useState",
  "useRef",
  "useReducer",
  "useEffect",
  "useCallback",
  "useMemo",
]);

/**
 * @typedef {"value" | "type"} ImportKind
 * @typedef {{specifier: string, resolved: string | null, external: boolean, kind: ImportKind}}
 *   ImportEdge `resolved` is the workspace-relative POSIX path of the target, or `null` when the
 *   specifier names no file in this tree (a package, or something that does not resolve).
 * @typedef {{name: string, startLine: number, endLine: number, startColumn: number,
 *   endColumn: number, complexity: number}} FunctionMetric One function, named by a
 *   line-independent key and bounded by a 1-indexed line, 0-indexed column span.
 * @typedef {{path: string, imports: ImportEdge[], fanOut: number, hooks: number,
 *   functions: FunctionMetric[]}} FileMetrics
 */

/**
 * The workspace root, derived from this file's own location.
 *
 * @returns {string} Absolute path to the repository root.
 */
export function workspaceRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

/**
 * Normalizes a path to the `/`-separated form the baselines and reports use.
 *
 * @param {string} value A path, already relative to the workspace root.
 * @returns {string} The same path with forward slashes.
 */
export function toPosix(value) {
  return value.split(path.sep).join("/");
}

/**
 * The compiler's script kind for a file, which decides whether `<>` starts a type or JSX.
 *
 * @param {string} filePath Path whose extension picks the kind.
 * @returns {ts.ScriptKind} The script kind.
 */
export function scriptKindFor(filePath) {
  if (filePath.endsWith(".tsx")) {
    return ts.ScriptKind.TSX;
  }
  if (filePath.endsWith(".jsx")) {
    return ts.ScriptKind.JSX;
  }
  if (filePath.endsWith(".mjs") || filePath.endsWith(".js")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

/**
 * Parses one file's source into a syntax tree.
 *
 * @param {string} filePath Path the tree is labelled with (used for script kind and messages).
 * @param {string} source The file's contents.
 * @returns {ts.SourceFile} The parsed tree.
 */
export function parseSource(filePath, source) {
  return ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(filePath),
  );
}

/**
 * Whether a path is a source file the metrics cover: a tracked source extension, not a test and
 * not a declaration file.
 *
 * @param {string} filePath Path to classify.
 * @returns {boolean} Whether it is a measured non-test source file.
 */
export function isMeasuredSource(filePath) {
  const normalized = filePath.split(path.sep).join("/");
  if (!SOURCE_EXTENSIONS.has(path.extname(normalized))) {
    return false;
  }
  if (/\.d\.ts$/u.test(normalized)) {
    return false;
  }
  // `src/test/**` holds the suites' own support code (`vitest` fakes, fixtures). It is not a
  // production layer, and coverage excludes it, so measuring it here would make the two checks
  // disagree about how many files exist.
  if (/(?:^|\/)src\/test\//u.test(normalized)) {
    return false;
  }
  return !/\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs)$/u.test(normalized);
}

/**
 * Lists the measured source files, as workspace-relative POSIX paths in sorted order.
 *
 * @param {string} root Workspace root.
 * @returns {string[]} Relative paths of the files the metrics cover.
 */
export function collectSourceFiles(root) {
  /** @type {string[]} */
  const files = [];

  /**
   * @param {string} directory Absolute directory to walk.
   * @returns {void}
   */
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && isMeasuredSource(absolute)) {
        files.push(toPosix(path.relative(root, absolute)));
      }
    }
  };

  for (const directory of SOURCE_DIRECTORIES) {
    const absolute = path.join(root, directory);
    if (fs.existsSync(absolute)) {
      walk(absolute);
    }
  }

  return files.sort();
}

/**
 * Resolves a relative import specifier to the file it names, if that file is in this tree.
 *
 * The repository imports with explicit `.ts`/`.tsx` extensions (`allowImportingTsExtensions`), so
 * the first candidate is the specifier itself; the bare-extension and `index` fallbacks keep the
 * scanner useful for the JavaScript entry points that do not.
 *
 * @param {string} root Workspace root.
 * @param {string} fromFile Importing file, relative to the root.
 * @param {string} specifier The module specifier as written.
 * @returns {string | null} Workspace-relative POSIX path, or `null` when nothing matches.
 */
export function resolveImport(root, fromFile, specifier) {
  if (!specifier.startsWith(".")) {
    return null;
  }

  const base = path.resolve(root, path.dirname(fromFile), specifier);
  /** @type {string[]} */
  const candidates = [base];
  for (const extension of RESOLVE_EXTENSIONS) {
    candidates.push(`${base}${extension}`);
    candidates.push(path.join(base, `index${extension}`));
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return toPosix(path.relative(root, candidate));
    }
  }

  return null;
}

/**
 * The import kind of an `import` clause: type-only when the clause says so, or when every named
 * binding is marked `type` and there is no default or namespace binding to make it a value edge.
 *
 * @param {ts.ImportClause} clause The import clause.
 * @returns {ImportKind} Whether the whole edge is type-only.
 */
function importClauseKind(clause) {
  if (clause.isTypeOnly) {
    return "type";
  }
  if (clause.name !== undefined) {
    return "value";
  }
  const bindings = clause.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) {
    return "value";
  }
  // An empty `import {} from "./side-effect.ts"` still runs the module for its side effects, so
  // the edge is a value edge; only a non-empty list of `type` bindings erases.
  if (bindings.elements.length === 0) {
    return "value";
  }
  return bindings.elements.every((element) => element.isTypeOnly) ? "type" : "value";
}

/**
 * The import kind of an `export ... from` declaration: type-only when the whole statement or every
 * named specifier is marked `type`.
 *
 * @param {ts.ExportDeclaration} statement The re-export declaration.
 * @returns {ImportKind} Whether the whole edge is type-only.
 */
function exportDeclarationKind(statement) {
  if (statement.isTypeOnly) {
    return "type";
  }
  const clause = statement.exportClause;
  if (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  ) {
    return "type";
  }
  return "value";
}

/**
 * The import edges of one parsed file: static imports and re-exports that name another module.
 *
 * @param {string} root Workspace root.
 * @param {string} relativePath Importing file, relative to the root.
 * @param {ts.SourceFile} sourceFile Its parsed tree.
 * @returns {ImportEdge[]} One edge per module specifier, in source order.
 */
export function collectImports(root, relativePath, sourceFile) {
  /** @type {ImportEdge[]} */
  const edges = [];

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      edges.push({
        specifier,
        resolved: resolveImport(root, relativePath, specifier),
        external: !specifier.startsWith("."),
        kind: clause === undefined ? "value" : importClauseKind(clause),
      });
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const specifier = statement.moduleSpecifier.text;
      edges.push({
        specifier,
        resolved: resolveImport(root, relativePath, specifier),
        external: !specifier.startsWith("."),
        kind: exportDeclarationKind(statement),
      });
    }
  }

  return edges;
}

/**
 * Whether a node is a function whose control flow is measured on its own.
 *
 * @param {ts.Node} node Node to classify.
 * @returns {boolean} Whether it is a function-like node.
 */
export function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  );
}

/**
 * Whether an expression names one of the React hooks that wrap a function value, so the function
 * can take the name of the variable the hook call is assigned to.
 *
 * @param {ts.Expression} expression The call's callee.
 * @returns {boolean} Whether it is `useCallback` or `useMemo`, bare or via `React`.
 */
function isMemoizingHook(expression) {
  if (ts.isIdentifier(expression)) {
    return expression.text === "useCallback" || expression.text === "useMemo";
  }
  return (
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === "React" &&
    (expression.name.text === "useCallback" || expression.name.text === "useMemo")
  );
}

/**
 * A function's name as written in the code, or `null` when it has none to offer.
 *
 * @param {ts.Node} node A function-like node.
 * @returns {string | null} The declared name.
 */
function declaredFunctionName(node) {
  if (ts.isConstructorDeclaration(node)) {
    return "constructor";
  }
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isFunctionExpression(node)
  ) {
    const name = node.name;
    if (name !== undefined) {
      if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
        return name.text;
      }
    }
  }

  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  // `const name = useCallback((...) => { ... })` names the callback by its variable, not by a
  // positional ordinal that shifts whenever an earlier callback in the same component changes.
  if (
    ts.isCallExpression(parent) &&
    parent.arguments[0] === node &&
    isMemoizingHook(parent.expression) &&
    ts.isVariableDeclaration(parent.parent) &&
    ts.isIdentifier(parent.parent.name)
  ) {
    return parent.parent.name.text;
  }
  if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) {
    const name = parent.name;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
      return name.text;
    }
  }
  if (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(parent.left)
  ) {
    return parent.left.text;
  }

  return null;
}

/**
 * Whether a node adds one independent path through the function that contains it.
 *
 * @param {ts.Node} node Node to classify.
 * @returns {boolean} Whether it is a decision point.
 */
function isDecisionPoint(node) {
  if (
    ts.isIfStatement(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isCaseClause(node) ||
    ts.isCatchClause(node) ||
    ts.isConditionalExpression(node)
  ) {
    return true;
  }
  return (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  );
}

/**
 * Cyclomatic complexity of one function: one path, plus one per decision point in its own body.
 *
 * Nested functions are not counted here; each one is measured as its own entry, so a callback's
 * branches do not inflate the complexity of the function that declares it.
 *
 * @param {ts.Node} fn A function-like node.
 * @returns {number} Its cyclomatic complexity.
 */
export function complexityOf(fn) {
  let complexity = 1;

  /**
   * @param {ts.Node} node Current node.
   * @returns {void}
   */
  const visit = (node) => {
    if (node !== fn && isFunctionLike(node)) {
      return;
    }
    if (node !== fn && isDecisionPoint(node)) {
      complexity += 1;
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(fn, visit);
  return complexity;
}

/**
 * Measures every function in a file, naming anonymous ones by their container and ordinal so the
 * key never depends on a line number that an unrelated edit above could move.
 *
 * @param {ts.SourceFile} sourceFile Parsed file.
 * @returns {FunctionMetric[]} Its functions, in source order.
 */
export function collectFunctions(sourceFile) {
  /** @type {FunctionMetric[]} */
  const functions = [];
  /** @type {Map<string, number>} */
  const anonymousCounts = new Map();
  /** @type {Map<string, number>} */
  const nameCounts = new Map();

  /**
   * @param {ts.Node} node Current node.
   * @param {string} container Name of the nearest enclosing measured function.
   * @returns {void}
   */
  const visit = (node, container) => {
    let inner = container;

    if (isFunctionLike(node)) {
      const declared = declaredFunctionName(node);
      let name = declared;
      if (name === null) {
        const ordinal = anonymousCounts.get(container) ?? 0;
        anonymousCounts.set(container, ordinal + 1);
        name = `${container}<anonymous#${String(ordinal)}>`;
      }
      // Two functions with the same declared name in one file would otherwise collapse into one
      // key in the baselines, and the second would silently overwrite the first. Suffix only on
      // collision, so every existing unique name keeps its key.
      const seen = nameCounts.get(name) ?? 0;
      nameCounts.set(name, seen + 1);
      if (seen > 0) {
        name = `${name}#${String(seen + 1)}`;
      }
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());
      functions.push({
        name,
        startLine: start.line + 1,
        endLine: end.line + 1,
        startColumn: start.character,
        endColumn: end.character,
        complexity: complexityOf(node),
      });
      inner = name;
    }

    ts.forEachChild(node, (child) => {
      visit(child, inner);
    });
  };

  visit(sourceFile, "<module>");
  return functions;
}

/**
 * Whether a call callee names one of the tracked React hooks, bare or via `React`.
 *
 * @param {ts.Expression} expression The call's callee.
 * @returns {boolean} Whether it is a tracked hook.
 */
function isTrackedHook(expression) {
  if (ts.isIdentifier(expression)) {
    return REACT_HOOKS.has(expression.text);
  }
  return (
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === "React" &&
    REACT_HOOKS.has(expression.name.text)
  );
}

/**
 * Counts calls to the React hooks the hook budget covers.
 *
 * @param {ts.SourceFile} sourceFile Parsed file.
 * @returns {number} How many hook calls the file makes.
 */
export function countHooks(sourceFile) {
  let hooks = 0;

  /**
   * @param {ts.Node} node Current node.
   * @returns {void}
   */
  const visit = (node) => {
    if (ts.isCallExpression(node) && isTrackedHook(node.expression)) {
      hooks += 1;
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return hooks;
}

/**
 * Measures one file: its import edges, fan-out, hook count and per-function complexity.
 *
 * @param {string} root Workspace root.
 * @param {string} relativePath File to measure, relative to the root.
 * @returns {FileMetrics} What the file's syntax tree says about it.
 */
export function scanFile(root, relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const sourceFile = parseSource(relativePath, source);
  const imports = collectImports(root, relativePath, sourceFile);

  return {
    path: relativePath,
    imports,
    fanOut: new Set(imports.map((edge) => edge.resolved ?? edge.specifier)).size,
    hooks: countHooks(sourceFile),
    functions: collectFunctions(sourceFile),
  };
}

/**
 * Measures every non-test source file in the tree.
 *
 * @param {string} root Workspace root.
 * @returns {FileMetrics[]} One entry per measured file, sorted by path.
 */
export function scanRepository(root) {
  return collectSourceFiles(root).map((relativePath) => scanFile(root, relativePath));
}
