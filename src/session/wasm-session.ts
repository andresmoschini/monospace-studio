import { MonospaceSession } from "monospace-wasm";
import type { PreviewResult } from "monospace-wasm";
import type {
  Affected,
  Command,
  Description,
  DiagramSession,
  Footprint,
  OpenSession,
  PerformResult,
  RenderedPicture,
  SessionPreviewResult,
  ShapeGeometry,
  WindowRect,
} from "./diagram-session.ts";
import { createPictureGeometry } from "./picture-geometry.ts";
import type { PictureGeometry } from "./picture-geometry.ts";

export interface RawWasmSession {
  footprint(): Footprint | null;
  render(window: WindowRect): RenderedPicture;
  geometry(): ShapeGeometry[];
  describe(): Description;
  serialize(): string;
  perform(command: Command): PerformResult;
  preview(command: Command, window: WindowRect): PreviewResult;
  undo(): Affected | null;
  redo(): Affected | null;
  canUndo(): boolean;
  canRedo(): boolean;
  free(): void;
}

// Adapter over `MonospaceSession` that caches the diagram-wide `PictureGeometry`.
// Invalidates only on mutations that actually change the committed diagram (`perform`
// returning `applied`, or non-null `undo()` / `redo()`), and never on `preview()`.
export class WasmDiagramSession implements DiagramSession {
  private readonly raw: RawWasmSession;
  private cachedGeometry: PictureGeometry | null = null;

  constructor(raw: RawWasmSession) {
    this.raw = raw;
  }

  footprint(): Footprint | null {
    return this.raw.footprint();
  }

  render(window: WindowRect): RenderedPicture {
    return this.raw.render(window);
  }

  geometry(): PictureGeometry {
    if (this.cachedGeometry === null) {
      this.cachedGeometry = createPictureGeometry(this.raw.geometry());
    }
    return this.cachedGeometry;
  }

  describe(): Description {
    return this.raw.describe();
  }

  serialize(): string {
    return this.raw.serialize();
  }

  perform(command: Command): PerformResult {
    const result = this.raw.perform(command);
    if (result.kind === "applied") {
      this.cachedGeometry = null;
    }
    return result;
  }

  preview(command: Command, window: WindowRect): SessionPreviewResult {
    const result = this.raw.preview(command, window);
    if (result.kind === "applied") {
      return {
        kind: "applied",
        affected: result.affected,
        picture: result.picture,
        geometry: createPictureGeometry(result.geometry),
      };
    }
    return result;
  }

  undo(): Affected | null {
    const result = this.raw.undo();
    if (result !== null) {
      this.cachedGeometry = null;
    }
    return result;
  }

  redo(): Affected | null {
    const result = this.raw.redo();
    if (result !== null) {
      this.cachedGeometry = null;
    }
    return result;
  }

  canUndo(): boolean {
    return this.raw.canUndo();
  }

  canRedo(): boolean {
    return this.raw.canRedo();
  }

  free(): void {
    this.cachedGeometry = null;
    this.raw.free();
  }
}

// Single value import of the monospace-wasm package in src/: this adapter
// is the only module that may import the MonospaceSession value. Every
// other module obtains session types through the port re-exports in
// diagram-session.ts. The assertion only picks an overload for the union
// argument; the value itself passes through to the package unchanged.
export const openWasmSession: OpenSession = (description) =>
  new WasmDiagramSession(MonospaceSession.open(description as Description));
