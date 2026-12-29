import { afterEach, beforeEach } from "vitest";

// Minimal PointerEvent polyfill for jsdom: inherits MouseEvent coordinates, buttons, and modifiers
// while surfacing standard pointer properties.
export class PolyfillPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly width: number;
  readonly height: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly pointerType: string;
  readonly isPrimary: boolean;

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.width = init.width ?? 1;
    this.height = init.height ?? 1;
    this.pressure = init.pressure ?? 0;
    this.tangentialPressure = init.tangentialPressure ?? 0;
    this.tiltX = init.tiltX ?? 0;
    this.tiltY = init.tiltY ?? 0;
    this.twist = init.twist ?? 0;
    this.pointerType = init.pointerType ?? "mouse";
    this.isPrimary = init.isPrimary ?? true;
  }
}

type CaptureMethodName = "setPointerCapture" | "releasePointerCapture" | "hasPointerCapture";

interface SavedDescriptor {
  target: object;
  key: string;
  descriptor: PropertyDescriptor | undefined;
}

function captureSetFor(map: WeakMap<Element, Set<number>>, element: Element): Set<number> {
  let set = map.get(element);
  if (set === undefined) {
    set = new Set<number>();
    map.set(element, set);
  }
  return set;
}

function defineAndSave(
  saved: SavedDescriptor[],
  target: object,
  key: string,
  value: unknown,
): void {
  saved.push({
    target,
    key,
    descriptor: Object.getOwnPropertyDescriptor(target, key),
  });
  Object.defineProperty(target, key, {
    configurable: true,
    writable: true,
    value,
  });
}

function restoreSaved(saved: readonly SavedDescriptor[]): void {
  for (let i = saved.length - 1; i >= 0; i -= 1) {
    const entry = saved[i];
    if (entry === undefined) {
      continue;
    }
    if (entry.descriptor === undefined) {
      Reflect.deleteProperty(entry.target, entry.key);
    } else {
      Object.defineProperty(entry.target, entry.key, entry.descriptor);
    }
  }
}

// 0042-A9: installs PointerEvent and Element pointer-capture stubs backed by a per-element
// Set<number>, returning a teardown function that restores prior descriptors.
export function installPointerEventsSupport(): () => void {
  const captures = new WeakMap<Element, Set<number>>();
  const saved: SavedDescriptor[] = [];

  defineAndSave(saved, globalThis, "PointerEvent", PolyfillPointerEvent);

  const methods: Record<CaptureMethodName, (this: Element, pointerId: number) => unknown> = {
    setPointerCapture(this: Element, pointerId: number): void {
      captureSetFor(captures, this).add(pointerId);
    },
    releasePointerCapture(this: Element, pointerId: number): void {
      captures.get(this)?.delete(pointerId);
    },
    hasPointerCapture(this: Element, pointerId: number): boolean {
      return captures.get(this)?.has(pointerId) ?? false;
    },
  };

  for (const key of Object.keys(methods) as CaptureMethodName[]) {
    defineAndSave(saved, Element.prototype, key, methods[key]);
  }

  return () => {
    restoreSaved(saved);
  };
}

// Convenience hook matching isolateDiagramStorage: installs fresh pointer support around each test.
export function setupPointerEventsSupport(): void {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installPointerEventsSupport();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
}

// Creates a bubbling, cancelable PointerEvent with sensible defaults for jsdom interaction tests.
export function createPointerEvent(type: string, init: PointerEventInit = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    ...init,
  });
}
