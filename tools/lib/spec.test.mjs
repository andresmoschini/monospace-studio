import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { cleanGitEnv } from "./process.mjs";
import { check, specProblems } from "./spec.mjs";

const LEGACY_FILE = "specs/0053-a-feature.md";
const LEGACY = "---\nid: 0053\nstatus: implemented\ntitle: A feature\n---\n";
const V2_FILE = "specs/220-a-feature.md";
const DRAFT = "status: draft\ndate: 2027-01-05";
const AGREED = 'status: agreed\ndate: 2027-01-05\ndecided: "#220"';
const IMPLEMENTED = 'status: implemented\ndate: 2027-01-05\ndecided: "#220"\nimplemented: "#221"';
const ABANDONED = "status: abandoned\ndate: 2027-01-05";
const V2_BODY = `# A feature

## Why now

## Scope

## The decision

## Docs slice

## Public surface

## Behavior

## Examples

## What proves it

## Open questions
`;

/** @param {string} fields */
function spec(fields, body = V2_BODY) {
  return `---\n${fields}\n---\n\n${body}`;
}

/**
 * @param {import("node:test").TestContext} t
 * @param {Record<string, string>} files
 * @returns {string} The temporary workspace root.
 */
function workspace(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "monospace spec "));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

test("legacy files need only matching id, title, and a terminal status; tests are not scanned", (t) => {
  const root = workspace(t, {
    [LEGACY_FILE]: LEGACY,
    "specs/0001-first.md": LEGACY.replace("0053", "0001").replace("implemented", "superseded"),
    "specs/0010-middle.md": LEGACY.replace("0053", "0010") + "_pending_\n",
    "src/feature.test.ts": 'it("9999-A1: a historical label", () => {});\n',
  });
  assert.deepEqual(specProblems(root), []);
});

/** @type {[string, string, string, RegExp][]} */
const invalidLegacy = [
  [
    "legacy draft",
    LEGACY_FILE,
    LEGACY.replace("implemented", "draft"),
    /status.*implemented, superseded/u,
  ],
  [
    "legacy accepted",
    LEGACY_FILE,
    LEGACY.replace("implemented", "accepted"),
    /status.*implemented, superseded/u,
  ],
  ["missing legacy status", LEGACY_FILE, LEGACY.replace("status: implemented\n", ""), /status/u],
  ["mismatched legacy id", LEGACY_FILE, LEGACY.replace("0053", "0052"), /id must match/u],
  [
    "legacy frontmatter id without leading zeros",
    LEGACY_FILE,
    LEGACY.replace("0053", "53"),
    /id must match/u,
  ],
  ["missing legacy id", LEGACY_FILE, LEGACY.replace("id: 0053\n", ""), /id must match/u],
  [
    "missing legacy title",
    LEGACY_FILE,
    LEGACY.replace("title: A feature\n", ""),
    /requires a title/u,
  ],
  ["empty legacy title", LEGACY_FILE, LEGACY.replace("A feature", ""), /requires a title/u],
  [
    "legacy filename without leading zeros",
    "specs/53-a-feature.md",
    LEGACY.replace("0053", "53"),
    /four-digit id/u,
  ],
  [
    "legacy filename with too many leading zeros",
    "specs/00053-a-feature.md",
    LEGACY.replace("0053", "00053"),
    /four-digit id/u,
  ],
];

for (const [name, file, text, diagnostic] of invalidLegacy) {
  test(name, (t) => {
    assert.match(specProblems(workspace(t, { [file]: text })).join("\n"), diagnostic);
  });
}

test("README and non-Markdown files are ignored; gaps and padded v2 ids are allowed", (t) => {
  const root = workspace(t, {
    [LEGACY_FILE]: LEGACY,
    [V2_FILE]: spec(DRAFT),
    "specs/0054-other-feature.md": spec(DRAFT),
    "specs/README.md": "A guide without frontmatter.\n",
    "specs/drawing.svg": "<svg />\n",
  });
  assert.deepEqual(specProblems(root), []);
});

test("duplicate numbers collide regardless of leading zeros or slug", (t) => {
  const root = workspace(t, {
    "specs/0054-a-feature.md": spec(DRAFT),
    "specs/0054-other-feature.md": spec(DRAFT),
    "specs/54-last-feature.md": spec(DRAFT),
    "specs/9007199254740992-large.md": spec(DRAFT),
    "specs/9007199254740993-large.md": spec(DRAFT),
  });
  assert.deepEqual(specProblems(root), [
    "specs/0054-other-feature.md: duplicate spec id 54 (also used by specs/0054-a-feature.md)",
    "specs/54-last-feature.md: duplicate spec id 54 (also used by specs/0054-a-feature.md)",
  ]);
});

test("malformed filenames and zero are rejected", (t) => {
  const root = workspace(t, {
    "specs/0000-template.md": LEGACY,
    "specs/220--feature.md": spec(DRAFT),
    "specs/221-Feature.md": spec(DRAFT),
    "specs/222-a_feature.md": spec(DRAFT),
    "specs/notes.md": spec(DRAFT),
  });
  assert.deepEqual(specProblems(root), [
    "specs/0000-template.md: spec id must be positive",
    "specs/220--feature.md: spec files are named specs/NNN-slug.md",
    "specs/221-Feature.md: spec files are named specs/NNN-slug.md",
    "specs/222-a_feature.md: spec files are named specs/NNN-slug.md",
    "specs/notes.md: spec files are named specs/NNN-slug.md",
  ]);
});

const lifecycleExamples = {
  draft: DRAFT,
  agreed: AGREED,
  implemented: IMPLEMENTED,
  "abandoned before agreement": ABANDONED,
  "abandoned after agreement": `${ABANDONED}\ndecided: "#220"`,
};

for (const [name, fields] of Object.entries(lifecycleExamples)) {
  test(`v2 accepts ${name}`, (t) => {
    assert.deepEqual(specProblems(workspace(t, { [V2_FILE]: spec(fields) })), []);
  });
}

test("v2 accepts single-quoted PRs, the same PR in both fields, and Windows line endings", (t) => {
  const text = spec(IMPLEMENTED.replaceAll('"', "'").replace("#221", "#220")).replaceAll(
    "\n",
    "\r\n",
  );
  assert.deepEqual(specProblems(workspace(t, { [V2_FILE]: text })), []);
});

/** @type {[string, string, RegExp][]} */
const invalidV2 = [
  ["missing opening delimiter", spec(DRAFT).slice(4), /missing frontmatter/u],
  ["missing closing delimiter", spec(DRAFT).replace("\n---", ""), /second `---`/u],
  ["missing status", spec("date: 2027-01-05"), /status must be one of/u],
  ["legacy status", spec(DRAFT.replace("draft", "superseded")), /status must be one of/u],
  ["unknown status", spec(DRAFT.replace("draft", "accepted")), /status must be one of/u],
  ["missing date", spec("status: draft"), /date must use YYYY-MM-DD/u],
  ["malformed date", spec(DRAFT.replace("01-05", "1-05")), /date must use YYYY-MM-DD/u],
  ["unknown field", spec(`${DRAFT}\nid: 220`), /unknown frontmatter field `id`/u],
  ["duplicate field", spec(`${DRAFT}\nstatus: draft`), /duplicate frontmatter field `status`/u],
  ["malformed field", spec(`${DRAFT}\nimplemented = "#221"`), /invalid frontmatter line/u],
  ["draft with decision", spec(`${DRAFT}\ndecided: "#220"`), /decided is forbidden/u],
  ["draft with empty decision", spec(`${DRAFT}\ndecided:`), /decided is forbidden/u],
  ["agreed without decision", spec(AGREED.replace(/\ndecided:.*/u, "")), /decided must be/u],
  [
    "implemented without decision",
    spec(IMPLEMENTED.replace(/\ndecided:.*/u, "")),
    /decided must be/u,
  ],
  [
    "implemented without building PR",
    spec(IMPLEMENTED.replace(/\nimplemented:.*/u, "")),
    /implemented must be/u,
  ],
];

for (const [name, fields] of Object.entries({
  draft: DRAFT,
  agreed: AGREED,
  abandoned: ABANDONED,
})) {
  invalidV2.push(
    [
      `${name} with building PR`,
      spec(`${fields}\nimplemented: "#221"`),
      /implemented is only allowed/u,
    ],
    [
      `${name} with empty building PR`,
      spec(`${fields}\nimplemented:`),
      /implemented is only allowed/u,
    ],
  );
}

for (const [name, reference] of Object.entries({
  unquoted: "#220",
  mismatched: `"#220'`,
  "missing quotes at the end": '"#220',
  "without a number": '"#"',
  "with a nonnumeric reference": '"#220a"',
  "without the number sign": '"220"',
  empty: "",
})) {
  invalidV2.push(
    [
      `agreed with ${name} decision PR`,
      spec(AGREED.replace('"#220"', reference)),
      /decided must be/u,
    ],
    [
      `abandoned with ${name} decision PR`,
      spec(`${ABANDONED}\ndecided: ${reference}`),
      /decided must be/u,
    ],
    [
      `implemented with ${name} building PR`,
      spec(IMPLEMENTED.replace('"#221"', reference)),
      /implemented must be/u,
    ],
  );
}

for (const [name, text, diagnostic] of invalidV2) {
  test(`v2 rejects ${name}`, (t) => {
    assert.match(specProblems(workspace(t, { [V2_FILE]: text })).join("\n"), diagnostic);
  });
}

test("only headings outside fenced code count, including after a longer closing fence", (t) => {
  const example = "\n   ~~~~markdown\n## Invented\n~~~\n## Also invented\n~~~~~\n";
  const body = V2_BODY.replace("## Open questions", `${example}\n## Open questions`);
  assert.deepEqual(specProblems(workspace(t, { [V2_FILE]: spec(DRAFT, body) })), []);
});

test("v2 cannot use fenced examples as its H1 or any of its nine H2s", (t) => {
  const body = `\`\`\`\`markdown\n\`\`\`\n${V2_BODY}\`\`\`\`\n`;
  const problems = specProblems(workspace(t, { [V2_FILE]: spec(DRAFT, body) }));
  assert.equal(problems.length, 10);
  assert.match(problems[0], /missing an H1 title/u);
  for (const heading of V2_BODY.matchAll(/^## .*$/gmu)) {
    assert.ok(
      problems.some((problem) => problem.includes(`\`${heading[0]}\``)),
      heading[0],
    );
  }
});

test("v2 rejects an extra or duplicate H2 and accepts H3s", (t) => {
  const body = `${V2_BODY}\n### Detail\n\n## Scope\n\n## Extras\n`;
  assert.deepEqual(specProblems(workspace(t, { [V2_FILE]: spec(DRAFT, body) })), [
    `${V2_FILE}: duplicate H2 section \`## Scope\``,
    `${V2_FILE}: unexpected H2 section \`## Extras\``,
  ]);
});

for (const [name, fields] of Object.entries({ draft: DRAFT, abandoned: ABANDONED })) {
  test(`v2 allows _pending_ in ${name}`, (t) => {
    const body = V2_BODY.replace("## The decision", "## The decision\n\n_pending_");
    assert.deepEqual(specProblems(workspace(t, { [V2_FILE]: spec(fields, body) })), []);
  });
}

for (const [status, fields] of Object.entries({ agreed: AGREED, implemented: IMPLEMENTED })) {
  test(`v2 rejects _pending_ anywhere in ${status}`, (t) => {
    const examples = [
      spec(`${fields}\n# _pending_`),
      spec(fields, V2_BODY.replace("## The decision", "## The decision\n\n_pending_")),
      spec(fields, `${V2_BODY}\n_pending_\n`),
      spec(fields, V2_BODY.replace("## Examples", "## Examples\n\n```text\n_pending_\n```")),
    ];
    for (const text of examples) {
      const root = workspace(t, { [V2_FILE]: text });
      assert.deepEqual(specProblems(root), [
        `${V2_FILE}: ${status} specs must not contain _pending_`,
      ]);
    }
  });
}

test("check discovers staged files with Git and ignores the same file while untracked", (t) => {
  const untracked = "specs/untracked draft.md";
  const root = workspace(t, {
    [LEGACY_FILE]: LEGACY,
    [untracked]: "An unfinished draft.\n",
    "specs/README.md": "A guide without frontmatter.\n",
  });
  /** @type {import("node:child_process").ExecFileSyncOptions} */
  const options = { cwd: root, env: cleanGitEnv(), stdio: "pipe" };
  execFileSync("git", ["init", "-q"], options);
  execFileSync("git", ["add", "--", LEGACY_FILE, "specs/README.md"], options);
  t.mock.method(console, "log", () => {});
  const stderr = t.mock.method(process.stderr, "write", () => true);

  assert.equal(check(root), true);
  assert.equal(stderr.mock.callCount(), 0);

  execFileSync("git", ["add", "--", untracked], options);
  assert.equal(check(root), false);
  assert.deepEqual(stderr.mock.calls[0].arguments, [
    `  - ${untracked}: spec files are named specs/NNN-slug.md\n`,
  ]);
});

test("an injected list is authoritative and reports files missing on disk", (t) => {
  const root = workspace(t, { [LEGACY_FILE]: LEGACY, "specs/notes.md": "Notes." });
  assert.deepEqual(specProblems(root, { files: [LEGACY_FILE, V2_FILE] }), [
    `${V2_FILE}: listed spec is missing from the working tree`,
  ]);
});
