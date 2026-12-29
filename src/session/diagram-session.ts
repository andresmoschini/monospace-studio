import type {
  Affected,
  Anchor,
  Bounds,
  Command,
  Delta,
  Description,
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionEndpoint,
  DescriptionLineShape,
  DescriptionShape,
  Direction,
  End,
  Footprint,
  PerformResult,
  Pos,
  RenderedPicture,
  ResolvedAnchor,
  ResolvedEndpoint,
  ShapeGeometry,
  ShapeInput,
  Terminal,
  WindowRect,
} from "monospace-wasm";
import type { PictureGeometry } from "./picture-geometry.ts";

export type {
  Affected,
  Anchor,
  Bounds,
  Command,
  Delta,
  Description,
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionEndpoint,
  DescriptionLineShape,
  DescriptionShape,
  Direction,
  End,
  Footprint,
  PerformResult,
  PictureGeometry,
  Pos,
  RenderedPicture,
  ResolvedAnchor,
  ResolvedEndpoint,
  ShapeGeometry,
  ShapeInput,
  Terminal,
  WindowRect,
};

export type SessionPreviewResult =
  | {
      kind: "applied";
      affected: Affected;
      picture: RenderedPicture;
      geometry: PictureGeometry;
    }
  | { kind: "noop" }
  | { kind: "invalid"; reason: string };

export interface DiagramSession {
  footprint(): Footprint | null;
  render(window: WindowRect): RenderedPicture;
  geometry(): PictureGeometry;
  describe(): Description;
  serialize(): string;
  perform(command: Command): PerformResult;
  preview(command: Command, window: WindowRect): SessionPreviewResult;
  undo(): Affected | null;
  redo(): Affected | null;
  canUndo(): boolean;
  canRedo(): boolean;
  free(): void;
}

export type OpenSession = (description: Description | string) => DiagramSession;

// Spec 0026: the fresh-start diagram, opened through the session factory like any other.
export const EMPTY_DESCRIPTION: Description = { next_id: 1, shapes: [] };

// Prompt-safe free: calling it on null, or on a session that was already
// freed, is a no-op instead of masking the caller's flow with a throw.
export function freeDiagramSession(session: DiagramSession | null): void {
  if (session === null) {
    return;
  }
  try {
    session.free();
  } catch {
    // Already freed: freeing exactly once is the caller's contract, and
    // this helper never turns a cleanup path into a failure path.
  }
}
