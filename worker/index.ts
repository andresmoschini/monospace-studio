import { handleRequest } from "./generate.ts";
import type { Env } from "./generate.ts";

export type { Env } from "./generate.ts";

export default { fetch: handleRequest } satisfies ExportedHandler<Env>;
