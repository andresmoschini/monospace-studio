// cspell:ignore loadingdone
import { describe, expect, it, vi } from "vitest";
import { measureCellMetrics, measureRootFontSize, subscribeFontMetricsChange } from "./measure.ts";

type FakeFontListener = () => void;

function createFakeFontSet(options: { ready?: Promise<unknown>; withListeners?: boolean } = {}) {
  const listeners = new Map<string, Set<FakeFontListener>>();
  const addEventListener = vi.fn((type: string, listener: FakeFontListener) => {
    const set = listeners.get(type) ?? new Set<FakeFontListener>();
    set.add(listener);
    listeners.set(type, set);
  });
  const removeEventListener = vi.fn((type: string, listener: FakeFontListener) => {
    listeners.get(type)?.delete(listener);
  });
  const fontSet = {
    ready: options.ready ?? Promise.resolve(),
    ...(options.withListeners === false ? {} : { addEventListener, removeEventListener }),
  };
  return {
    addEventListener,
    removeEventListener,
    doc: { fonts: fontSet } as unknown as Document,
    emit: (type: string): void => {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener();
      }
    },
  };
}

describe("cell metrics measurement", () => {
  it("0042-A3: measureCellMetrics measures glyph width and line stride from the probe text Range", () => {
    const probe = document.createElement("div");
    probe.textContent = "0123456789ab\nsecond line";
    const createRangeSpy = vi.spyOn(document, "createRange").mockImplementation(() => {
      let start = 0;
      return {
        setStart: (_node: Node, offset: number) => {
          start = offset;
        },
        setEnd: () => {},
        getBoundingClientRect: () =>
          (start === 0 ? { width: 60, top: 10 } : { width: 6, top: 32 }) as DOMRect,
      } as unknown as Range;
    });
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 6, lineHeight: 22 });
    } finally {
      createRangeSpy.mockRestore();
    }
  });

  it("0042-A3: measureCellMetrics falls back through computed line height, font ratio, and zoom", () => {
    const probe = document.createElement("div");
    probe.textContent = "single line";
    probe.style.fontSize = "20px";
    probe.style.lineHeight = "30px";
    document.body.append(probe);
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 30 });

      probe.style.lineHeight = "normal";
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 23 });
    } finally {
      probe.remove();
    }

    const computedSpy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
      fontSize: "",
      lineHeight: "normal",
    } as CSSStyleDeclaration);
    try {
      const fallback = measureCellMetrics(document.createElement("div"), 2);
      expect(fallback.charWidth).toBeCloseTo(15.6);
      expect(fallback.lineHeight).toBeCloseTo(29.9);
    } finally {
      computedSpy.mockRestore();
    }
  });

  it("0042-A3: measureRootFontSize reads document root font size and falls back to 16px", () => {
    const previous = document.documentElement.style.fontSize;
    try {
      document.documentElement.style.fontSize = "14px";
      expect(measureRootFontSize(document)).toBe(14);

      const spy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
        fontSize: "",
      } as CSSStyleDeclaration);
      try {
        expect(measureRootFontSize(document)).toBe(16);
      } finally {
        spy.mockRestore();
      }
    } finally {
      document.documentElement.style.fontSize = previous;
    }
  });
});

describe("font metrics change subscription", () => {
  it("notifies when document.fonts.ready resolves", async () => {
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const { doc, addEventListener, removeEventListener } = createFakeFontSet({ ready });
    const onFontsLoaded = vi.fn();
    const unsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);

    expect(addEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    expect(onFontsLoaded).not.toHaveBeenCalled();
    resolveReady();
    await ready;
    await Promise.resolve();
    expect(onFontsLoaded).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
  });

  it("notifies on loadingdone and stops after cleanup", () => {
    const { doc, emit, removeEventListener } = createFakeFontSet({ ready: new Promise(() => {}) });
    const onFontsLoaded = vi.fn();
    const unsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);

    emit("loadingdone");
    expect(onFontsLoaded).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
    emit("loadingdone");
    expect(onFontsLoaded).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending ready notification after cleanup", async () => {
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const { doc } = createFakeFontSet({ ready });
    const onFontsLoaded = vi.fn();
    const unsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);

    unsubscribe();
    resolveReady();
    await ready;
    await Promise.resolve();
    expect(onFontsLoaded).not.toHaveBeenCalled();
  });

  it("silences a rejected document.fonts.ready", async () => {
    const ready = Promise.reject(new Error("font load failed"));
    const { doc } = createFakeFontSet({ ready });
    const onFontsLoaded = vi.fn();
    const unsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);

    await ready.catch(() => {});
    await Promise.resolve();
    expect(onFontsLoaded).not.toHaveBeenCalled();
    expect(() => unsubscribe()).not.toThrow();
  });

  it("is a safe no-op without document.fonts or listener methods", async () => {
    const onFontsLoaded = vi.fn();
    const missingFontsUnsubscribe = subscribeFontMetricsChange({} as Document, onFontsLoaded);
    expect(() => missingFontsUnsubscribe()).not.toThrow();
    expect(onFontsLoaded).not.toHaveBeenCalled();

    const nullFontsUnsubscribe = subscribeFontMetricsChange(
      { fonts: null } as unknown as Document,
      onFontsLoaded,
    );
    expect(() => nullFontsUnsubscribe()).not.toThrow();
    expect(onFontsLoaded).not.toHaveBeenCalled();

    const { doc } = createFakeFontSet({ withListeners: false });
    const listenerFreeUnsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);
    await Promise.resolve();
    expect(onFontsLoaded).toHaveBeenCalledTimes(1);
    expect(() => listenerFreeUnsubscribe()).not.toThrow();
  });

  it("tolerates a font set with addEventListener but no removeEventListener", () => {
    const addEventListener = vi.fn();
    const doc = {
      fonts: { ready: new Promise(() => {}), addEventListener },
    } as unknown as Document;
    const onFontsLoaded = vi.fn();
    const unsubscribe = subscribeFontMetricsChange(doc, onFontsLoaded);

    expect(addEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    expect(() => unsubscribe()).not.toThrow();
  });
});
