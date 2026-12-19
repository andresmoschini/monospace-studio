import type {
  Anchor,
  Command,
  Delta,
  Description,
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionLineShape,
  DescriptionShape,
  Direction,
  End,
  Footprint,
  RenderedPicture,
  ShapeInput,
  Terminal,
  WindowRect,
} from "monospace-wasm";

export type {
  Anchor,
  Command,
  Delta,
  Description,
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionLineShape,
  DescriptionShape,
  Direction,
  End,
  Footprint,
  RenderedPicture,
  ShapeInput,
  Terminal,
  WindowRect,
};

export interface DiagramSession {
  footprint(): Footprint | null;
  render(window: WindowRect): RenderedPicture;
  describe(): Description;
  serialize(): string;
  perform(command: Command): number | "whole" | null;
  undo(): number | "whole" | null;
  redo(): number | "whole" | null;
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
