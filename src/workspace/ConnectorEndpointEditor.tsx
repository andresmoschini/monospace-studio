import type { ReactElement } from "react";
import type { DescriptionConnectorShape } from "../session/diagram-session.ts";
import {
  ANCHOR_OPTIONS,
  EXIT_OPTIONS,
  endpointKind,
  endpointSummary,
  type ConnectorAnchor,
  type ConnectorDirection,
  type ConnectorEnd,
} from "./connector-endpoint-options.ts";

export interface ConnectorEndpointEditorProps {
  shape: DescriptionConnectorShape;
  disabled: boolean;
  onAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onMakeFreePoint: (end: ConnectorEnd) => void;
  onExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
}

const ENDS: readonly ConnectorEnd[] = ["from", "to"];

function endLabel(end: ConnectorEnd): "From" | "To" {
  return end === "from" ? "From" : "To";
}

export function ConnectorEndpointEditor({
  shape,
  disabled,
  onAnchorChange,
  onMakeFreePoint,
  onExitChange,
}: ConnectorEndpointEditorProps): ReactElement {
  return (
    <div className="connector-editor" data-testid="connector-editor">
      {ENDS.map((end) => {
        const endpoint = shape[end];
        const label = endLabel(end);
        const summary = endpointSummary(endpoint);
        const kind = endpointKind(endpoint);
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
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
