import type { DiagramSession } from "../session/diagram-session.ts";
import { runConnectorAnchorChange, runConnectorCommand } from "./connector-commands.ts";
import type { ConnectorCommandRuntime } from "./connector-commands.ts";
import {
  buildDetachEndpointCommand,
  buildInvertTerminalsCommand,
  buildMoveEndpointCommand,
  buildResetEndpointCommand,
  buildSetEndpointLeavingCommand,
  buildSetEndpointTerminalCommand,
  type ConnectorAnchor,
  type ConnectorDelta,
  type ConnectorDirection,
  type ConnectorEnd,
  type ConnectorTerminal,
} from "./connector-endpoint.ts";

export interface ConnectorEditingOptions {
  runUserMutation: (action?: () => void) => boolean;
  getSession: () => DiagramSession | null;
  selectedShapeId: number | null;
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ) => boolean;
  showSessionActionError: (error: unknown) => void;
  snapBack: () => void;
}

export interface ConnectorEditingState {
  handleConnectorAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  handleConnectorMakeFreePoint: (end: ConnectorEnd) => void;
  handleConnectorExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  handleConnectorMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  handleConnectorResetEndpoint: (end: ConnectorEnd) => void;
  handleConnectorTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  handleConnectorSwapEnds: () => void;
}

// Connector endpoint edits and the payload passed into the connector command runtime.
export function useConnectorEditing(options: ConnectorEditingOptions): ConnectorEditingState {
  const {
    runUserMutation,
    getSession,
    selectedShapeId,
    settleRecordedStep,
    showSessionActionError,
    snapBack,
  } = options;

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

  return {
    handleConnectorAnchorChange,
    handleConnectorMakeFreePoint,
    handleConnectorExitChange,
    handleConnectorMoveEndpoint,
    handleConnectorResetEndpoint,
    handleConnectorTerminalChange,
    handleConnectorSwapEnds,
  };
}
