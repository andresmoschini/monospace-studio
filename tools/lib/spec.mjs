// Check the shape of tracked specifications. Evidence per rule and preservation of the historical
// archive are review decisions; the gate does not read test names or compare historical revisions.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { cleanGitEnv, errorCode } from "./process.mjs";

const SPEC_FILENAME = /^specs\/(\d+)-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/u;
const LAST_LEGACY_ID = 53;
const LEGACY_STATUSES = ["implemented", "superseded"];
const STATUSES = ["draft", "agreed", "implemented", "abandoned"];
const FIELDS = ["status", "date", "decided", "implemented"];
const PR_REFERENCE = /^(?:"#\d+"|'#\d+')$/u;
const REQUIRED_SECTIONS = [
  "Why now",
  "Scope",
  "The decision",
  "Docs slice",
  "Public surface",
  "Behavior",
  "Examples",
  "What proves it",
  "Open questions",
];

/**
 * Check only paths Git tracks, including newly staged specs. Read their working-tree contents,
 * just like the rest of the gate.
 *
 * @param {string} root Workspace root.
 * @returns {boolean} Whether the step passed.
 */
export function check(root) {
  const files = execFileSync("git", ["ls-files", "-z", "--", "specs"], {
    cwd: root,
    encoding: "utf8",
    env: cleanGitEnv(),
  }).split("\0");
  const problems = specProblems(root, { files });

  for (const problem of problems) {
    process.stderr.write(`  - ${problem}\n`);
  }
  if (problems.length === 0) {
    console.log("every tracked spec is well-formed");
  }
  return problems.length === 0;
}

/**
 * @param {string} root Workspace root.
 * @param {{files?: string[]}} [options] Repository-relative paths; defaults to files on disk for scratch tests.
 * @returns {string[]} One entry per problem, each naming the file at fault.
 */
export function specProblems(root, options = {}) {
  const directory = path.join(root, "specs");
  const files =
    options.files ??
    (fs.existsSync(directory)
      ? fs
          .readdirSync(directory, { withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => `specs/${entry.name}`)
      : []);
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, string>} */
  const seenIds = new Map();

  for (const file of [...new Set(files)].sort()) {
    if (!file.endsWith(".md") || file === "specs/README.md") {
      continue;
    }
    const named = SPEC_FILENAME.exec(file);
    if (!named) {
      problems.push(`${file}: spec files are named specs/NNN-slug.md`);
      continue;
    }

    const digits = named[1];
    // A string key preserves exact identity even for numbers beyond JavaScript's safe integers.
    const id = digits.replace(/^0+/u, "");
    if (!id) {
      problems.push(`${file}: spec id must be positive`);
      continue;
    }
    const previousFile = seenIds.get(id);
    if (previousFile) {
      problems.push(`${file}: duplicate spec id ${id} (also used by ${previousFile})`);
    } else {
      seenIds.set(id, file);
    }

    try {
      const text = fs.readFileSync(path.join(root, file), "utf8");
      validateSpec(file, digits, Number(id) <= LAST_LEGACY_ID, text, problems);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") {
        throw error;
      }
      problems.push(`${file}: listed spec is missing from the working tree`);
    }
  }

  return problems;
}

/**
 * @param {string} file Spec path.
 * @param {string} digits The id as written in the filename.
 * @param {boolean} legacy Whether the spec uses the historical format.
 * @param {string} text The file's contents.
 * @param {string[]} problems Problems found so far.
 */
function validateSpec(file, digits, legacy, text, problems) {
  const lines = text.split(/\r?\n/u);
  const closing = lines.indexOf("---", 1);
  if (lines[0] !== "---") {
    problems.push(`${file}: missing frontmatter — the file must start with a \`---\` line`);
    return;
  }
  if (closing === -1) {
    problems.push(`${file}: frontmatter must end with a second \`---\` line`);
    return;
  }

  /** @type {Map<string, string>} */
  const fields = new Map();
  for (const line of lines.slice(1, closing)) {
    const field = /^([A-Za-z]+):\s*(.*?)\s*$/u.exec(line);
    if (!field) {
      if (!legacy && !/^\s*(?:#.*)?$/u.test(line)) {
        problems.push(`${file}: invalid frontmatter line: ${line}`);
      }
      continue;
    }

    const [, key, value] = field;
    if (fields.has(key)) {
      problems.push(`${file}: duplicate frontmatter field \`${key}\``);
    }
    if (!legacy && !FIELDS.includes(key)) {
      problems.push(`${file}: unknown frontmatter field \`${key}\``);
    }
    fields.set(key, value);
  }

  const status = fields.get("status");
  const allowedStatuses = legacy ? LEGACY_STATUSES : STATUSES;
  if (!status || !allowedStatuses.includes(status)) {
    problems.push(`${file}: status must be one of ${allowedStatuses.join(", ")}`);
  }

  if (legacy) {
    if (digits.length !== 4) {
      problems.push(`${file}: legacy spec filenames must use a four-digit id`);
    }
    if (fields.get("id") !== digits) {
      problems.push(`${file}: frontmatter id must match the filename id \`${digits}\``);
    }
    if (!fields.get("title")) {
      problems.push(`${file}: frontmatter requires a title`);
    }
    return;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/u.test(fields.get("date") ?? "")) {
    problems.push(`${file}: date must use YYYY-MM-DD`);
  }

  const decided = fields.get("decided");
  const settled = status === "agreed" || status === "implemented";
  if (status === "draft" && decided !== undefined) {
    problems.push(`${file}: decided is forbidden for draft specs`);
  } else if ((settled || decided !== undefined) && !PR_REFERENCE.test(decided ?? "")) {
    problems.push(`${file}: decided must be a quoted PR reference such as "#220"`);
  }

  const implemented = fields.get("implemented");
  if (status === "implemented") {
    if (!PR_REFERENCE.test(implemented ?? "")) {
      problems.push(`${file}: implemented must be a quoted PR reference such as "#221"`);
    }
  } else if (implemented !== undefined) {
    problems.push(`${file}: implemented is only allowed for implemented specs`);
  }

  if (settled && text.includes("_pending_")) {
    problems.push(`${file}: ${status} specs must not contain _pending_`);
  }
  validateHeadings(file, lines.slice(closing + 1), problems);
}

/**
 * @param {string} file Spec path.
 * @param {string[]} lines Markdown lines after the frontmatter.
 * @param {string[]} problems Problems found so far.
 */
function validateHeadings(file, lines, problems) {
  /** @type {Set<string>} */
  const sections = new Set();
  let hasTitle = false;
  let openFence = "";

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      const [, marker, rest] = fence;
      if (openFence) {
        if (marker.startsWith(openFence) && !rest.trim()) {
          openFence = "";
        }
      } else if (marker[0] === "~" || !rest.includes("`")) {
        openFence = marker;
      }
      continue;
    }
    if (openFence) {
      continue;
    }

    const heading = /^ {0,3}(#{1,2})(?:[ \t]+(.*)|$)/u.exec(line);
    if (!heading) {
      continue;
    }
    const [, level, text = ""] = heading;
    const title = text.replace(/(?:^|[ \t]+)#+[ \t]*$/u, "").trim();
    if (level === "#") {
      hasTitle ||= Boolean(title);
    } else if (!REQUIRED_SECTIONS.includes(title)) {
      problems.push(`${file}: unexpected H2 section \`## ${title}\``);
    } else if (sections.has(title)) {
      problems.push(`${file}: duplicate H2 section \`## ${title}\``);
    } else {
      sections.add(title);
    }
  }

  if (!hasTitle) {
    problems.push(`${file}: missing an H1 title (\`# Title\`)`);
  }
  for (const section of REQUIRED_SECTIONS) {
    if (!sections.has(section)) {
      problems.push(`${file}: missing a \`## ${section}\` section`);
    }
  }
}
