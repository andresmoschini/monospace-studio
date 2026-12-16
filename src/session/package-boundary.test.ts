import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

function collectSourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectSourceFiles(full));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.includes(".test.")
    ) {
      found.push(full);
    }
  }
  return found;
}

describe("session package boundary", () => {
  it("0010-A1: only the WASM adapter imports the MonospaceSession value and package types stay behind the port", () => {
    const srcRoot = join(process.cwd(), "src");
    const files = collectSourceFiles(srcRoot);
    const relativeOf = (file: string): string => relative(srcRoot, file).split(sep).join("/");

    const packageImporters = files
      .filter((file) => /from\s+["']monospace-wasm["']/.test(readFileSync(file, "utf8")))
      .map(relativeOf)
      .sort();
    const valueImporters = files
      .filter((file) =>
        /import\s*\{[^}]*\bMonospaceSession\b[^}]*\}\s*from\s*["']monospace-wasm["']/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map(relativeOf)
      .sort();

    expect(packageImporters).toEqual(["session/diagram-session.ts", "session/wasm-session.ts"]);
    expect(valueImporters).toEqual(["session/wasm-session.ts"]);
  });
});
