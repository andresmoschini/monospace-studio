// The shape tests for the `spec` step: every problem `specProblems` knows how to report, produced
// in a scratch tree and read back, plus the well-formed trees that must report none.
//
// The fixtures are built from variables rather than written out, and the criterion references are
// interpolated rather than spelled, on purpose: this file is itself one of the test files the real
// step scans, and a literal reference written here would count as a citation of the real spec it
// happened to name. Building the string `${id}-${criterion}` at run time keeps the source clean of
// anything the scanner could mistake for a citation.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { specProblems } from "./spec.mjs";

/**
 * A spec's Markdown, well-formed unless the options say otherwise.
 *
 * @param {{id: string, frontmatterId?: string, status?: string, criteria?: string[], criteriaLines?: string[], omitSection?: string}} options What the spec should say.
 * @returns {string} The spec's contents.
 */
function specMarkdown(options) {
  const status = options.status ?? "draft";
  const frontmatterId = options.frontmatterId ?? options.id;
  const criteria =
    options.criteriaLines ??
    (options.criteria ?? ["the first outcome holds"]).map((text, at) => `- A${at + 1}: ${text}`);

  /** @type {string[]} */
  const sections = [
    `## Scope\n\nWhat this spec covers.`,
    `## Acceptance criteria\n\n${criteria.join("\n")}`,
    `## Out of scope\n\nWhat this spec does not cover.`,
  ].filter((section) => !section.startsWith(`## ${options.omitSection ?? ""}\n`));

  return (
    `---\nid: ${frontmatterId}\nstatus: ${status}\ntitle: A spec\n---\n\n` +
    `# ${options.id} — A spec\n\n${sections.join("\n\n")}\n`
  );
}

/**
 * A test file citing each of `id`'s criteria the way the convention asks: by reference, in its name.
 *
 * @param {string} id The spec id the tests cite.
 * @param {number} count How many criteria the tests cite.
 * @returns {string} The test file's contents.
 */
function citingTest(id, count) {
  const cases = Array.from({ length: count }, (_, at) => {
    const reference = `${id}-A${at + 1}`;
    return `it("${reference}: outcome ${at + 1} holds", () => {});`;
  });
  return `import { it } from "vitest";\n\n${cases.join("\n")}\n`;
}

/**
 * A scratch workspace holding `files`, cleaned up when the test ends.
 *
 * @param {import("node:test").TestContext} t The running test.
 * @param {Record<string, string>} files Relative path to contents, per file.
 * @returns {string} The scratch workspace root.
 */
function workspace(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "monospace-spec-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  for (const [relative, contents] of Object.entries(files)) {
    const full = path.join(root, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
  }

  return root;
}

const ID = "0007";
const SLUG_FILE = `${ID}-a-feature.md`;

test("an implemented spec cited by tests is well-formed", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({
      id: ID,
      status: "implemented",
      criteria: ["the first outcome holds", "the second outcome holds"],
    }),
    "src/feature.test.ts": citingTest(ID, 2),
  });

  assert.deepEqual(specProblems(root), []);
});

test("an implemented spec cited by a Worker test is well-formed", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({
      id: ID,
      status: "implemented",
      criteria: ["the first outcome holds", "the second outcome holds"],
    }),
    "worker/feature.test.ts": citingTest(ID, 2),
  });

  assert.deepEqual(specProblems(root), []);
});

test("a draft spec owes no test citations", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID }),
  });

  assert.deepEqual(specProblems(root), []);
});

test("a missing section is reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID, omitSection: "Out of scope" }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("Out of scope")),
    "the missing section should be named",
  );
});

test("an unknown status is reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID, status: "pending" }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("status")),
    "the unknown status should be named",
  );
});

test("a frontmatter id that disagrees with the filename is reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID, frontmatterId: "0008" }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("does not match")),
    "the disagreement should be named",
  );
});

test("criteria that skip a number are reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({
      id: ID,
      criteriaLines: ["- A1: the first outcome holds", "- A3: the third outcome holds"],
    }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("not sequential")),
    "the gap should be named",
  );
});

test("an accepted criterion that no test cites is reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({
      id: ID,
      status: "accepted",
      criteria: ["the first outcome holds", "the second outcome holds"],
    }),
    "src/feature.test.ts": citingTest(ID, 1),
  });

  const reference = `${ID}-A2`;
  assert.ok(
    specProblems(root).some((problem) => problem.includes(reference)),
    "the criterion no test cites should be named by its reference",
  );
});

test("a test citing a spec that does not exist is reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID }),
    "src/feature.test.ts": citingTest("0999", 1),
  });

  const reference = `${"0999"}-A1`;
  assert.ok(
    specProblems(root).some((problem) => problem.includes(reference)),
    "the dangling citation should be named by its reference",
  );
});

test("two specs with one id are reported", (t) => {
  const root = workspace(t, {
    [`specs/${SLUG_FILE}`]: specMarkdown({ id: ID }),
    [`specs/${ID}-another-feature.md`]: specMarkdown({ id: ID }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("duplicate")),
    "the duplicate should be named",
  );
});

test("a spec file without a numeric id is reported", (t) => {
  const root = workspace(t, {
    "specs/notes.md": specMarkdown({ id: ID }),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("NNNN-slug.md")),
    "the naming rule should be named",
  );
});

test("a missing specs directory is reported", (t) => {
  const root = workspace(t, {
    "src/feature.test.ts": citingTest(ID, 1),
  });

  assert.ok(
    specProblems(root).some((problem) => problem.includes("no such directory")),
    "the missing directory should be named",
  );
});
