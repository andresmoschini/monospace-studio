// Whether the specifications in `specs/` are shaped like specifications, and whether the tests
// cite them.
//
// A spec here is one Markdown file per change, named `NNNN-slug.md`, with a three-line
// frontmatter (`id`, `status`, `title`) and three sections: Scope, Acceptance criteria and Out of
// scope. Criteria are numbered `A1`, `A2`, … in order. When a spec is `accepted` or `implemented`,
// every criterion must be cited by a test as `NNNN-A1` — in the test's name is the natural place —
// and every such citation in a test must name a criterion that exists. The two directions are the
// whole point: the first stops a criterion being "implemented" with no test behind it, the second
// stops a citation rotting into a reference to a spec nobody wrote.
//
// This is deliberately a shape check, not a semantics check. Whether `A1` is the *right* criterion
// is a reviewer's question; whether it exists, is numbered, and is cited is this one's. The parser
// is a few lines over `key: value` frontmatter rather than a YAML dependency, because a spec has
// three scalar fields and the gate's dependency policy makes anything more a decision to argue for.
//
// `draft` specs owe no citations — a spec being written should not fail the gate for the tests it
// does not have yet — and `superseded` ones owe none either: they are history, and the spec that
// replaced them carries the criteria the tests cite now.

import fs from "node:fs";
import path from "node:path";

/** @type {string[]} The statuses a spec may be in, in lifecycle order. */
const STATUSES = ["draft", "accepted", "implemented", "superseded"];

/** @type {string[]} The sections every spec carries, whatever its status. */
const REQUIRED_SECTIONS = ["Scope", "Acceptance criteria", "Out of scope"];

/** @type {RegExp} A spec filename: a four-digit id, a hyphen, a slug. */
const SPEC_FILENAME = /^(\d{4})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

/** @type {RegExp} One acceptance criterion line, capturing its id (`A1`, `A2`, …). */
const CRITERION_LINE = /^\s*-\s+(A\d+)[:.)]\s+\S/;

/**
 * One parsed spec: enough of it for the shape and traceability questions, nothing more.
 *
 * @typedef {{id: string, file: string, status: string, criteria: string[]}} SpecRecord
 */

/**
 * `check`'s step: reports every spec that is malformed, and every criterion a test does not cite.
 *
 * @param {string} root Workspace root.
 * @returns {boolean} Whether the step passed.
 */
export function check(root) {
  const problems = specProblems(root);

  for (const problem of problems) {
    process.stderr.write(`  - ${problem}\n`);
  }
  if (problems.length === 0) {
    console.log("every spec is well-formed and its criteria are cited by tests");
  }

  return problems.length === 0;
}

/**
 * Every problem the specs in `root` have, or none when they are all well-formed and cited.
 *
 * @param {string} root Workspace root.
 * @returns {string[]} One entry per problem, each naming the file at fault.
 */
export function specProblems(root) {
  const directory = path.join(root, "specs");
  /** @type {string[]} */
  const problems = [];

  if (!fs.existsSync(directory)) {
    return [`specs/: no such directory — specifications live in specs/NNNN-slug.md`];
  }

  const names = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name)
    .sort();

  if (names.length === 0) {
    problems.push("specs/: no specification found — the first change starts at specs/0001-slug.md");
  }

  /** @type {SpecRecord[]} */
  const specs = [];
  /** @type {Set<string>} */
  const seenIds = new Set();

  for (const name of names) {
    const named = SPEC_FILENAME.exec(name);
    if (named === null) {
      problems.push(`${name}: spec files are named NNNN-slug.md (four digits, a hyphen, a slug)`);
      continue;
    }

    const id = named[1];
    if (seenIds.has(id)) {
      problems.push(`${name}: duplicate spec id ${id}`);
    }
    seenIds.add(id);

    const text = fs.readFileSync(path.join(directory, name), "utf8");
    specs.push(parseSpec(name, id, text, problems));
  }

  const testText = testContents(root);
  /** @type {Map<string, Set<string>>} */
  const criteriaById = new Map(specs.map((spec) => [spec.id, new Set(spec.criteria)]));

  for (const spec of specs) {
    if (spec.status !== "accepted" && spec.status !== "implemented") {
      continue;
    }
    for (const criterion of spec.criteria) {
      const reference = `${spec.id}-${criterion}`;
      if (!new RegExp(`\\b${reference}\\b`, "u").test(testText)) {
        problems.push(
          `${spec.file}: criterion ${reference} is ${spec.status} but no test cites it`,
        );
      }
    }
  }

  /** @type {Set<string>} */
  const cited = new Set();
  for (const match of testText.matchAll(/\b(\d{4})-(A\d+)\b/gu)) {
    const reference = `${match[1]}-${match[2]}`;
    if (cited.has(reference)) {
      continue;
    }
    cited.add(reference);
    if (!criteriaById.get(match[1])?.has(match[2])) {
      problems.push(`a test cites ${reference}, which no spec defines`);
    }
  }

  return problems;
}

/**
 * Parses one spec file, appending every problem found to `problems` and answering what it carries.
 *
 * @param {string} file Spec filename, for the messages.
 * @param {string} id The id the filename claims.
 * @param {string} text The file's contents.
 * @param {string[]} problems Problems found so far, appended to.
 * @returns {SpecRecord} The spec as far as it could be read.
 */
function parseSpec(file, id, text, problems) {
  const lines = text.split("\n").map((line) => line.replace(/\r$/u, ""));
  const fields = frontmatter(file, lines, problems);

  for (const key of ["id", "status", "title"]) {
    if (!fields[key]) {
      problems.push(`${file}: frontmatter is missing a \`${key}:\` line`);
    }
  }
  if (fields.id && fields.id !== id) {
    problems.push(
      `${file}: frontmatter id \`${fields.id}\` does not match the filename id \`${id}\``,
    );
  }
  if (fields.status && !STATUSES.includes(fields.status)) {
    problems.push(`${file}: status \`${fields.status}\` is not one of ${STATUSES.join(", ")}`);
  }

  /** @type {Map<string, number>} */
  const sectionStarts = new Map();
  lines.forEach((line, index) => {
    const heading = /^##\s+(.+?)\s*$/u.exec(line);
    if (heading !== null) {
      sectionStarts.set(heading[1], index);
    }
  });

  for (const section of REQUIRED_SECTIONS) {
    if (!sectionStarts.has(section)) {
      problems.push(`${file}: missing a \`## ${section}\` section`);
    }
  }

  const criteria = criteriaIn(lines, sectionStarts);
  if (sectionStarts.has("Acceptance criteria")) {
    if (criteria.length === 0) {
      problems.push(`${file}: \`## Acceptance criteria\` lists no criteria`);
    }
    const expected = criteria.map((_, at) => `A${at + 1}`);
    if (criteria.some((criterion, at) => criterion !== expected[at])) {
      problems.push(
        `${file}: criteria are not sequential — expected ${expected.join(", ")}, ` +
          `found ${criteria.join(", ")}`,
      );
    }
  }

  return { id, file, status: fields.status ?? "", criteria };
}

/**
 * Reads the `key: value` lines between the opening and closing `---` of a spec's frontmatter.
 *
 * @param {string} file Spec filename, for the messages.
 * @param {string[]} lines The file's lines.
 * @param {string[]} problems Problems found so far, appended to.
 * @returns {Record<string, string>} The frontmatter fields.
 */
function frontmatter(file, lines, problems) {
  /** @type {Record<string, string>} */
  const fields = {};

  if (lines[0] !== "---") {
    problems.push(`${file}: missing frontmatter — the file starts with a \`---\` line`);
    return fields;
  }

  const closing = lines.indexOf("---", 1);
  if (closing === -1) {
    problems.push(`${file}: frontmatter is never closed with a second \`---\` line`);
    return fields;
  }

  for (const line of lines.slice(1, closing)) {
    const field = /^([A-Za-z]+):\s*(.*?)\s*$/u.exec(line);
    if (field !== null) {
      fields[field[1]] = field[2];
    }
  }

  return fields;
}

/**
 * The criterion ids listed under `## Acceptance criteria`, in the order they appear.
 *
 * @param {string[]} lines The file's lines.
 * @param {Map<string, number>} sectionStarts Where each `##` section starts.
 * @returns {string[]} The ids, e.g. `["A1", "A2"]`.
 */
function criteriaIn(lines, sectionStarts) {
  const start = sectionStarts.get("Acceptance criteria");
  if (start === undefined) {
    return [];
  }

  /** @type {string[]} */
  const found = [];
  for (let at = start + 1; at < lines.length; at += 1) {
    if (/^##\s/u.test(lines[at])) {
      break;
    }
    const criterion = CRITERION_LINE.exec(lines[at]);
    if (criterion !== null) {
      found.push(criterion[1]);
    }
  }

  return found;
}

/**
 * The contents of every test file in the tree, joined — the text citations are looked for in.
 *
 * Every test suite counts: the app's under `src/`, the Worker's under `worker/` and this gate's
 * own under `tools/`. A criterion about the gate itself is cited by a gate test, and there is no
 * reason its citation should be worth less for that.
 *
 * @param {string} root Workspace root.
 * @returns {string} Every test file's contents, concatenated.
 */
function testContents(root) {
  /** @type {string[]} */
  const files = [];
  collectTestFiles(path.join(root, "src"), files);
  collectTestFiles(path.join(root, "worker"), files);
  collectTestFiles(path.join(root, "tools"), files);

  return files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
}

/**
 * Appends every `*.test.{ts,tsx,mjs}` file under `directory`, recursively, to `found`.
 *
 * @param {string} directory Directory to search.
 * @param {string[]} found Test files found so far, appended to.
 * @returns {void}
 */
function collectTestFiles(directory, found) {
  if (!fs.existsSync(directory)) {
    return;
  }

  const entries = fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      collectTestFiles(full, found);
    } else if (entry.isFile() && /\.test\.(ts|tsx|mjs)$/u.test(entry.name)) {
      found.push(full);
    }
  }
}
