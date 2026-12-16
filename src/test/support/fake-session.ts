import type {
  Command,
  Description,
  DiagramSession,
  Footprint,
  RenderedPicture,
  WindowRect,
} from "../../session/diagram-session.ts";

export interface FakeSessionOptions {
  description?: Description | string;
  footprint?: Footprint | null | (() => Footprint | null);
  renderText?: (window: WindowRect) => string;
  onRender?: (window: WindowRect, callIndex: number) => void;
  onFree?: () => void;
}

const DEFAULT_DESCRIPTION: Description = { next_id: 1, shapes: [] };

export class FakeSession implements DiagramSession {
  renderCalls: WindowRect[] = [];
  commands: Command[] = [];
  footprintCalls = 0;
  describeCalls = 0;
  undoCalls = 0;
  redoCalls = 0;
  freeCount = 0;
  freed = false;

  private readonly descriptionValue: Description | string;
  private readonly footprintOption: Footprint | null | (() => Footprint | null);
  private readonly renderTextOption: ((window: WindowRect) => string) | undefined;
  private readonly onRenderOption: ((window: WindowRect, callIndex: number) => void) | undefined;
  private readonly onFreeOption: (() => void) | undefined;

  constructor(options: FakeSessionOptions = {}) {
    this.descriptionValue = options.description ?? DEFAULT_DESCRIPTION;
    this.footprintOption = options.footprint ?? null;
    this.renderTextOption = options.renderText;
    this.onRenderOption = options.onRender;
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
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    return { text, owners };
  }

  describe(): Description {
    this.assertAlive();
    this.describeCalls += 1;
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

  perform(command: Command): number | null {
    this.assertAlive();
    this.commands.push(command);
    return null;
  }

  undo(): number | null {
    this.assertAlive();
    this.undoCalls += 1;
    return null;
  }

  redo(): number | null {
    this.assertAlive();
    this.redoCalls += 1;
    return null;
  }

  canUndo(): boolean {
    this.assertAlive();
    return false;
  }

  canRedo(): boolean {
    this.assertAlive();
    return false;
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
