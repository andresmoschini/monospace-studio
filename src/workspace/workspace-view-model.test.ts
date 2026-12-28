import { describe, expect, it } from "vitest";
import { emptyOutcome } from "../canvas/viewport-outcome.ts";
import type { RenderOutcome } from "../canvas/viewport-outcome.ts";
import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import type { ActiveEndpointPick } from "../editing/connector-endpoint.ts";
import {
  deriveOwnersSummary,
  derivePickModeBanner,
  deriveSelectionFlags,
  deriveViewportDisplay,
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
        contentMin: { x: -1, y: 2 },
        extentCells: { width: 20, height: 12 },
        metrics: { charWidth: 8, lineHeight: 16 },
      }),
    );
    expect(display.renderedWindow).toEqual({ x: 2, y: 3, width: 10, height: 4 });
    expect(display.originX).toBe(2);
    expect(display.originY).toBe(3);
    expect(display.contentMinX).toBe(-1);
    expect(display.contentMinY).toBe(2);
    expect(display.rowCount).toBe(4);
    expect(display.colCount).toBe(10);
    expect(display.columnRuler).not.toBeNull();
    expect(display.rowRuler.length).toBeGreaterThan(0);
  });
});

describe("deriveSelectionFlags", () => {
  it("derives button flags, shape counts and attachment targets for a box selection", () => {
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
    expect(flags.boxCount).toBe(2);
    expect(flags.attachableTargetIds).toEqual([1, 2, 3]);
    expect(flags.editTextDisabled).toBe(false);
    expect(flags.rotateLineDisabled).toBe(true);
    expect(flags.addBoxDisabled).toBe(false);
    expect(flags.addLineDisabled).toBe(false);
    expect(flags.addConnectorDisabled).toBe(false);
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
    expect(flags.boxCount).toBe(0);
    expect(flags.attachableTargetIds).toEqual([]);
    expect(flags.editTextDisabled).toBe(true);
    expect(flags.rotateLineDisabled).toBe(true);
    expect(flags.addBoxDisabled).toBe(true);
    expect(flags.addLineDisabled).toBe(true);
    expect(flags.addConnectorDisabled).toBe(true);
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

describe("derivePickModeBanner", () => {
  it("returns null when no pick mode is active", () => {
    expect(
      derivePickModeBanner({
        addConnectorMode: false,
        connectorSourceId: null,
        activeEndpointPick: null,
      }),
    ).toBeNull();
  });

  it("describes both add-connector steps", () => {
    expect(
      derivePickModeBanner({
        addConnectorMode: true,
        connectorSourceId: null,
        activeEndpointPick: null,
      }),
    ).toBe("Click source box (Esc to cancel)");
    expect(
      derivePickModeBanner({
        addConnectorMode: true,
        connectorSourceId: 1,
        activeEndpointPick: null,
      }),
    ).toBe("Click target box (Esc to cancel)");
  });

  it("describes attach and retarget endpoint picks for both ends", () => {
    const picks: Array<[ActiveEndpointPick, string]> = [
      [{ end: "from", mode: "attach" }, "Click a box or line to attach From (Esc to cancel)"],
      [{ end: "to", mode: "attach" }, "Click a box or line to attach To (Esc to cancel)"],
      [
        { end: "from", mode: "retarget" },
        "Click a different box or line for From target (Esc to cancel)",
      ],
      [
        { end: "to", mode: "retarget" },
        "Click a different box or line for To target (Esc to cancel)",
      ],
    ];
    for (const [activeEndpointPick, expected] of picks) {
      expect(
        derivePickModeBanner({
          addConnectorMode: false,
          connectorSourceId: null,
          activeEndpointPick,
        }),
      ).toBe(expected);
    }
  });
});
