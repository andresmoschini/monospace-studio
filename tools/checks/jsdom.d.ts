// Minimal type declaration for `jsdom`, which ships no `.d.ts` files.
// Covers only the surface `tools/checks/mermaid.mjs` uses to host Mermaid's parser in Node.

declare module "jsdom" {
  export interface DOMWindow {
    readonly document: unknown;
    readonly navigator: unknown;
    readonly DOMParser: unknown;
    readonly Element: unknown;
    readonly HTMLElement: unknown;
    readonly XMLSerializer: unknown;
    close(): void;
  }

  export class JSDOM {
    constructor(html?: string);
    readonly window: DOMWindow;
  }
}
