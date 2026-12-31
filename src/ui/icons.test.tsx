import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  BoxIcon,
  BringForwardIcon,
  BringToFrontIcon,
  CenterIcon,
  ConnectorIcon,
  CopyIcon,
  DeleteIcon,
  DuplicateIcon,
  EditIcon,
  GitHubIcon,
  GridIcon,
  LineIcon,
  NewIcon,
  OpenIcon,
  RedoIcon,
  SaveJsonIcon,
  SaveTextIcon,
  SelectIcon,
  SendBackwardIcon,
  SendToBackIcon,
  ShareIcon,
  SparklesIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./icons.tsx";
import type { IconProps } from "./icons.tsx";

const ICONS: ReadonlyArray<readonly [string, ComponentType<IconProps>]> = [
  ["open", OpenIcon],
  ["new", NewIcon],
  ["save-json", SaveJsonIcon],
  ["save-text", SaveTextIcon],
  ["copy", CopyIcon],
  ["duplicate", DuplicateIcon],
  ["grid", GridIcon],
  ["delete", DeleteIcon],
  ["edit", EditIcon],
  ["bring-forward", BringForwardIcon],
  ["send-backward", SendBackwardIcon],
  ["bring-to-front", BringToFrontIcon],
  ["send-to-back", SendToBackIcon],
  ["undo", UndoIcon],
  ["redo", RedoIcon],
  ["select", SelectIcon],
  ["box", BoxIcon],
  ["line", LineIcon],
  ["connector", ConnectorIcon],
  ["zoom-out", ZoomOutIcon],
  ["zoom-in", ZoomInIcon],
  ["center", CenterIcon],
  ["share", ShareIcon],
  ["github", GitHubIcon],
  ["sparkles", SparklesIcon],
];

afterEach(() => {
  cleanup();
});

describe("inline SVG icons (spec 0049)", () => {
  it("0049-A1: renders every icon as a monochrome 16x16 inline SVG inheriting currentColor", () => {
    for (const [name, Icon] of ICONS) {
      const { container, unmount } = render(<Icon />);
      const svg = container.querySelector("svg");
      expect(svg, `${name} renders an svg`).not.toBeNull();
      expect(svg?.getAttribute("width")).toBe("16");
      expect(svg?.getAttribute("height")).toBe("16");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 16 16");
      expect(svg?.getAttribute("fill")).toBe("none");
      expect(svg?.getAttribute("stroke")).toBe("currentColor");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.getAttribute("data-icon")).toBe(name);
      expect(svg?.children.length).toBeGreaterThan(0);
      expect(svg?.querySelector("text, image")).toBeNull();
      unmount();
    }
  });

  it("0049-A1: gives ambiguous toolbar and save actions distinct icons", () => {
    const names = ICONS.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(CopyIcon).not.toBe(DuplicateIcon);
    expect(SaveJsonIcon).not.toBe(SaveTextIcon);
  });

  it("0049-A1: respects disabled buttons by inheriting the button's currentColor and opacity", () => {
    const { container } = render(
      <button type="button" disabled>
        <span className="tool-icon" aria-hidden="true">
          <OpenIcon />
        </span>
      </button>,
    );
    const button = container.querySelector("button");
    const svg = container.querySelector("svg");
    expect(button?.disabled).toBe(true);
    expect(svg?.getAttribute("stroke")).toBe("currentColor");
    const css = readFileSync(join(process.cwd(), "src", "styles", "toolbar.css"), "utf8");
    expect(css).toContain(".tool-btn:disabled");
    expect(css).toMatch(/\.tool-icon svg[\s\S]*?width:\s*16px/u);
  });

  it("0049-A1 0051-A9: does not export pruned icons", () => {
    const source = readFileSync(join(process.cwd(), "src", "ui", "icons.tsx"), "utf8");
    for (const name of ["ArrowUpIcon", "ArrowDownIcon", "ArrowLeftIcon", "ArrowRightIcon"]) {
      expect(source).not.toContain(`export function ${name}(`);
    }
    for (const name of ["CloseIcon", "RotateIcon"]) {
      expect(source).not.toContain(`export function ${name}(`);
    }
  });

  it("0049-A1: imports no external icon package into the icon module", () => {
    const source = readFileSync(join(process.cwd(), "src", "ui", "icons.tsx"), "utf8");
    const specifiers = [...source.matchAll(/from\s+"([^"]+)"/gu)].map((match) => match[1]);
    expect(specifiers).toEqual(["react"]);
    expect(source).not.toContain("📂");
  });
});
