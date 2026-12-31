import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), "utf8");
}

describe("Wave U1 UI chrome architecture budget (spec 0049)", () => {
  it("0049-A12: architecture and CRAP baselines hold zero entries and Toolbar stays within CC 20", () => {
    const architecture = JSON.parse(read("tools/architecture-baseline.json")) as {
      thresholds: { cyclomaticComplexity: number; fanOut: number; hooks: number };
      complexity: Record<string, number>;
      fanOut: Record<string, number>;
      hooks: Record<string, number>;
      layerViolations: unknown[];
    };
    expect(architecture.thresholds.cyclomaticComplexity).toBe(20);
    expect(architecture.complexity).toEqual({});
    expect(architecture.fanOut).toEqual({});
    expect(architecture.hooks).toEqual({});
    expect(architecture.layerViolations).toEqual([]);

    const crap = JSON.parse(read("tools/crap-baseline.json")) as {
      ceiling: number;
      functions: Record<string, number>;
    };
    expect(crap.ceiling).toBe(30);
    expect(crap.functions).toEqual({});
  });

  it("0049-A12: historical specs 0008, 0012, 0018, 0026, 0035 and 0036 are superseded and spec 0049 is implemented", () => {
    for (const file of [
      "0008-select-move-undo-redo.md",
      "0012-clear-canvas.md",
      "0018-prompt-bar-ergonomics.md",
      "0026-new-empty-diagram.md",
      "0035-starter-prompt-starts-fresh.md",
      "0036-resize-selected-shape.md",
    ]) {
      expect(read(join("specs", file)), file).toMatch(/^---[\s\S]*\nstatus: superseded\n/u);
    }
    expect(read("specs/0049-studio-ui-chrome-and-ai.md")).toMatch(
      /^---[\s\S]*\nstatus: implemented\n/u,
    );
  });
});
