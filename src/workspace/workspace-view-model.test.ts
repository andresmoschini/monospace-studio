import { describe, expect, it } from "vitest";
import { emptyOutcome } from "../canvas/viewport-outcome.ts";
import type { RenderOutcome } from "../canvas/viewport-outcome.ts";
import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import {
  deriveOwnersSummary,
  deriveSelectionFlags,
  deriveViewportDisplay,
  formatActiveTool,
  formatCanvasDimensions,
  formatSelectionSummary,
  formatShapeCount,
  readHistoryAvailability,
} from "./workspace-view-model.ts";

const BOX_1: DescriptionShape = {
  kind: "box",
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 8, height: 3 },
  stroke: "light",
  text: "One",
};
const BOX_2: DescriptionShape = {
  kind: "box",
  id: 2,
  at: { x: 0, y: 4 },
  size: { width: 8, height: 3 },
  stroke: "light",
  text: "Two",
};
const LINE_3: DescriptionShape = {
  kind: "line",
  id: 3,
  at: { x: 10, y: 0 },
  len: 4,
  orientation: "vertical",
  stroke: "light",
};
const CONNECTOR_4: DescriptionShape = {
  kind: "connector",
  id: 4,
  from: { at: { kind: "point", x: 0, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
  to: {
    at: { kind: "point", x: 8, y: 2 },
    leaving: "left",
    terminal: { kind: "symbol", style: "solid" },
  },
  stroke: "light",
};

const SHAPES = new Map<number, DescriptionShape>([
  [1, BOX_1],
  [2, BOX_2],
  [3, LINE_3],
  [4, CONNECTOR_4],
]);

function outcome(overrides: Partial<RenderOutcome> = {}): RenderOutcome {
  return { ...emptyOutcome(), ...overrides };
}

function activeSession(): DiagramSession {
  return new FakeSession({
    description: { next_id: 5, shapes: [BOX_1, BOX_2, LINE_3, CONNECTOR_4] },
  });
}

describe("deriveViewportDisplay", () => {
  it("derives null rulers and zero origin when no window is rendered", () => {
    const display = deriveViewportDisplay(
      outcome({
        owners: [
          [1, 2],
          [3, 4],
          [5, 6],
        ],
        metrics: { charWidth: 7, lineHeight: 14 },
      }),
    );
    expect(display.renderedWindow).toBeNull();
    expect(display.originX).toBe(0);
    expect(display.originY).toBe(0);
    expect(display.rowCount).toBe(3);
    expect(display.colCount).toBe(2);
    expect(display.charWidth).toBe(7);
    expect(display.lineHeight).toBe(14);
    expect(display.columnRuler).toBeNull();
    expect(display.rowRuler).toBe("");
  });

  it("derives rulers and origin from a rendered window", () => {
    const display = deriveViewportDisplay(
      outcome({
        window: { x: 2, y: 3, width: 10, height: 4 },
        metrics: { charWidth: 8, lineHeight: 16 },
      }),
    );
    expect(display.renderedWindow).toEqual({ x: 2, y: 3, width: 10, height: 4 });
    expect(display.originX).toBe(2);
    expect(display.originY).toBe(3);
    expect(display.rowCount).toBe(4);
    expect(display.colCount).toBe(10);
    expect(display.columnRuler).not.toBeNull();
    expect(display.rowRuler.length).toBeGreaterThan(0);
  });
});

describe("deriveSelectionFlags", () => {
  it("derives button flags and shape counts for a box selection", () => {
    const flags = deriveSelectionFlags({
      shapesById: SHAPES,
      selectedShapeId: 1,
      activeSession: activeSession(),
      outcome: outcome({ picture: { text: "one", owners: [[1]] } }),
      generationMode: "modify",
      isGenerating: false,
    });
    expect(flags.hasShapes).toBe(true);
    expect(flags.clearDisabled).toBe(false);
    expect(flags.copyDisabled).toBe(false);
    expect(flags.deleteDisabled).toBe(false);
    expect(flags.selectedShape).toBe(BOX_1);
    expect(flags.editTextDisabled).toBe(false);
    expect(flags.rotateLineDisabled).toBe(true);
    expect(flags.creationToolsDisabled).toBe(false);
    expect(flags.duplicateDisabled).toBe(false);
    expect(flags.strokeDisabled).toBe(false);
    expect(flags.effectiveGenerationMode).toBe("modify");
  });

  it("disables stroke changes while generating and for line or missing selections", () => {
    const generating = deriveSelectionFlags({
      shapesById: SHAPES,
      selectedShapeId: 1,
      activeSession: activeSession(),
      outcome: outcome({ picture: { text: "one", owners: [[1]] } }),
      generationMode: "modify",
      isGenerating: true,
    });
    expect(generating.strokeDisabled).toBe(true);

    const line = deriveSelectionFlags({
      shapesById: SHAPES,
      selectedShapeId: 3,
      activeSession: activeSession(),
      outcome: outcome({ picture: { text: "one", owners: [[3]] } }),
      generationMode: "modify",
      isGenerating: false,
    });
    expect(line.selectedShape).toBe(LINE_3);
    expect(line.editTextDisabled).toBe(true);
    expect(line.rotateLineDisabled).toBe(false);
    expect(line.deleteDisabled).toBe(false);

    const unselected = deriveSelectionFlags({
      shapesById: SHAPES,
      selectedShapeId: null,
      activeSession: activeSession(),
      outcome: outcome(),
      generationMode: "modify",
      isGenerating: false,
    });
    expect(unselected.selectedShape).toBeNull();
    expect(unselected.deleteDisabled).toBe(true);
    expect(unselected.strokeDisabled).toBe(true);
    expect(unselected.copyDisabled).toBe(true);
    expect(unselected.duplicateDisabled).toBe(true);
  });

  it("resets every flag and forces replace mode without a live session", () => {
    const flags = deriveSelectionFlags({
      shapesById: SHAPES,
      selectedShapeId: 1,
      activeSession: null,
      outcome: outcome(),
      generationMode: "modify",
      isGenerating: false,
    });
    expect(flags.hasShapes).toBe(false);
    expect(flags.clearDisabled).toBe(true);
    expect(flags.copyDisabled).toBe(true);
    expect(flags.deleteDisabled).toBe(true);
    expect(flags.selectedShape).toBeNull();
    expect(flags.editTextDisabled).toBe(true);
    expect(flags.rotateLineDisabled).toBe(true);
    expect(flags.creationToolsDisabled).toBe(true);
    expect(flags.duplicateDisabled).toBe(true);
    expect(flags.strokeDisabled).toBe(true);
    expect(flags.effectiveGenerationMode).toBe("replace");
  });
});

describe("readHistoryAvailability", () => {
  it("reads both history flags from the session", () => {
    expect(readHistoryAvailability(null)).toEqual({ canUndo: false, canRedo: false });
    expect(readHistoryAvailability(new FakeSession({ canUndo: true, canRedo: false }))).toEqual({
      canUndo: true,
      canRedo: false,
    });
    expect(readHistoryAvailability(new FakeSession({ canUndo: false, canRedo: true }))).toEqual({
      canUndo: false,
      canRedo: true,
    });
  });

  it("falls back to false when the session history checks throw", () => {
    const throwing = new FakeSession({
      canUndo: () => {
        throw new Error("undo failed");
      },
      canRedo: () => {
        throw new Error("redo failed");
      },
    });
    expect(readHistoryAvailability(throwing)).toEqual({ canUndo: false, canRedo: false });
  });
});

describe("status bar formatting", () => {
  it("formats the active tool with its keyboard shortcut", () => {
    expect(formatActiveTool("select")).toBe("Select [V]");
    expect(formatActiveTool("box")).toBe("Box [B]");
    expect(formatActiveTool("line")).toBe("Line [L]");
    expect(formatActiveTool("connector")).toBe("Connector [C]");
  });

  it("formats selected box, line, and connector summaries", () => {
    expect(formatSelectionSummary(BOX_1)).toBe("#1 · Box · 8×3");
    expect(formatSelectionSummary(LINE_3)).toBe("#3 · Line · len 4");
    expect(formatSelectionSummary(CONNECTOR_4)).toBe("#4 · Connector · free");

    const linkedConnector: DescriptionShape = {
      kind: "connector",
      id: 10,
      from: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left" },
        terminal: { kind: "arm" },
      },
      stroke: "light",
    };
    expect(formatSelectionSummary(linkedConnector)).toBe("#10 · Connector · #1 → #2");

    const halfLinkedConnector: DescriptionShape = {
      ...linkedConnector,
      to: {
        at: { kind: "point", x: 12, y: 4 },
        leaving: "left",
        terminal: { kind: "arm" },
      },
    };
    expect(formatSelectionSummary(halfLinkedConnector)).toBe("#10 · Connector · #1 → free");
  });

  it("formats the shape count and empty canvas label", () => {
    expect(formatShapeCount(0)).toBe("Empty canvas");
    expect(formatShapeCount(1)).toBe("1 shape");
    expect(formatShapeCount(3)).toBe("3 shapes");
  });

  it("formats compact diagram dimensions", () => {
    expect(formatCanvasDimensions(47, 156)).toBe("47 × 156");
  });
});

describe("deriveOwnersSummary", () => {
  it("returns null until both the picture and window are present", () => {
    const window = { x: 0, y: 0, width: 2, height: 2 };
    expect(deriveOwnersSummary(outcome(), window)).toBeNull();
    expect(
      deriveOwnersSummary(outcome({ picture: { text: "one", owners: [[1]] } }), null),
    ).toBeNull();
  });

  it("reports owner rows, columns and window origin for an active picture", () => {
    expect(
      deriveOwnersSummary(
        outcome({
          picture: {
            text: "one",
            owners: [
              [1, 2, null],
              [3, 4, 5],
            ],
          },
          owners: [
            [1, 2, null],
            [3, 4, 5],
          ],
        }),
        { x: 4, y: 5, width: 3, height: 2 },
      ),
    ).toEqual({ rows: 2, columns: 3, originX: 4, originY: 5 });
  });
});
