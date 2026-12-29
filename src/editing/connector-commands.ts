import type { Command, DiagramSession, PerformResult } from "../session/diagram-session.ts";
import {
  buildDetachEndpointCommand,
  buildHangCommand,
  type ConnectorAnchor,
  type ConnectorEnd,
} from "./connector-endpoint.ts";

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
  /** Forces a render after a noop/invalid result so controlled fields snap back to session values. */
  snapBack: () => void;
  /** Re-renders the actual session state after a rollback without clearing badge/hash. */
  resyncSession: (session: DiagramSession) => void;
}

/**
 * Runs a single connector command through the spec 0029 gate and settlement tail. A `noop`
 * return is a silent no-op that snaps controlled fields back; `invalid` surfaces its reason and
 * snaps back; a throw shows the error and leaves session state, picture and history untouched.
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

function rollbackDetachedAnchor(
  runtime: ConnectorCommandRuntime,
  session: DiagramSession,
  failure: { show: boolean; error: unknown },
): false {
  let rollbackError: unknown = null;
  try {
    session.undo();
  } catch (error) {
    rollbackError = error;
  }
  try {
    runtime.resyncSession(session);
  } catch (error) {
    if (rollbackError === null) {
      rollbackError = error;
    }
  }
  if (rollbackError !== null) {
    runtime.showError(rollbackError);
  } else if (failure.show) {
    runtime.showError(failure.error);
  }
  return false;
}

/**
 * Changes the anchor of a reference endpoint with two recorded steps: `detachEndpoint` then
 * `hang` to the same target id and the chosen anchor (migrated to a single relaxed `hang` in the
 * subsequent atomic-undo commit).
 */
export function runConnectorAnchorChange(
  runtime: ConnectorCommandRuntime,
  id: number,
  end: ConnectorEnd,
  target: number,
  anchor: ConnectorAnchor,
): boolean {
  if (!runtime.runUserMutation()) {
    return false;
  }
  const session = runtime.getSession();
  if (session === null) {
    return false;
  }
  let detached: PerformResult;
  try {
    detached = session.perform(buildDetachEndpointCommand(id, end));
  } catch (error) {
    runtime.showError(error);
    return false;
  }
  if (detached.kind === "invalid") {
    runtime.showError(detached.reason);
    runtime.snapBack();
    return false;
  }
  if (detached.kind === "noop") {
    runtime.snapBack();
    return false;
  }

  let hung: PerformResult;
  try {
    hung = session.perform(buildHangCommand(id, end, target, anchor));
  } catch (error) {
    return rollbackDetachedAnchor(runtime, session, { show: true, error });
  }
  if (hung.kind === "invalid") {
    return rollbackDetachedAnchor(runtime, session, { show: true, error: hung.reason });
  }
  if (hung.kind === "noop") {
    return rollbackDetachedAnchor(runtime, session, { show: false, error: null });
  }

  runtime.settleRecordedStep(session, hung.affected, "keep");
  return true;
}
