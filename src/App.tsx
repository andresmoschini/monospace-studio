import { useState } from "react";
import type { ReactElement } from "react";
import { renderDescription } from "monospace-wasm";
import type { RenderedPicture, WindowRect } from "monospace-wasm";
import { drawing } from "./drawing.ts";

const WINDOW: WindowRect = { x: 0, y: 0, width: 98, height: 29 };

interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
}

// The warning rendered instead of a failed picture: the received error, as a string, so a refusal
// from the renderer is something the page shows rather than a blank screen or an unhandled throw.
function renderInitial(): RenderOutcome {
  try {
    return { picture: renderDescription(drawing, WINDOW), error: null };
  } catch (error) {
    return { picture: null, error: String(error) };
  }
}

export default function App(): ReactElement {
  const [outcome] = useState<RenderOutcome>(renderInitial);
  // Kept in state for the increments that interact with the drawing; nothing reads it interactively
  // yet. `owners[row][column]` is the id of the shape that decided that cell, or `null`.
  const [owners] = useState<RenderedPicture["owners"]>(() => outcome.picture?.owners ?? []);

  return (
    <main>
      <h1>Monospace Studio</h1>
      <p>The initial drawing, rendered by the monospace-wasm WebAssembly library.</p>
      {outcome.error !== null ? <p role="alert">{outcome.error}</p> : null}
      {outcome.picture !== null ? (
        <>
          <pre data-testid="diagram-output">{outcome.picture.text}</pre>
          <p data-testid="owners-summary">
            Owners tracked: {owners.length} rows x {owners[0]?.length ?? 0} columns.
          </p>
        </>
      ) : null}
    </main>
  );
}
