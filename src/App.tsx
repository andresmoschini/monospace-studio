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
      <section className="roadmap" data-testid="roadmap" aria-labelledby="roadmap-heading">
        <h2 id="roadmap-heading">Roadmap</h2>
        <p>Monospace Studio belongs to the monospace project, whose stages run in order:</p>
        <ol className="roadmap-stages">
          <li>
            <strong>core</strong> — the foundation that every later stage builds on
          </li>
          <li>
            <strong>CLI</strong> — the command-line tools
          </li>
          <li>
            <strong>terminal editor</strong> — editing in a terminal
          </li>
          <li>
            <strong>WebAssembly</strong> — the renderer compiled for the browser
          </li>
          <li>
            <strong>web app</strong> — Monospace Studio is the beginning of this stage
          </li>
        </ol>
        <p>
          You can follow the project in the{" "}
          <a href="https://github.com/andresmoschini/monospace">monospace repository on GitHub</a>.
        </p>
        <div className="roadmap-horizons">
          <div className="roadmap-horizon" data-testid="roadmap-now">
            <h3>Now</h3>
            <ul>
              <li>Rendering the initial typed diagram in the browser through monospace-wasm.</li>
            </ul>
          </div>
          <div className="roadmap-horizon" data-testid="roadmap-next">
            <h3>Next</h3>
            <p>Planned next, not yet available:</p>
            <ul>
              <li>Prompt-based diagram generation from a written description.</li>
              <li>Opening and saving JSON and plain-text files.</li>
              <li>Interactive editing: select and move shapes, with undo and redo.</li>
            </ul>
          </div>
          <div className="roadmap-horizon" data-testid="roadmap-later">
            <h3>Later</h3>
            <p>Longer-term goals:</p>
            <ul>
              <li>Richer shape editing controls.</li>
              <li>Keyboard parity with the terminal editor.</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
