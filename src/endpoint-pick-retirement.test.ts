import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), "utf8");
}

describe("endpoint pick mode retirement (spec 0046)", () => {
  it("0046-A2: legacy pick state, helpers, banner, markup, styles, and file are removed", () => {
    const sources = [
      "src/App.tsx",
      "src/editing/use-connector-editing.ts",
      "src/editing/use-shape-editing.ts",
      "src/editing/connector-endpoint.ts",
      "src/generation/use-generation-bridge.ts",
      "src/workspace/ConnectorEndpointEditor.tsx",
      "src/workspace/Toolbar.tsx",
      "src/workspace/WorkspaceShell.tsx",
      "src/workspace/workspace-view-model.ts",
      "src/workspace/shortcut-dispatch.ts",
    ];
    for (const file of sources) {
      const text = read(file);
      for (const token of [
        "endpointPick",
        "EndpointPick",
        "pickMode",
        "attachableTargetIds",
        "attachableTargets",
        "derivePickModeBanner",
        "defaultAttachAnchor",
        "isAttachableTargetShape",
        "Change target",
      ]) {
        expect(text, `${file} contains ${token}`).not.toContain(token);
      }
    }
    expect(read("src/workspace/WorkspaceShell.tsx")).not.toContain("connector-status");
    expect(read("src/styles/prompt.css")).not.toContain("connector-status");
    expect(read("eslint.config.ts")).not.toContain("pick-mode");
    expect(existsSync(join(process.cwd(), "src/editing/pick-mode.ts"))).toBe(false);
    expect(existsSync(join(process.cwd(), "src/editing/pick-mode.test.ts"))).toBe(false);
  });

  it("0046-A3: pickModeActive is removed from pointer and shortcut guards", () => {
    for (const file of [
      "src/canvas/pointer-machine.ts",
      "src/canvas/use-canvas-pointer.ts",
      "src/workspace/shortcut-dispatch.ts",
    ]) {
      expect(read(file), file).not.toContain("pickModeActive");
    }
  });

  it("0046-A4: architecture and CRAP baselines hold no ConnectorEndpointEditor entry and no new entries", () => {
    const architecture = JSON.parse(read("tools/architecture-baseline.json")) as {
      complexity: Record<string, number>;
      fanOut: Record<string, number>;
      hooks: Record<string, number>;
      layerViolations: unknown[];
    };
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
});
