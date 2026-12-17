import type { DiagramSession } from "../session/diagram-session.ts";
import { footprintRect } from "./geometry.ts";

export function formatDiagramAsMarkdown(text: string): string {
  return "```text\n" + text + "\n```";
}

export function renderCompleteDiagramText(session: DiagramSession): string {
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
