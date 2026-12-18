import { describe, expect, it } from "vitest";
import type { Description } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import { footprintRect } from "./geometry.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "./complete-text.ts";

describe("complete diagram text", () => {
  it("0009-A9: footprintRect yields the tight bounding box and renderCompleteDiagramText renders it, or empty text for null", () => {
    expect(footprintRect(null)).toBeNull();
    expect(footprintRect({ min: { x: 2, y: 1 }, max: { x: 5, y: 3 } })).toEqual({
      x: 2,
      y: 1,
      width: 4,
      height: 3,
    });

    const description: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 2, y: 1 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };
    const session = new FakeSession({
      description,
      footprint: { min: { x: 2, y: 1 }, max: { x: 5, y: 3 } },
      renderText: () => "┌──┐\n│  │\n└──┘\n",
    });
    try {
      const footprint = session.footprint();
      expect(footprintRect(footprint)).toEqual({ x: 2, y: 1, width: 4, height: 3 });
      const rect = footprintRect(footprint);
      if (rect === null) {
        throw new Error("expected a footprint");
      }
      expect(renderCompleteDiagramText(session)).toBe(session.render(rect).text);
      expect(renderCompleteDiagramText(session)).toBe("┌──┐\n│  │\n└──┘\n");
    } finally {
      session.free();
    }

    const empty = new FakeSession({ footprint: null });
    try {
      expect(empty.footprint()).toBeNull();
      expect(renderCompleteDiagramText(empty)).toBe("");
    } finally {
      empty.free();
    }
  });
});

describe("formatDiagramAsMarkdown", () => {
  it("0022-A2: strips a single trailing newline on rendered diagrams without inserting a blank line", () => {
    const out = formatDiagramAsMarkdown("┌──┐\n│  │\n└──┘\n");
    expect(out).toBe("```text\n┌──┐\n│  │\n└──┘\n```");
    expect(out.endsWith("\n\n```")).toBe(false);
  });

  it("0022-A2: normalizes CRLF line endings and strips only one trailing newline", () => {
    expect(formatDiagramAsMarkdown("+--+\r\n|hi|\r\n+--+\r\n")).toBe(
      "```text\n+--+\n|hi|\n+--+\n```",
    );
    expect(formatDiagramAsMarkdown("line\n\n")).toBe("```text\nline\n\n```");
    expect(formatDiagramAsMarkdown("no trailing newline")).toBe(
      "```text\nno trailing newline\n```",
    );
  });

  it("0022-A2: wraps an empty string in an empty text fence", () => {
    expect(formatDiagramAsMarkdown("")).toBe("```text\n\n```");
  });

  it("0022-A2: keeps triple backticks for normal diagrams and widens the fence past embedded backtick runs", () => {
    expect(formatDiagramAsMarkdown("double `` backticks\n")).toBe(
      "```text\ndouble `` backticks\n```",
    );
    expect(formatDiagramAsMarkdown("box with ``` inside\n")).toBe(
      "````text\nbox with ``` inside\n````",
    );
    expect(formatDiagramAsMarkdown("four ```` backticks\n")).toBe(
      "`````text\nfour ```` backticks\n`````",
    );
  });
});
