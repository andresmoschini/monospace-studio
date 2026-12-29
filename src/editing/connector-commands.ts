import type { Command, DiagramSession, PerformResult } from "../session/diagram-session.ts";
import { buildHangCommand, type ConnectorAnchor, type ConnectorEnd } from "./connector-endpoint.ts";

export interface ConnectorCommandRuntime {
  /** Spec 0029's central user-mutation gate. */
  runUserMutation: (action?: () => void) => boolean;
  getSession: () => DiagramSession | null;
  /** Spec 0029's shared settlement tail; connector edits keep the current selection. */
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep",
  ) => boolean;
  showError: (error: unknown) => void;
  /** Forces a render after a noop, invalid, or thrown result so controlled fields snap back to session values. */
  snapBack: () => void;
}

/**
 * Runs a single connector command through the spec 0029 gate and settlement tail. A `noop`
 * return is a silent no-op that snaps controlled fields back; `invalid` surfaces its reason and
 * snaps back; a throw shows the error and snaps controlled fields back, leaving session state,
 * picture and history untouched.
 */
export function runConnectorCommand(runtime: ConnectorCommandRuntime, command: Command): boolean {
  if (!runtime.runUserMutation()) {
    return false;
  }
  const session = runtime.getSession();
  if (session === null) {
    return false;
  }
  let result: PerformResult;
  try {
    result = session.perform(command);
  } catch (error) {
    runtime.showError(error);
    runtime.snapBack();
    return false;
  }
  if (result.kind === "invalid") {
    runtime.showError(result.reason);
    runtime.snapBack();
    return false;
  }
  if (result.kind === "noop") {
    runtime.snapBack();
    return false;
  }
  return runtime.settleRecordedStep(session, result.affected, "keep");
}

/**
 * Changes the anchor or target of a reference endpoint with a single relaxed `hang` command
 * (one atomic Undo/Redo step), propagating the settlement boolean from `runConnectorCommand`.
 */
export function runConnectorAnchorChange(
  runtime: ConnectorCommandRuntime,
  id: number,
  end: ConnectorEnd,
  target: number,
  anchor: ConnectorAnchor,
): boolean {
  return runConnectorCommand(runtime, buildHangCommand(id, end, target, anchor));
}
