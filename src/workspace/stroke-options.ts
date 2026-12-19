export interface StrokeOption {
  value: string;
  label: string;
  disabled: boolean;
}

// Spec 0028: the five standalone strokes accepted by generation policy, in display order.
export const STROKE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "light-round", label: "Light round" },
  { value: "heavy", label: "Heavy" },
  { value: "double", label: "Double" },
  { value: "ascii", label: "ASCII" },
];

export function isKnownStroke(value: string): boolean {
  return STROKE_OPTIONS.some((option) => option.value === value);
}

// The five standalone choices, plus a selected disabled fallback carrying the exact unknown
// value when an opened file holds a stroke outside them, so the select never misrepresents it.
export function strokeSelectOptions(current: string | null | undefined): StrokeOption[] {
  const known = STROKE_OPTIONS.map((option) => ({ ...option, disabled: false }));
  if (current === null || current === undefined || isKnownStroke(current)) {
    return known;
  }
  return [{ value: current, label: current, disabled: true }, ...known];
}
