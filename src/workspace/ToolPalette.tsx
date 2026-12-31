import type { ComponentType, ReactElement } from "react";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { BoxIcon, ConnectorIcon, LineIcon, RotateIcon, SelectIcon } from "../ui/icons.tsx";
import type { IconProps } from "../ui/icons.tsx";

export interface ToolPaletteProps {
  activeTool: CreationTool;
  creationToolsDisabled: boolean;
  rotateLineDisabled: boolean;
  rotateShortcut: string;
  mutationsLocked: boolean;
  onSelectTool: (tool: CreationTool) => void;
  onRotateLine: () => void;
}

interface ToolButtonDescriptor {
  tool: CreationTool;
  label: string;
  icon: ComponentType<IconProps>;
  shortcut: string;
  title: string;
}

const TOOL_BUTTONS: readonly ToolButtonDescriptor[] = [
  {
    tool: "select",
    label: "Select",
    icon: SelectIcon,
    shortcut: "V",
    title: "Select and edit shapes (V)",
  },
  {
    tool: "box",
    label: "Box",
    icon: BoxIcon,
    shortcut: "B",
    title: "Drag to draw a box, or click to place a default box (B)",
  },
  {
    tool: "line",
    label: "Line",
    icon: LineIcon,
    shortcut: "L",
    title: "Drag to draw a line, or click to place a default line (L)",
  },
  {
    tool: "connector",
    label: "Connector",
    icon: ConnectorIcon,
    shortcut: "C",
    title: "Drag between shapes or free space to connect them (C)",
  },
];

export function ToolPalette({
  activeTool,
  creationToolsDisabled,
  rotateLineDisabled,
  rotateShortcut,
  mutationsLocked,
  onSelectTool,
  onRotateLine,
}: ToolPaletteProps): ReactElement {
  return (
    <>
      <div className="tool-group" role="group" aria-label="Creation tools">
        {TOOL_BUTTONS.map((descriptor) => {
          const Icon = descriptor.icon;
          const disabled =
            descriptor.tool !== "select" && (creationToolsDisabled || mutationsLocked);
          return (
            <button
              key={descriptor.tool}
              type="button"
              className={`tool-btn ${activeTool === descriptor.tool ? "is-active" : ""}`}
              aria-pressed={activeTool === descriptor.tool}
              aria-keyshortcuts={descriptor.shortcut}
              disabled={disabled}
              onClick={() => onSelectTool(descriptor.tool)}
              title={descriptor.title}
            >
              <span className="tool-icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="tool-label">{descriptor.label}</span>
              <kbd className="tool-shortcut" aria-hidden="true">
                {descriptor.shortcut}
              </kbd>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="tool-btn"
        disabled={rotateLineDisabled || mutationsLocked}
        onClick={onRotateLine}
        aria-keyshortcuts="r"
        title="Rotate the selected line between vertical and horizontal (R)"
      >
        <span className="tool-icon" aria-hidden="true">
          <RotateIcon />
        </span>
        <span className="tool-label">Rotate line</span>
        <kbd className="tool-shortcut" aria-hidden="true">
          {rotateShortcut}
        </kbd>
      </button>
    </>
  );
}
