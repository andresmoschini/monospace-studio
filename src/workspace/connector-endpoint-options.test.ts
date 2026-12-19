import { describe, expect, it } from "vitest";
import type { DescriptionConnectorShape, DescriptionShape } from "../session/diagram-session.ts";
import {
  ANCHOR_OPTIONS,
  buildDetachEndpointCommand,
  buildHangCommand,
  buildDetachAndHangCommands,
  buildInvertTerminalsCommand,
  buildSetEndpointLeavingCommand,
  buildSetEndpointTerminalCommand,
  defaultAttachAnchor,
  endpointKind,
  endpointSummary,
  EXIT_OPTIONS,
  isAttachableTargetShape,
  isSingleGrapheme,
  SYMBOL_STYLES,
  tipSelectOptions,
  tipValueForTerminal,
} from "./connector-endpoint-options.ts";

function referenceEndpoint(shape = 1, anchor: "top" | "right" | "bottom" | "left" = "right") {
  return {
    at: { kind: "reference" as const, shape, anchor },
    terminal: { kind: "arm" as const },
  };
}

function pointEndpoint(x = 4, y = 2) {
  return {
    at: { kind: "point" as const, x, y },
    leaving: "down" as const,
    terminal: { kind: "symbol" as const, style: "solid" },
  };
}

describe("connector endpoint helpers (spec 0033)", () => {
  it("0033-A1: describes endpoint kind and read-only summaries", () => {
    const reference = referenceEndpoint(7, "left");
    const point = pointEndpoint(-2, 5);
    expect(endpointKind(reference)).toBe("reference");
    expect(endpointKind(point)).toBe("point");
    expect(endpointSummary(reference)).toBe("Attached · shape 7");
    expect(endpointSummary(point)).toBe("Free point (-2, 5)");
  });

  it("0033-A1 0033-A2: lists exact anchor and exit options in order", () => {
    expect(ANCHOR_OPTIONS).toEqual([
      { value: "top", label: "Top" },
      { value: "right", label: "Right" },
      { value: "bottom", label: "Bottom" },
      { value: "left", label: "Left" },
    ]);
    expect(EXIT_OPTIONS).toEqual([
      { value: "up", label: "Up" },
      { value: "right", label: "Right" },
      { value: "down", label: "Down" },
      { value: "left", label: "Left" },
    ]);
  });

  it("0033-A3: lists exact tip options for arm, seven symbol styles and custom glyph", () => {
    expect(SYMBOL_STYLES).toEqual([
      "solid",
      "outline",
      "arrow",
      "ascii",
      "solid-pointer",
      "small-solid",
      "small-outline",
    ]);
    const options = tipSelectOptions({ kind: "arm" });
    expect(options.map((option) => [option.value, option.label, option.disabled])).toEqual([
      ["arm", "None / Arm", false],
      ["symbol:solid", "Solid", false],
      ["symbol:outline", "Outline", false],
      ["symbol:arrow", "Arrow", false],
      ["symbol:ascii", "ASCII", false],
      ["symbol:solid-pointer", "Solid pointer", false],
      ["symbol:small-solid", "Small solid", false],
      ["symbol:small-outline", "Small outline", false],
      ["glyph", "Custom glyph", false],
    ]);
    expect(options.find((option) => option.value === "arm")?.terminal).toEqual({ kind: "arm" });
    expect(options.find((option) => option.value === "symbol:solid")?.terminal).toEqual({
      kind: "symbol",
      style: "solid",
    });
    expect(options.find((option) => option.value === "glyph")?.terminal).toBe("custom");
    expect(tipValueForTerminal({ kind: "arm" })).toBe("arm");
    expect(tipValueForTerminal({ kind: "glyph", glyph: "@" })).toBe("glyph");
    expect(tipValueForTerminal({ kind: "symbol", style: "small-solid" })).toBe(
      "symbol:small-solid",
    );
  });

  it("0033-A1 0033-A3: adds a selected disabled fallback for an unknown symbol style", () => {
    const unknown: DescriptionConnectorShape["from"] = {
      at: { kind: "point", x: 0, y: 0 },
      leaving: "left",
      terminal: { kind: "symbol", style: "weird" },
    };
    expect(tipValueForTerminal(unknown.terminal)).toBe("symbol:weird");
    const options = tipSelectOptions(unknown.terminal);
    expect(options[0]).toEqual({
      value: "symbol:weird",
      label: "Unknown: weird",
      terminal: null,
      disabled: true,
    });
    expect(options.slice(1).every((option) => !option.disabled)).toBe(true);
  });

  it("0033-A3: validates exactly one grapheme cluster", () => {
    expect(isSingleGrapheme("A")).toBe(true);
    expect(isSingleGrapheme("👨‍👩‍👧‍👦")).toBe(true);
    expect(isSingleGrapheme("e\u0301")).toBe(true);
    expect(isSingleGrapheme("")).toBe(false);
    expect(isSingleGrapheme("ab")).toBe(false);
    expect(isSingleGrapheme("✨✨")).toBe(false);
  });

  it("0033-A2 0033-A3 0033-A4 0033-A5: builds exact connector commands and detach+hang sequence", () => {
    expect(buildSetEndpointLeavingCommand(3, "from", "up")).toEqual({
      kind: "setEndpointLeaving",
      id: 3,
      end: "from",
      leaving: "up",
    });
    expect(
      buildSetEndpointTerminalCommand(3, "to", { kind: "symbol", style: "solid-pointer" }),
    ).toEqual({
      kind: "setEndpointTerminal",
      id: 3,
      end: "to",
      terminal: { kind: "symbol", style: "solid-pointer" },
    });
    expect(buildSetEndpointTerminalCommand(3, "from", { kind: "glyph", glyph: "@" })).toEqual({
      kind: "setEndpointTerminal",
      id: 3,
      end: "from",
      terminal: { kind: "glyph", glyph: "@" },
    });
    expect(buildInvertTerminalsCommand(3)).toEqual({ kind: "invertTerminals", id: 3 });
    expect(buildDetachEndpointCommand(3, "to")).toEqual({
      kind: "detachEndpoint",
      id: 3,
      end: "to",
    });
    expect(buildHangCommand(3, "to", 9, "bottom")).toEqual({
      kind: "hang",
      id: 3,
      end: "to",
      target: 9,
      anchor: "bottom",
    });
    expect(buildDetachAndHangCommands(3, "to", 9, "left")).toEqual([
      { kind: "detachEndpoint", id: 3, end: "to" },
      { kind: "hang", id: 3, end: "to", target: 9, anchor: "left" },
    ]);
  });
});

describe("connector attach and retarget helpers (spec 0038)", () => {
  it("0038-A1 0038-A2 0038-A3: accepts only box and line shapes as attachable targets", () => {
    const box: DescriptionShape = {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 4, height: 3 },
      stroke: "light",
    };
    const line: DescriptionShape = {
      kind: "line",
      id: 2,
      at: { x: 6, y: 0 },
      len: 4,
      orientation: "vertical",
      stroke: "light",
    };
    const connector: DescriptionShape = {
      kind: "connector",
      id: 3,
      from: referenceEndpoint(1, "right"),
      to: pointEndpoint(6, 1),
      stroke: "light",
    };
    expect(isAttachableTargetShape(box)).toBe(true);
    expect(isAttachableTargetShape(line)).toBe(true);
    expect(isAttachableTargetShape(connector)).toBe(false);
  });

  it("0038-A2 0038-A3: picks opposite anchor for free points and preserves reference anchor", () => {
    const cases: readonly [leaving: "right" | "left" | "down" | "up", expected: string][] = [
      ["right", "left"],
      ["left", "right"],
      ["down", "top"],
      ["up", "bottom"],
    ];
    for (const [leaving, expected] of cases) {
      expect(
        defaultAttachAnchor({
          at: { kind: "point", x: 0, y: 0 },
          leaving,
          terminal: { kind: "arm" },
        }),
      ).toBe(expected);
    }
    expect(defaultAttachAnchor(referenceEndpoint(1, "top"))).toBe("top");
    expect(defaultAttachAnchor(referenceEndpoint(1, "right"))).toBe("right");
    expect(defaultAttachAnchor(referenceEndpoint(1, "bottom"))).toBe("bottom");
    expect(defaultAttachAnchor(referenceEndpoint(1, "left"))).toBe("left");
  });
});
