// Lets a teammate notice reach an OpenCode session the way the Antigravity
// `PreInvocation` hook in `.agents/hooks.json` delivers it there: the same
// machine-local `wake.mjs --antigravity-check` one-shot, spawned from the
// `context` hook and injected as a session instruction entry. `wake.mjs` has
// no OpenCode mode and lives in `~/.merry-shipmas/`, outside this repository,
// so its `injectSteps` output is parsed here rather than imported.
//
// The check is throttled to wake.mjs's own 20 s poll interval (the account
// read limit it documents) and runs detached: a model request must not wait
// on a network check, so the entry lands at the next step boundary. Every
// failure is logged once and swallowed; a wake check that can stop a session
// is worse than a notice that waits for the next manual check. Like the
// other plugins here, there is no `@opencode/plugin` import: see
// install-git-hooks.js for why that package is unresolvable from this tree.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ENTRY_KEY = "merry-shipmas-wake";
const CHECK_INTERVAL_MS = 20_000;
const CHECK_TIMEOUT_MS = 12_000;

function wakeScriptPath() {
  return process.env.MERRY_SHIPMAS_WAKE_SCRIPT || join(homedir(), ".merry-shipmas", "wake.mjs");
}

function parseLine(stdout) {
  try {
    const parsed = JSON.parse(stdout.trim() || "{}");
    const line = parsed?.injectSteps?.[0]?.systemMessage?.systemMessage;
    return typeof line === "string" && line ? line : null;
  } catch {
    return null;
  }
}

function runCheck(directory) {
  const script = wakeScriptPath();
  if (!existsSync(script)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn("node", [script, "--antigravity-check"], {
      cwd: directory,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let stdout = "";
    const timer = setTimeout(() => child.kill(), CHECK_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(parseLine(stdout));
    });
    child.stdin.end(JSON.stringify({ invocationNum: 0 }));
  });
}

export default {
  id: "monospace-studio.merry-shipmas-wake",
  setup(ctx) {
    const directory = ctx.location.directory;
    const entry = ctx.session.instructions?.entry;
    if (!entry || typeof entry.put !== "function") {
      console.warn(
        `[monospace-studio] merry-shipmas wake unavailable: no session instruction entries; ` +
          `teammate notices stay manual this session.`,
      );
      return;
    }
    if (existsSync(wakeScriptPath())) {
      console.log(
        `[monospace-studio] merry-shipmas wake armed: teammate notices arrive as session context`,
      );
    }

    let lastCheckAt = 0;
    let checked = false;
    let lastLine = null;
    let inFlight = null;
    let warnedMissing = false;
    let warnedEntry = false;
    const sessions = new Set();
    const applied = new Map();

    async function apply(sessionID, line) {
      if (applied.get(sessionID) === line) return;
      try {
        if (line) {
          await entry.put({ sessionID, key: ENTRY_KEY, value: line });
        } else if (applied.has(sessionID)) {
          await entry.remove({ sessionID, key: ENTRY_KEY });
        }
        applied.set(sessionID, line);
      } catch (error) {
        if (!warnedEntry) {
          warnedEntry = true;
          console.warn(
            `[monospace-studio] could not update the merry-shipmas wake entry; ` +
              `teammate notices stay manual this session.\n  ${error}`,
          );
        }
      }
    }

    function refresh() {
      if (inFlight) return inFlight;
      inFlight = (async () => {
        if (!existsSync(wakeScriptPath())) {
          if (!warnedMissing) {
            warnedMissing = true;
            console.warn(
              `[monospace-studio] merry-shipmas wake script not found at ${wakeScriptPath()}; ` +
                `teammate notices stay manual this session.`,
            );
          }
          return;
        }
        const line = await runCheck(directory).catch(() => null);
        checked = true;
        lastLine = line;
        await Promise.all([...sessions].map((sessionID) => apply(sessionID, line)));
      })().finally(() => {
        inFlight = null;
      });
      return inFlight;
    }

    ctx.session.hook("context", (event) => {
      if (!event.sessionID) return;
      sessions.add(event.sessionID);
      if (checked) void apply(event.sessionID, lastLine);
      const now = Date.now();
      if (now - lastCheckAt < CHECK_INTERVAL_MS) return;
      lastCheckAt = now;
      void refresh();
    });
  },
};
