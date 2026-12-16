// Shape ids are u16 in the description format, so one past 65535 cannot be normalized (A11).
const MAX_U16_ID = 65_535;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positiveIntegerId(shape: unknown): number | null {
  if (!isRecord(shape) || !isFiniteNumber(shape.id)) {
    return null;
  }
  return Number.isInteger(shape.id) && shape.id > 0 ? shape.id : null;
}

// Strips every null-valued property, recursively through objects and arrays. The generation
// schema is strict, so an absent Rust optional is expressed as required-but-nullable, while the
// description format spells absence as a missing key (and a missing `offset`/`out` as the Rust
// default). Returns the same reference when nothing was stripped.
export function stripNullFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item) => {
      const stripped = stripNullFields(item);
      changed = changed || stripped !== item;
      return stripped;
    });
    return changed ? items : value;
  }
  if (!isRecord(value)) {
    return value;
  }

  let changed = false;
  const stripped: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null) {
      changed = true;
      continue;
    }
    const nested = stripNullFields(entry);
    changed = changed || nested !== entry;
    stripped[key] = nested;
  }
  return changed ? stripped : value;
}

// A11: overwrites `next_id` with one greater than the largest positive integer shape id, or 1
// when there is none. A largest id of 65535 cannot be normalized within the u16 ids and is
// returned unchanged for validation to refuse. Returns the same reference when not applicable.
export function normalizeNextId(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.shapes)) {
    return value;
  }

  let largest: number | null = null;
  for (const shape of value.shapes) {
    const id = positiveIntegerId(shape);
    if (id !== null && (largest === null || id > largest)) {
      largest = id;
    }
  }

  if (largest !== null && largest >= MAX_U16_ID) {
    return value;
  }

  return { ...value, next_id: largest === null ? 1 : largest + 1 };
}
