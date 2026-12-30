import { useCallback, useState } from "react";
import type {
  DescriptionShape,
  DiagramSession,
  RenderedPicture,
  WindowRect,
} from "../session/diagram-session.ts";
import { shapeIdAtCell } from "../canvas/selection.ts";
import { runConnectorAnchorChange, runConnectorCommand } from "./connector-commands.ts";
import type { ConnectorCommandRuntime } from "./connector-commands.ts";
import {
  buildDetachEndpointCommand,
  buildHangCommand,
  buildInvertTerminalsCommand,
  buildMoveEndpointCommand,
  buildResetEndpointCommand,
  buildSetEndpointLeavingCommand,
  buildSetEndpointTerminalCommand,
  defaultAttachAnchor,
  isAttachableTargetShape,
  type ActiveEndpointPick,
  type ConnectorAnchor,
  type ConnectorDelta,
  type ConnectorDirection,
  type ConnectorEnd,
  type ConnectorTerminal,
  type EndpointPickMode,
} from "./connector-endpoint.ts";
import { canStartEndpointPick } from "./pick-mode.ts";
import type { EndpointPickTarget } from "./pick-mode.ts";

interface ConnectorOutcome {
  owners: RenderedPicture["owners"];
  window: WindowRect | null;
}

export interface ConnectorEditingOptions {
  runUserMutation: (action?: () => void) => boolean;
  getSession: () => DiagramSession | null;
  selectedShapeId: number | null;
  getOutcome: () => ConnectorOutcome;
  findShape: (session: DiagramSession, id: number) => DescriptionShape | null;
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ) => boolean;
  showSessionActionError: (error: unknown) => void;
  snapBack: () => void;
}

export interface ConnectorEditingState {
  endpointPick: EndpointPickTarget | null;
  activeEndpointPick: ActiveEndpointPick | null;
  cancelEndpointPickMode: () => void;
  handleConnectorAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  handleConnectorMakeFreePoint: (end: ConnectorEnd) => void;
  handleConnectorExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  handleConnectorMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  handleConnectorResetEndpoint: (end: ConnectorEnd) => void;
  handleConnectorTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  handleConnectorSwapEnds: () => void;
  handleToggleEndpointPick: (end: ConnectorEnd, mode: EndpointPickMode) => void;
  handleEndpointPick: (cell: { row: number; column: number }) => void;
}

// Connector endpoint edits and the endpoint attach/retarget pick mode: state and the payload
// passed into the connector command runtime. `activeEndpointPick` is derived only while the
// picked connector stays selected.
export function useConnectorEditing(options: ConnectorEditingOptions): ConnectorEditingState {
  const {
    runUserMutation,
    getSession,
    selectedShapeId,
    getOutcome,
    findShape,
    settleRecordedStep,
    showSessionActionError,
    snapBack,
  } = options;
  const [endpointPick, setEndpointPick] = useState<EndpointPickTarget | null>(null);
  const activeEndpointPick: ActiveEndpointPick | null =
    endpointPick !== null && endpointPick.connectorId === selectedShapeId
      ? { end: endpointPick.end, mode: endpointPick.mode }
      : null;

  const cancelEndpointPickMode = useCallback((): void => {
    setEndpointPick(null);
  }, []);

  function connectorCommandRuntime(): ConnectorCommandRuntime {
    return {
      runUserMutation,
      getSession,
      settleRecordedStep,
      showError: showSessionActionError,
      snapBack,
    };
  }

  function handleConnectorAnchorChange(
    end: ConnectorEnd,
    anchor: ConnectorAnchor,
    target: number,
  ): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorAnchorChange(connectorCommandRuntime(), selectedShapeId, end, target, anchor);
  }

  function handleConnectorMakeFreePoint(end: ConnectorEnd): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildDetachEndpointCommand(selectedShapeId, end),
    );
  }

  function handleConnectorExitChange(end: ConnectorEnd, leaving: ConnectorDirection): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildSetEndpointLeavingCommand(selectedShapeId, end, leaving),
    );
  }

  function handleConnectorMoveEndpoint(end: ConnectorEnd, by: ConnectorDelta, out: number): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildMoveEndpointCommand(selectedShapeId, end, by, out),
    );
  }

  function handleConnectorResetEndpoint(end: ConnectorEnd): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(connectorCommandRuntime(), buildResetEndpointCommand(selectedShapeId, end));
  }

  function handleConnectorTerminalChange(end: ConnectorEnd, terminal: ConnectorTerminal): boolean {
    if (selectedShapeId === null) {
      return false;
    }
    return runConnectorCommand(
      connectorCommandRuntime(),
      buildSetEndpointTerminalCommand(selectedShapeId, end, terminal),
    );
  }

  function handleConnectorSwapEnds(): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(connectorCommandRuntime(), buildInvertTerminalsCommand(selectedShapeId));
  }

  function handleToggleEndpointPick(end: ConnectorEnd, mode: EndpointPickMode): void {
    if (!runUserMutation()) {
      return;
    }
    if (selectedShapeId === null) {
      return;
    }
    if (
      activeEndpointPick !== null &&
      activeEndpointPick.end === end &&
      activeEndpointPick.mode === mode
    ) {
      setEndpointPick(null);
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    let shapes: DescriptionShape[];
    try {
      shapes = session.describe().shapes;
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    const shape = shapes.find((candidate) => candidate.id === selectedShapeId) ?? null;
    if (!canStartEndpointPick(shape, end, mode, shapes)) {
      return;
    }
    setEndpointPick({ connectorId: selectedShapeId, end, mode });
  }

  function handleEndpointPick(cell: { row: number; column: number }): void {
    if (!runUserMutation()) {
      return;
    }
    if (activeEndpointPick === null || endpointPick === null) {
      return;
    }
    const pick = endpointPick;
    const session = getSession();
    if (session === null) {
      return;
    }
    const current = getOutcome();
    const targetId = shapeIdAtCell(current.owners, current.window, cell);
    if (targetId === null) {
      return;
    }
    const target = findShape(session, targetId);
    if (target === null || !isAttachableTargetShape(target)) {
      return;
    }
    const connector = findShape(session, pick.connectorId);
    if (connector === null || connector.kind !== "connector") {
      cancelEndpointPickMode();
      return;
    }
    const endpoint = connector[pick.end];
    if (pick.mode === "attach") {
      if (endpoint.at.kind !== "point") {
        cancelEndpointPickMode();
        return;
      }
      if (
        runConnectorCommand(
          connectorCommandRuntime(),
          buildHangCommand(pick.connectorId, pick.end, target.id, defaultAttachAnchor(endpoint)),
        )
      ) {
        cancelEndpointPickMode();
      }
      return;
    }
    if (endpoint.at.kind !== "reference") {
      cancelEndpointPickMode();
      return;
    }
    if (target.id === endpoint.at.shape) {
      return;
    }
    if (
      runConnectorAnchorChange(
        connectorCommandRuntime(),
        pick.connectorId,
        pick.end,
        target.id,
        endpoint.at.anchor,
      )
    ) {
      cancelEndpointPickMode();
    }
  }

  return {
    endpointPick,
    activeEndpointPick,
    cancelEndpointPickMode,
    handleConnectorAnchorChange,
    handleConnectorMakeFreePoint,
    handleConnectorExitChange,
    handleConnectorMoveEndpoint,
    handleConnectorResetEndpoint,
    handleConnectorTerminalChange,
    handleConnectorSwapEnds,
    handleToggleEndpointPick,
    handleEndpointPick,
  };
}
