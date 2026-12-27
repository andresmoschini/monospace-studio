import { describe, expect, it } from "vitest";
import type { DescriptionConnectorShape } from "../session/diagram-session.ts";
import {
  ANCHOR_OPTIONS,
  EXIT_OPTIONS,
  endpointSummary,
  tipSelectOptions,
  tipValueForTerminal,
} from "./connector-endpoint-options.ts";

describe("connector endpoint options (spec 0033)", () => {
  it("0033-A1: describes read-only summaries", () => {
    const reference = {
      at: { kind: "reference" as const, shape: 7, anchor: "left" as const },
      terminal: { kind: "arm" as const },
    };
    const point = {
      at: { kind: "point" as const, x: -2, y: 5 },
      leaving: "down" as const,
      terminal: { kind: "symbol" as const, style: "solid" },
    };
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
});
