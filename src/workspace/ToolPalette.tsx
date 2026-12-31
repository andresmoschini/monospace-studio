import type { ReactElement } from "react";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { BoxIcon, ConnectorIcon, LineIcon, SelectIcon } from "../ui/icons.tsx";
import type { ComponentType } from "react";
import type { IconProps } from "../ui/icons.tsx";

export interface ToolPaletteProps {
  activeTool: CreationTool;
  creationToolsDisabled: boolean;
  mutationsLocked: boolean;
  onSelectTool: (tool: CreationTool) => void;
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
  mutationsLocked,
  onSelectTool,
}: ToolPaletteProps): ReactElement {
  return (
    <div className="tool-group tool-palette-grid" role="group" aria-label="Creation tools">
      {TOOL_BUTTONS.map((descriptor) => {
        const Icon = descriptor.icon;
        const disabled = descriptor.tool !== "select" && (creationToolsDisabled || mutationsLocked);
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
  );
}
