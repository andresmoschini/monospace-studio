import { useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import type { DescriptionConnectorShape } from "../session/diagram-session.ts";
import {
  canResetEndpoint,
  endpointKind,
  endpointOffset,
  endpointOut,
  isSingleGrapheme,
  type ConnectorAnchor,
  type ConnectorDelta,
  type ConnectorDirection,
  type ConnectorEnd,
  type ConnectorTerminal,
} from "../editing/connector-endpoint.ts";
import {
  ANCHOR_OPTIONS,
  EXIT_OPTIONS,
  endpointSummary,
  tipSelectOptions,
  tipValueForTerminal,
} from "./connector-endpoint-options.ts";

export interface ConnectorEndpointEditorProps {
  shape: DescriptionConnectorShape;
  disabled: boolean;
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

interface EndpointPaneProps {
  shape: DescriptionConnectorShape;
  end: ConnectorEnd;
  disabled: boolean;
  editing: GlyphEditing | null;
  onEditingChange: (next: GlyphEditing | null) => void;
  onAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onMakeFreePoint: (end: ConnectorEnd) => void;
  onExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  onMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  onResetEndpoint: (end: ConnectorEnd) => void;
  onTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
}

function EndpointPane({
  shape,
  end,
  disabled,
  editing,
  onEditingChange,
  onAnchorChange,
  onMakeFreePoint,
  onExitChange,
  onMoveEndpoint,
  onResetEndpoint,
  onTerminalChange,
}: EndpointPaneProps): ReactElement {
  const endpoint = shape[end];
  const label = endLabel(end);
  const summary = endpointSummary(endpoint);
  const kind = endpointKind(endpoint);
  const offset = endpointOffset(endpoint);
  const out = endpointOut(endpoint);
  const resetEnabled = canResetEndpoint(endpoint) && !disabled;
  const showGlyph = editing !== null || endpoint.terminal.kind === "glyph";
  const glyphValue =
    editing !== null
      ? editing.value
      : endpoint.terminal.kind === "glyph"
        ? endpoint.terminal.glyph
        : "";
  const glyphValid = isSingleGrapheme(glyphValue);
  const tipValue = editing !== null ? "glyph" : tipValueForTerminal(endpoint.terminal);

  function applyGlyph(value: string): void {
    if (!isSingleGrapheme(value) || disabled) {
      return;
    }
    onTerminalChange(end, { kind: "glyph", glyph: value });
    // Success keeps the input prefilled from the session terminal; failure leaves the prior
    // terminal selected and closes the custom-glyph editor.
    onEditingChange(null);
  }

  return (
    <fieldset>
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
                  onAnchorChange(end, event.target.value as ConnectorAnchor, endpoint.at.shape);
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
            <div className="connector-standoff-row" role="group" aria-label={`${label} standoff`}>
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
            <div className="connector-step-row" role="group" aria-label={`Move ${label} endpoint`}>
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
              onEditingChange({
                value: endpoint.terminal.kind === "glyph" ? endpoint.terminal.glyph : "",
              });
              return;
            }
            onEditingChange(null);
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
          <div className="connector-field connector-field-glyph">
            <label htmlFor={`${end}-glyph`}>{`${label} custom glyph`}</label>
            <div className="connector-glyph-row">
              <input
                id={`${end}-glyph`}
                className="connector-glyph-input"
                type="text"
                value={glyphValue}
                disabled={disabled}
                onChange={(event) => {
                  onEditingChange({ value: event.target.value });
                }}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (glyphValid && !disabled) {
                      applyGlyph(glyphValue);
                    }
                  }
                }}
              />
              <button
                type="button"
                className="connector-glyph-apply"
                disabled={disabled || !glyphValid}
                onClick={() => {
                  applyGlyph(glyphValue);
                }}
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
}

export function ConnectorEndpointEditor({
  shape,
  disabled,
  onAnchorChange,
  onMakeFreePoint,
  onExitChange,
  onMoveEndpoint,
  onResetEndpoint,
  onTerminalChange,
  onSwapEnds,
}: ConnectorEndpointEditorProps): ReactElement {
  const scope = `${String(shape.id)}:${terminalKey(shape.from.terminal)}:${terminalKey(shape.to.terminal)}`;
  const [activeEnd, setActiveEnd] = useState<ConnectorEnd>("from");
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

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    const nextEnd: ConnectorEnd = event.key === "ArrowLeft" ? "from" : "to";
    setActiveEnd(nextEnd);
    document.getElementById(`connector-endpoint-tab-${String(shape.id)}-${nextEnd}`)?.focus();
  }

  const panelId = `connector-endpoint-panel-${String(shape.id)}`;
  return (
    <div className="connector-editor" data-testid="connector-editor">
      <button
        type="button"
        className="connector-button connector-swap"
        title="Swap the tips of both ends (X)"
        aria-keyshortcuts="X"
        disabled={disabled}
        onClick={onSwapEnds}
      >
        <span aria-hidden="true">⇄</span>
        <span>Swap ends</span>
      </button>
      <div className="endpoint-tabs" role="tablist" aria-label="Connector endpoints">
        {ENDS.map((end) => {
          const label = endLabel(end);
          const selected = activeEnd === end;
          return (
            <button
              key={end}
              type="button"
              role="tab"
              id={`connector-endpoint-tab-${String(shape.id)}-${end}`}
              className={`endpoint-tab ${selected ? "is-active" : ""}`}
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                setActiveEnd(end);
              }}
              onKeyDown={handleTabKeyDown}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={`connector-endpoint-tab-${String(shape.id)}-${activeEnd}`}
      >
        <EndpointPane
          shape={shape}
          end={activeEnd}
          disabled={disabled}
          editing={glyphEditing.scope === scope ? glyphEditing[activeEnd] : null}
          onEditingChange={(next) => {
            setGlyphState(activeEnd, next);
          }}
          onAnchorChange={onAnchorChange}
          onMakeFreePoint={onMakeFreePoint}
          onExitChange={onExitChange}
          onMoveEndpoint={onMoveEndpoint}
          onResetEndpoint={onResetEndpoint}
          onTerminalChange={onTerminalChange}
        />
      </div>
    </div>
  );
}
