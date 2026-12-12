import { useState } from "react";
import type { ReactElement } from "react";
import { renderDescription } from "monospace-wasm";
import type { RenderedPicture, WindowRect } from "monospace-wasm";
import { drawing } from "./drawing.ts";

const WINDOW: WindowRect = { x: 0, y: 0, width: 98, height: 29 };

interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
  // `owners[row][column]` is the id of the shape that decided that cell, kept as delivered for the
  // increments that interact with the drawing. Empty cells are typed `null` but arrive as
  // `undefined` across the boundary; see andresmoschini/monospace#464.
  owners: RenderedPicture["owners"];
}

// A refused render becomes the visible notice the page shows instead of a blank screen: the
// received error, converted to a string, with no picture and no owners to report.
function renderInitial(): RenderOutcome {
  try {
    const picture = renderDescription(drawing, WINDOW);
    return { picture, error: null, owners: picture.owners };
  } catch (error) {
    return { picture: null, error: String(error), owners: [] };
  }
}

export default function App(): ReactElement {
  const [outcome] = useState<RenderOutcome>(renderInitial);

  return (
    <main>
      <h1>Monospace Studio</h1>
      <p>The initial drawing, rendered by the monospace-wasm WebAssembly library.</p>
      {outcome.error !== null ? <p role="alert">{outcome.error}</p> : null}
      {outcome.picture !== null ? (
        <>
          <pre data-testid="diagram-output">{outcome.picture.text}</pre>
          <p data-testid="owners-summary">
            Owners tracked: {outcome.owners.length} rows x {outcome.owners[0]?.length ?? 0} columns.
          </p>
        </>
      ) : null}
    </main>
  );
}
