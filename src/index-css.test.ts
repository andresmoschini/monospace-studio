import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("global stylesheet entry", () => {
  it("0010-A9: index.css imports the feature stylesheets in the documented cascade order", () => {
    const css = readFileSync(join(process.cwd(), "src", "index.css"), "utf8");
    const imports = css
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("@import"));

    expect(imports).toEqual([
      '@import "./styles/base.css";',
      '@import "./styles/top-bar.css";',
      '@import "./styles/layout.css";',
      '@import "./styles/toolbar.css";',
      '@import "./styles/prompt.css";',
      '@import "./styles/canvas.css";',
      '@import "./styles/roadmap.css";',
      '@import "./styles/status-bar.css";',
      '@import "./styles/text-editor.css";',
      '@import "./styles/responsive.css";',
    ]);
  });
});
