import type {
  Affected,
  Command,
  Description,
  DiagramSession,
  Footprint,
  PerformResult,
  RenderedPicture,
  SessionPreviewResult,
  ShapeGeometry,
  WindowRect,
} from "../../session/diagram-session.ts";
import { createPictureGeometry } from "../../session/picture-geometry.ts";
import type { PictureGeometry } from "../../session/picture-geometry.ts";

export interface FakeSessionOptions {
  description?: Description | string;
  footprint?: Footprint | null | (() => Footprint | null);
  geometry?: readonly ShapeGeometry[] | (() => readonly ShapeGeometry[]);
  renderText?: (window: WindowRect) => string;
  owners?: (number | null)[][] | ((window: WindowRect) => (number | null)[][]);
  onRender?: (window: WindowRect, callIndex: number) => void;
  onDescribe?: () => Description;
  onPerform?: (command: Command) => PerformResult;
  onPreview?: (command: Command, window: WindowRect) => SessionPreviewResult;
  onUndo?: () => Affected | null;
  onRedo?: () => Affected | null;
  canUndo?: boolean | (() => boolean);
  canRedo?: boolean | (() => boolean);
  onFree?: () => void;
}

const DEFAULT_DESCRIPTION: Description = { next_id: 1, shapes: [] };

export class FakeSession implements DiagramSession {
  renderCalls: WindowRect[] = [];
  commands: Command[] = [];
  previewCalls: { command: Command; window: WindowRect }[] = [];
  footprintCalls = 0;
  geometryCalls = 0;
  describeCalls = 0;
  undoCalls = 0;
  redoCalls = 0;
  freeCount = 0;
  freed = false;

  private readonly descriptionValue: Description | string;
  private readonly footprintOption: Footprint | null | (() => Footprint | null);
  private readonly geometryOption:
    readonly ShapeGeometry[] | (() => readonly ShapeGeometry[]) | undefined;
  private readonly renderTextOption: ((window: WindowRect) => string) | undefined;
  private readonly ownersOption:
    (number | null)[][] | ((window: WindowRect) => (number | null)[][]) | undefined;
  private readonly onRenderOption: ((window: WindowRect, callIndex: number) => void) | undefined;
  private readonly onDescribeOption: (() => Description) | undefined;
  private readonly onPerformOption: ((command: Command) => PerformResult) | undefined;
  private readonly onPreviewOption:
    ((command: Command, window: WindowRect) => SessionPreviewResult) | undefined;
  private readonly onUndoOption: (() => Affected | null) | undefined;
  private readonly onRedoOption: (() => Affected | null) | undefined;
  private readonly canUndoOption: boolean | (() => boolean);
  private readonly canRedoOption: boolean | (() => boolean);
  private readonly onFreeOption: (() => void) | undefined;

  constructor(options: FakeSessionOptions = {}) {
    this.descriptionValue = options.description ?? DEFAULT_DESCRIPTION;
    this.footprintOption = options.footprint ?? null;
    this.geometryOption = options.geometry;
    this.renderTextOption = options.renderText;
    this.ownersOption = options.owners;
    this.onRenderOption = options.onRender;
    this.onDescribeOption = options.onDescribe;
    this.onPerformOption = options.onPerform;
    this.onPreviewOption = options.onPreview;
    this.onUndoOption = options.onUndo;
    this.onRedoOption = options.onRedo;
    this.canUndoOption = options.canUndo ?? false;
    this.canRedoOption = options.canRedo ?? false;
    this.onFreeOption = options.onFree;
  }

  get renderRects(): WindowRect[] {
    return this.renderCalls;
  }

  private assertAlive(): void {
    if (this.freed) {
      throw new Error("session has been freed");
    }
  }

  footprint(): Footprint | null {
    this.assertAlive();
    this.footprintCalls += 1;
    return typeof this.footprintOption === "function"
      ? this.footprintOption()
      : this.footprintOption;
  }

  render(window: WindowRect): RenderedPicture {
    this.assertAlive();
    this.renderCalls.push({ ...window });
    const callIndex = this.renderCalls.length;
    this.onRenderOption?.(window, callIndex);
    const text =
      this.renderTextOption !== undefined
        ? this.renderTextOption(window)
        : window.height > 0
          ? `${Array.from({ length: window.height }, () => " ".repeat(window.width)).join("\n")}\n`
          : "";
    const owners: (number | null)[][] =
      typeof this.ownersOption === "function"
        ? this.ownersOption(window)
        : this.ownersOption !== undefined
          ? this.ownersOption.map((row) => [...row])
          : Array.from({ length: window.height }, () =>
              Array.from({ length: window.width }, () => null),
            );
    return { text, owners };
  }

  geometry(): PictureGeometry {
    this.assertAlive();
    this.geometryCalls += 1;
    const shapes =
      typeof this.geometryOption === "function"
        ? this.geometryOption()
        : (this.geometryOption ?? []);
    return createPictureGeometry(shapes);
  }

  describe(): Description {
    this.assertAlive();
    this.describeCalls += 1;
    if (this.onDescribeOption !== undefined) {
      return this.onDescribeOption();
    }
    return typeof this.descriptionValue === "string"
      ? (JSON.parse(this.descriptionValue) as Description)
      : this.descriptionValue;
  }

  serialize(): string {
    this.assertAlive();
    return typeof this.descriptionValue === "string"
      ? this.descriptionValue
      : JSON.stringify(this.descriptionValue);
  }

  perform(command: Command): PerformResult {
    this.assertAlive();
    this.commands.push(command);
    return this.onPerformOption !== undefined ? this.onPerformOption(command) : { kind: "noop" };
  }

  preview(command: Command, window: WindowRect): SessionPreviewResult {
    this.assertAlive();
    this.previewCalls.push({ command, window: { ...window } });
    return this.onPreviewOption !== undefined
      ? this.onPreviewOption(command, window)
      : { kind: "noop" };
  }

  undo(): Affected | null {
    this.assertAlive();
    this.undoCalls += 1;
    return this.onUndoOption !== undefined ? this.onUndoOption() : null;
  }

  redo(): Affected | null {
    this.assertAlive();
    this.redoCalls += 1;
    return this.onRedoOption !== undefined ? this.onRedoOption() : null;
  }

  canUndo(): boolean {
    this.assertAlive();
    return typeof this.canUndoOption === "function" ? this.canUndoOption() : this.canUndoOption;
  }

  canRedo(): boolean {
    this.assertAlive();
    return typeof this.canRedoOption === "function" ? this.canRedoOption() : this.canRedoOption;
  }

  free(): void {
    if (this.freed) {
      throw new Error("session has already been freed");
    }
    this.freed = true;
    this.freeCount += 1;
    this.onFreeOption?.();
  }
}
