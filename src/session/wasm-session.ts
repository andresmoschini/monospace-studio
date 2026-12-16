import { MonospaceSession } from "monospace-wasm";
import type { Description, OpenSession } from "./diagram-session.ts";

// Single value import of the monospace-wasm package in src/: this adapter
// is the only module that may import the MonospaceSession value. Every
// other module obtains session types through the port re-exports in
// diagram-session.ts. The assertion only picks an overload for the union
// argument; the value itself passes through to the package unchanged.
export const openWasmSession: OpenSession = (description) =>
  MonospaceSession.open(description as Description);
