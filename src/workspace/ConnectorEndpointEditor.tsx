import { useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import type { DescriptionConnectorShape } from "../session/diagram-session.ts";
import {
  canResetEndpoint,
  endpointKind,
  endpointOffset,
  endpointOut,
  isSingleGrapheme,
  type ActiveEndpointPick,
  type ConnectorAnchor,
  type ConnectorDelta,
  type ConnectorDirection,
  type ConnectorEnd,
  type ConnectorTerminal,
  type EndpointPickMode,
} from "../editing/connector-endpoint.ts";
import {
  ANCHOR_OPTIONS,
  EXIT_OPTIONS,
  endpointSummary,
  tipSelectOptions,
  tipValueForTerminal,
} from "./connector-endpoint-options.ts";

export type { ActiveEndpointPick, EndpointPickMode } from "../editing/connector-endpoint.ts";

export interface ConnectorEndpointEditorProps {
  shape: DescriptionConnectorShape;
  disabled: boolean;
  attachableTargetIds: readonly number[];
  activePick: ActiveEndpointPick | null;
  onToggleEndpointPick: (end: ConnectorEnd, mode: EndpointPickMode) => void;
  onAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onMakeFreePoint: (end: ConnectorEnd) => void;
  onExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  onMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  onResetEndpoint: (end: ConnectorEnd) => void;
  onTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  onSwapEnds: () => void;
}

const ENDS: readonly ConnectorEnd[] = ["from", "to"];

const ENDPOINT_MOVE_STEPS: readonly {
  direction: "left" | "up" | "right" | "down";
  symbol: string;
  by: ConnectorDelta;
}[] = [
  { direction: "left", symbol: "←", by: { dx: -1, dy: 0 } },
  { direction: "up", symbol: "↑", by: { dx: 0, dy: -1 } },
  { direction: "right", symbol: "→", by: { dx: 1, dy: 0 } },
  { direction: "down", symbol: "↓", by: { dx: 0, dy: 1 } },
];

function endLabel(end: ConnectorEnd): "From" | "To" {
  return end === "from" ? "From" : "To";
}

function terminalKey(terminal: ConnectorTerminal): string {
  if (terminal.kind === "arm") {
    return "arm";
  }
  if (terminal.kind === "glyph") {
    return `glyph:${terminal.glyph}`;
  }
  return `symbol:${terminal.style}`;
}

interface GlyphEditing {
  value: string;
}

interface GlyphEditingState {
  scope: string;
  from: GlyphEditing | null;
  to: GlyphEditing | null;
}

export function ConnectorEndpointEditor({
  shape,
  disabled,
  attachableTargetIds,
  activePick,
  onToggleEndpointPick,
  onAnchorChange,
  onMakeFreePoint,
  onExitChange,
  onMoveEndpoint,
  onResetEndpoint,
  onTerminalChange,
  onSwapEnds,
}: ConnectorEndpointEditorProps): ReactElement {
  const scope = `${String(shape.id)}:${terminalKey(shape.from.terminal)}:${terminalKey(shape.to.terminal)}`;
  const [glyphEditing, setGlyphEditing] = useState<GlyphEditingState>({
    scope,
    from: null,
    to: null,
  });

  // Selection changes and terminal changes (Undo/Redo or a successful command) change the scope
  // and discard drafts without an effect, resynchronizing the glyph input with the session.
  function setGlyphState(end: ConnectorEnd, next: GlyphEditing | null): void {
    setGlyphEditing((current) => {
      const base: GlyphEditingState =
        current.scope === scope ? current : { scope, from: null, to: null };
      return { ...base, scope, [end]: next };
    });
  }

  function applyGlyph(end: ConnectorEnd, value: string): void {
    if (!isSingleGrapheme(value) || disabled) {
      return;
    }
    onTerminalChange(end, { kind: "glyph", glyph: value });
    // Success keeps the input prefilled from the session terminal; failure leaves the prior
    // terminal selected and closes the custom-glyph editor.
    setGlyphState(end, null);
  }

  return (
    <div className="connector-editor" data-testid="connector-editor">
      {ENDS.map((end) => {
        const endpoint = shape[end];
        const label = endLabel(end);
        const summary = endpointSummary(endpoint);
        const kind = endpointKind(endpoint);
        const offset = endpointOffset(endpoint);
        const out = endpointOut(endpoint);
        const resetEnabled = canResetEndpoint(endpoint) && !disabled;
        const editing = glyphEditing.scope === scope ? glyphEditing[end] : null;
        const showGlyph = editing !== null || endpoint.terminal.kind === "glyph";
        const glyphValue =
          editing !== null
            ? editing.value
            : endpoint.terminal.kind === "glyph"
              ? endpoint.terminal.glyph
              : "";
        const glyphValid = isSingleGrapheme(glyphValue);
        const tipValue = editing !== null ? "glyph" : tipValueForTerminal(endpoint.terminal);
        const attachActive = activePick?.end === end && activePick.mode === "attach";
        const retargetActive = activePick?.end === end && activePick.mode === "retarget";
        const canAttach = attachableTargetIds.length > 0;
        const currentTarget = endpoint.at.kind === "reference" ? endpoint.at.shape : null;
        const canChangeTarget =
          currentTarget !== null && attachableTargetIds.some((id) => id !== currentTarget);
        const applyGlyphValue = (): void => {
          applyGlyph(end, glyphValue);
        };
        return (
          <fieldset key={end}>
            <legend className="endpoint-heading">{label}</legend>
            <p className="endpoint-kind" title={summary}>
              {summary}
            </p>
            {kind === "reference" ? (
              <>
                <div className="connector-field">
                  <label htmlFor={`${end}-anchor`}>{`${label} anchor`}</label>
                  <select
                    id={`${end}-anchor`}
                    className="connector-select"
                    value={endpoint.at.kind === "reference" ? endpoint.at.anchor : "top"}
                    disabled={disabled}
                    onChange={(event) => {
                      if (endpoint.at.kind === "reference") {
                        onAnchorChange(
                          end,
                          event.target.value as ConnectorAnchor,
                          endpoint.at.shape,
                        );
                      }
                    }}
                  >
                    {ANCHOR_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="endpoint-metrics">
                  {`Offset (${String(offset.dx)}, ${String(offset.dy)}) · Out ${String(out)}`}
                </p>
                <div className="connector-field">
                  <span>{`${label} offset`}</span>
                  <div
                    className="connector-step-row"
                    role="group"
                    aria-label={`Offset ${label} endpoint`}
                  >
                    {ENDPOINT_MOVE_STEPS.map((step) => (
                      <button
                        key={step.direction}
                        type="button"
                        className="connector-step-button"
                        disabled={disabled}
                        aria-label={`Offset ${label} endpoint ${step.direction}`}
                        title={`Offset ${label} endpoint ${step.direction}`}
                        onClick={() => onMoveEndpoint(end, step.by, 0)}
                      >
                        {step.symbol}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="connector-field">
                  <span>{`${label} out`}</span>
                  <div
                    className="connector-standoff-row"
                    role="group"
                    aria-label={`${label} standoff`}
                  >
                    <button
                      type="button"
                      className="connector-step-button"
                      disabled={disabled || out === 0}
                      aria-label={`Out − (Decrease ${label} standoff)`}
                      title={`Decrease ${label} standoff`}
                      onClick={() => onMoveEndpoint(end, { dx: 0, dy: 0 }, -1)}
                    >
                      Out −
                    </button>
                    <button
                      type="button"
                      className="connector-step-button"
                      disabled={disabled}
                      aria-label={`Out + (Increase ${label} standoff)`}
                      title={`Increase ${label} standoff`}
                      onClick={() => onMoveEndpoint(end, { dx: 0, dy: 0 }, 1)}
                    >
                      Out +
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="connector-button"
                  disabled={!resetEnabled}
                  aria-label={`Reset ${label} endpoint`}
                  onClick={() => onResetEndpoint(end)}
                >
                  Reset
                </button>
                <button
                  type="button"
                  className="connector-button"
                  disabled={disabled}
                  aria-label={`Make ${label} endpoint a free point`}
                  onClick={() => onMakeFreePoint(end)}
                >
                  Make free point
                </button>
                <button
                  type="button"
                  className={`connector-button${retargetActive ? " is-active" : ""}`}
                  aria-pressed={retargetActive}
                  disabled={disabled || !canChangeTarget}
                  aria-label={`Change ${label} target`}
                  onClick={() => onToggleEndpointPick(end, "retarget")}
                >
                  Change target
                </button>
              </>
            ) : (
              <>
                <div className="connector-field">
                  <label htmlFor={`${end}-exit`}>{`${label} exit`}</label>
                  <select
                    id={`${end}-exit`}
                    className="connector-select"
                    value={endpoint.at.kind === "point" ? endpoint.leaving : "down"}
                    disabled={disabled}
                    onChange={(event) => {
                      onExitChange(end, event.target.value as ConnectorDirection);
                    }}
                  >
                    {EXIT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="connector-field">
                  <span>{`${label} move`}</span>
                  <div
                    className="connector-step-row"
                    role="group"
                    aria-label={`Move ${label} endpoint`}
                  >
                    {ENDPOINT_MOVE_STEPS.map((step) => (
                      <button
                        key={step.direction}
                        type="button"
                        className="connector-step-button"
                        disabled={disabled}
                        aria-label={`Move ${label} endpoint ${step.direction}`}
                        title={`Move ${label} endpoint ${step.direction}`}
                        onClick={() => onMoveEndpoint(end, step.by, 0)}
                      >
                        {step.symbol}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  className={`connector-button${attachActive ? " is-active" : ""}`}
                  aria-pressed={attachActive}
                  disabled={disabled || !canAttach}
                  aria-label={`Attach ${label} endpoint`}
                  onClick={() => onToggleEndpointPick(end, "attach")}
                >
                  Attach
                </button>
              </>
            )}
            <div className="connector-field">
              <label htmlFor={`${end}-tip`}>{`${label} tip`}</label>
              <select
                id={`${end}-tip`}
                className="connector-select"
                value={tipValue}
                disabled={disabled}
                onChange={(event) => {
                  const option = tipSelectOptions(endpoint.terminal).find(
                    (candidate) => candidate.value === event.target.value,
                  );
                  if (option === undefined || option.disabled || option.terminal === null) {
                    return;
                  }
                  if (option.terminal === "custom") {
                    setGlyphState(end, {
                      value: endpoint.terminal.kind === "glyph" ? endpoint.terminal.glyph : "",
                    });
                    return;
                  }
                  setGlyphState(end, null);
                  onTerminalChange(end, option.terminal);
                }}
              >
                {tipSelectOptions(endpoint.terminal).map((option) => (
                  <option key={option.value} value={option.value} disabled={option.disabled}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {showGlyph ? (
              <>
                <div className="connector-field">
                  <label htmlFor={`${end}-glyph`}>{`${label} custom glyph`}</label>
                  <div className="connector-glyph-row">
                    <input
                      id={`${end}-glyph`}
                      className="connector-glyph-input"
                      type="text"
                      value={glyphValue}
                      disabled={disabled}
                      onChange={(event) => {
                        setGlyphState(end, { value: event.target.value });
                      }}
                      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          if (glyphValid && !disabled) {
                            applyGlyphValue();
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="connector-glyph-apply"
                      disabled={disabled || !glyphValid}
                      onClick={applyGlyphValue}
                    >
                      Apply glyph
                    </button>
                  </div>
                </div>
                {!glyphValid ? (
                  <p className="connector-inline-error" role="alert">
                    Enter exactly one glyph.
                  </p>
                ) : null}
              </>
            ) : null}
          </fieldset>
        );
      })}
      <button
        type="button"
        className="connector-button connector-swap"
        title="Swap the tips of both ends"
        disabled={disabled}
        onClick={onSwapEnds}
      >
        <span aria-hidden="true">⇄</span>
        <span>Swap ends</span>
      </button>
    </div>
  );
}
