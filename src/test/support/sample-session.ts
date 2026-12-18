import { drawing } from "../../drawing.ts";
import { EMPTY_DESCRIPTION } from "../../session/diagram-session.ts";
import type { OpenSession } from "../../session/diagram-session.ts";
import { openWasmSession } from "../../session/wasm-session.ts";

// Injects the sample drawing as the startup diagram for suites that need a populated canvas,
// while delegating every other open (files, links, candidates) to the real wasm session factory.
export const openSampleSession: OpenSession = (input) => {
  if (input === drawing || input === EMPTY_DESCRIPTION) {
    return openWasmSession(drawing);
  }
  return openWasmSession(input);
};
