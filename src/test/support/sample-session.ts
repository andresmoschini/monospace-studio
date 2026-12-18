import { drawing } from "../../drawing.ts";
import { openWasmSession } from "../../session/wasm-session.ts";
import type { OpenSession } from "../../session/diagram-session.ts";

// Injects the sample drawing as the startup diagram for suites that need a populated canvas,
// while delegating every other open (files, links, candidates) to the real wasm session factory.
export const openSampleSession: OpenSession = (input) => {
  if (input === drawing) {
    return openWasmSession(drawing);
  }
  return openWasmSession(input);
};
