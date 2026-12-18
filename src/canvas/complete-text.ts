import type { DiagramSession } from "../session/diagram-session.ts";
import { footprintRect } from "./geometry.ts";

function longestBacktickRun(text: string): number {
  let maxRun = 0;
  let currentRun = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "`") {
      currentRun += 1;
      if (currentRun > maxRun) {
        maxRun = currentRun;
      }
    } else {
      currentRun = 0;
    }
  }
  return maxRun;
}

export function formatDiagramAsMarkdown(text: string): string {
  // monospace-wasm's render().text ends with "\n"; strip one trailing newline
  // so the closing fence does not introduce a spurious blank line.
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const fence = "`".repeat(Math.max(3, longestBacktickRun(normalized) + 1));
  return `${fence}text\n${normalized}\n${fence}`;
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
