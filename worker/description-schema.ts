// The JSON Schema for one Description, derived from the Rust source of truth in
// `andresmoschini/monospace` (crates/monospace-description/src/lib.rs) rather than from the prose
// system prompt. It is sent as a strict `json_schema` response format, so it stays inside OpenAI's
// supported subset: every object lists `additionalProperties: false` and every one of its
// properties in `required`, and an optional Rust field is expressed as required-but-nullable.
// There is no `allOf`, `not`, `if`/`then` or `dependentRequired`; the one custom rule the Rust
// deserializer enforces — a point endpoint requires `leaving` and a reference endpoint must not
// carry it — is encoded as two `anyOf` branches instead.
//
// Two kinds of bound appear here. The format bounds (`minimum: 1`/`maximum: 65535` for u16
// identities, the i16 range for signed coordinates) come from the Rust types. The studio minima
// (`minimum: 0` on coordinates, `minimum: 2` on a box size, `minimum: 1` on a line length, the
// stroke and symbol-style enums) are generation policy from spec 0006 A10: descriptions may hold
// other values, but a generated candidate that did would be refused, so the model is not offered
// them in the first place.
export const GENERATE_DESCRIPTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["next_id", "shapes"],
  properties: {
    next_id: { $ref: "#/$defs/ordinal" },
    shapes: { type: "array", items: { $ref: "#/$defs/shape" } },
  },
  $defs: {
    // NonZeroU16: `next_id`, a shape `id` and a referenced `shape`.
    ordinal: { type: "integer", minimum: 1, maximum: 65_535 },
    // i16, narrowed to non-negative by the studio: a box or line `at` and a point `x`/`y`.
    coordinate: { type: "integer", minimum: 0, maximum: 32_767 },
    // i16 signed on both axes: `offset.dx`/`offset.dy` and a reference `out`.
    offsetAmount: { type: "integer", minimum: -32_768, maximum: 32_767 },
    pos: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y"],
      properties: {
        x: { $ref: "#/$defs/coordinate" },
        y: { $ref: "#/$defs/coordinate" },
      },
    },
    size: {
      type: "object",
      additionalProperties: false,
      required: ["width", "height"],
      properties: {
        width: { type: "integer", minimum: 2, maximum: 65_535 },
        height: { type: "integer", minimum: 2, maximum: 65_535 },
      },
    },
    offset: {
      type: "object",
      additionalProperties: false,
      required: ["dx", "dy"],
      properties: {
        dx: { $ref: "#/$defs/offsetAmount" },
        dy: { $ref: "#/$defs/offsetAmount" },
      },
    },
    // The five standalone strokes; the mixing-only table names render blank on a single shape.
    stroke: {
      type: "string",
      enum: ["light", "light-round", "heavy", "double", "ascii"],
    },
    anchor: { type: "string", enum: ["top", "right", "bottom", "left"] },
    leaving: { type: "string", enum: ["up", "right", "down", "left"] },
    orientation: { type: "string", enum: ["horizontal", "vertical"] },
    // `Glyph` is exactly one grapheme cluster, which no `pattern` can express: one code point
    // would refuse legitimate multi-code-point glyphs. Left as a string; the wasm refuses
    // multiples at runtime and the single repair round covers it.
    glyph: { type: "string", minLength: 1 },
    // `Text` admits `\n` only. `pattern` is unanchored, so `\S` means "holds a visible
    // character": the model is pushed to `null` rather than `""` or whitespace.
    text: {
      anyOf: [{ type: "null" }, { type: "string", pattern: "\\S" }],
    },
    nullableGlyph: {
      anyOf: [{ type: "null" }, { type: "string", minLength: 1 }],
    },
    nullableOffset: {
      anyOf: [{ type: "null" }, { $ref: "#/$defs/offset" }],
    },
    nullableOffsetAmount: {
      anyOf: [{ type: "null" }, { $ref: "#/$defs/offsetAmount" }],
    },
    terminal: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["kind"],
          properties: { kind: { type: "string", enum: ["arm"] } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "glyph"],
          properties: {
            kind: { type: "string", enum: ["glyph"] },
            glyph: { $ref: "#/$defs/glyph" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "style"],
          properties: {
            kind: { type: "string", enum: ["symbol"] },
            style: {
              type: "string",
              enum: [
                "solid",
                "outline",
                "arrow",
                "ascii",
                "solid-pointer",
                "small-solid",
                "small-outline",
              ],
            },
          },
        },
      ],
    },
    pointAt: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "x", "y"],
      properties: {
        kind: { type: "string", enum: ["point"] },
        x: { $ref: "#/$defs/coordinate" },
        y: { $ref: "#/$defs/coordinate" },
      },
    },
    referenceAt: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "shape", "anchor", "offset", "out"],
      properties: {
        kind: { type: "string", enum: ["reference"] },
        shape: { $ref: "#/$defs/ordinal" },
        anchor: { $ref: "#/$defs/anchor" },
        offset: { $ref: "#/$defs/nullableOffset" },
        out: { $ref: "#/$defs/nullableOffsetAmount" },
      },
    },
    // A point endpoint states `leaving`; a reference endpoint derives it from its anchor, so its
    // branch has no `leaving` property at all.
    pointEndpoint: {
      type: "object",
      additionalProperties: false,
      required: ["at", "leaving", "terminal"],
      properties: {
        at: { $ref: "#/$defs/pointAt" },
        leaving: { $ref: "#/$defs/leaving" },
        terminal: { $ref: "#/$defs/terminal" },
      },
    },
    referenceEndpoint: {
      type: "object",
      additionalProperties: false,
      required: ["at", "terminal"],
      properties: {
        at: { $ref: "#/$defs/referenceAt" },
        terminal: { $ref: "#/$defs/terminal" },
      },
    },
    endpoint: {
      anyOf: [{ $ref: "#/$defs/pointEndpoint" }, { $ref: "#/$defs/referenceEndpoint" }],
    },
    boxShape: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "id", "at", "size", "stroke", "fill", "text"],
      properties: {
        kind: { type: "string", enum: ["box"] },
        id: { $ref: "#/$defs/ordinal" },
        at: { $ref: "#/$defs/pos" },
        size: { $ref: "#/$defs/size" },
        stroke: { $ref: "#/$defs/stroke" },
        fill: { $ref: "#/$defs/nullableGlyph" },
        text: { $ref: "#/$defs/text" },
      },
    },
    lineShape: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "id", "at", "len", "orientation", "stroke"],
      properties: {
        kind: { type: "string", enum: ["line"] },
        id: { $ref: "#/$defs/ordinal" },
        at: { $ref: "#/$defs/pos" },
        len: { type: "integer", minimum: 1, maximum: 65_535 },
        orientation: { $ref: "#/$defs/orientation" },
        stroke: { $ref: "#/$defs/stroke" },
      },
    },
    connectorShape: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "id", "from", "to", "stroke"],
      properties: {
        kind: { type: "string", enum: ["connector"] },
        id: { $ref: "#/$defs/ordinal" },
        from: { $ref: "#/$defs/endpoint" },
        to: { $ref: "#/$defs/endpoint" },
        stroke: { $ref: "#/$defs/stroke" },
      },
    },
    shape: {
      anyOf: [
        { $ref: "#/$defs/boxShape" },
        { $ref: "#/$defs/lineShape" },
        { $ref: "#/$defs/connectorShape" },
      ],
    },
  },
} as const;

export type GenerateDescriptionSchema = typeof GENERATE_DESCRIPTION_SCHEMA;
