import type { MonospaceSession } from "monospace-wasm";
import { footprintRect } from "./geometry.ts";

export function renderCompleteDiagramText(session: MonospaceSession): string {
  const footprint = session.footprint();
  if (footprint === null) {
    return "";
  }
  const rect = footprintRect(footprint);
  if (rect === null) {
    return "";
  }
  return session.render(rect).text;
}
