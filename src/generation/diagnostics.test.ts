import { describe, expect, it } from "vitest";
import { collectDiagnostics } from "./diagnostics.ts";

describe("generation diagnostics", () => {
  it("0011-A1 0006-A10: reports duplicate ids and invalid connector references", () => {
    const problems = collectDiagnostics({
      next_id: 5,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 1, at: { x: 6, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "connector",
          id: 2,
          from: {
            at: { kind: "reference", shape: 99, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 3, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 1, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    });

    expect(problems).toContain("Duplicate shape id 1");
    expect(problems).toContain("Connector 2 references missing shape 99");
    expect(problems).toContain("Connector 2 references connector shape 3");
  });

  it("0006-A10: reports negative coordinates, a small box, an overlong label and an alphanumeric fill", () => {
    const problems = collectDiagnostics({
      next_id: 5,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: -1, y: 0 },
          size: { width: 1, height: 3 },
          stroke: "light",
          fill: "a",
          text: "way too long",
        },
        {
          kind: "line",
          id: 2,
          at: { x: 0, y: -3 },
          len: 4,
          orientation: "horizontal",
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "point", x: -2, y: 1 },
            leaving: "right",
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "point", x: 5, y: 1 },
            leaving: "left",
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    });

    expect(problems).toContain("Box 1 is at negative coordinates");
    expect(problems).toContain("Box 1 is smaller than 2 by 2");
    expect(problems).toContain("Box 1 has a label line longer than the box interior");
    expect(problems).toContain("Box 1 has an alphanumeric fill glyph");
    expect(problems).toContain("Line 2 is at negative coordinates");
    expect(problems).toContain("Connector 3 has a point endpoint at negative coordinates");
  });

  it("0006-A10: reports vertical label overflow, mixing/unknown strokes, unknown symbol styles, and counts graphemes", () => {
    const problems = collectDiagnostics({
      next_id: 4,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light-heavy",
          text: "line1\nline2",
        },
        {
          kind: "box",
          id: 2,
          at: { x: 6, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
          // Two extended grapheme clusters (combining mark + ZWJ emoji) fit a 2-cell interior.
          text: "e\u{301}👩‍💻",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "triangle" },
          },
          stroke: "single",
        },
      ],
    });

    expect(problems).toContain("Box 1 has more label lines than fit inside the box");
    expect(problems).toContain('Box 1 uses unsupported or non-standalone stroke "light-heavy"');
    expect(problems).toContain('Connector 3 uses unsupported or non-standalone stroke "single"');
    expect(problems).toContain('Connector 3 uses unknown symbol style "triangle"');
    expect(problems).not.toContain("Box 2 has a label line longer than the box interior");
  });
});
