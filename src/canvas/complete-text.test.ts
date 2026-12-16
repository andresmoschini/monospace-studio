import { describe, expect, it } from "vitest";
import type { Description } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import { footprintRect } from "./geometry.ts";
import { renderCompleteDiagramText } from "./complete-text.ts";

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
