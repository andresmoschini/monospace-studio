import type { Command, DiagramSession } from "../session/diagram-session.ts";
import {
  buildDetachEndpointCommand,
  type ConnectorAnchor,
  type ConnectorEnd,
} from "../workspace/connector-endpoint-options.ts";
import { buildHangCommand } from "../workspace/connector-endpoint-options.ts";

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
  /** Forces a render after a silent null so controlled fields snap back to session values. */
  snapBack: () => void;
  /** Re-renders the actual session state after a rollback without clearing badge/hash. */
  resyncSession: (session: DiagramSession) => void;
}

/**
 * Runs a single connector command through the spec 0029 gate and settlement tail. A `null`
 * return is a silent no-op that snaps controlled fields back; a throw shows the error and
 * leaves session state, picture and history untouched.
 */
export function runConnectorCommand(runtime: ConnectorCommandRuntime, command: Command): boolean {
  if (!runtime.runUserMutation()) {
    return false;
  }
  const session = runtime.getSession();
  if (session === null) {
    return false;
  }
  let touched: number | "whole" | null;
  try {
    touched = session.perform(command);
  } catch (error) {
    runtime.showError(error);
    return false;
  }
  if (touched === null) {
    runtime.snapBack();
    return false;
  }
  return runtime.settleRecordedStep(session, touched, "keep");
}

/**
 * Changes the anchor of a reference endpoint with two recorded steps: `detachEndpoint` then
 * `hang` to the same target id and the chosen anchor. One Undo leaves the endpoint detached;
 * a second Undo restores the previous anchor. If `detachEndpoint` returns `null` nothing happens.
 * If `hang` returns `null` or throws, `session.undo()` attempts to restore the detached step and
 * the session is re-rendered from its actual state without clearing badge or hash as a successful
 * recorded edit would; a throw shows the error, a `null` is silent. A throwing rollback shows the
 * rollback error instead and still re-renders the actual session state.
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
  let detached: number | "whole" | null;
  try {
    detached = session.perform(buildDetachEndpointCommand(id, end));
  } catch (error) {
    runtime.showError(error);
    return false;
  }
  if (detached === null) {
    runtime.snapBack();
    return false;
  }

  let hung: number | "whole" | null = null;
  let hangError: unknown = null;
  let hangThrew = false;
  try {
    hung = session.perform(buildHangCommand(id, end, target, anchor));
  } catch (error) {
    hangError = error;
    hangThrew = true;
  }

  if (hung === null) {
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
    } else if (hangThrew) {
      runtime.showError(hangError);
    }
    return false;
  }

  runtime.settleRecordedStep(session, hung, "keep");
  return true;
}
