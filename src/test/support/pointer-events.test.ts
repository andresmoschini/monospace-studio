import { describe, expect, it } from "vitest";
import {
  PolyfillPointerEvent,
  createPointerEvent,
  installPointerEventsSupport,
  setupPointerEventsSupport,
} from "./pointer-events.ts";

describe("pointer-events jsdom test support", () => {
  it("0042-A9: polyfills PointerEvent inheriting MouseEvent and Element pointer capture backed by Set<number>", () => {
    const restore = installPointerEventsSupport();
    try {
      expect(globalThis.PointerEvent).toBe(PolyfillPointerEvent);

      const defaultEvent = createPointerEvent("pointerdown");
      expect(defaultEvent).toBeInstanceOf(MouseEvent);
      expect(defaultEvent).toBeInstanceOf(PolyfillPointerEvent);
      expect(defaultEvent.bubbles).toBe(true);
      expect(defaultEvent.cancelable).toBe(true);
      expect(defaultEvent.pointerId).toBe(0);
      expect(defaultEvent.pointerType).toBe("mouse");
      expect(defaultEvent.isPrimary).toBe(true);
      expect(defaultEvent.width).toBe(1);
      expect(defaultEvent.height).toBe(1);
      expect(defaultEvent.pressure).toBe(0);
      expect(defaultEvent.tangentialPressure).toBe(0);
      expect(defaultEvent.tiltX).toBe(0);
      expect(defaultEvent.tiltY).toBe(0);
      expect(defaultEvent.twist).toBe(0);

      const customEvent = createPointerEvent("pointermove", {
        clientX: 120,
        clientY: 85,
        button: 1,
        buttons: 4,
        pointerId: 7,
        width: 12,
        height: 14,
        pressure: 0.5,
        tangentialPressure: 0.25,
        tiltX: 10,
        tiltY: -5,
        twist: 30,
        pointerType: "pen",
        isPrimary: false,
      });
      expect(customEvent.clientX).toBe(120);
      expect(customEvent.clientY).toBe(85);
      expect(customEvent.button).toBe(1);
      expect(customEvent.buttons).toBe(4);
      expect(customEvent.pointerId).toBe(7);
      expect(customEvent.width).toBe(12);
      expect(customEvent.height).toBe(14);
      expect(customEvent.pressure).toBe(0.5);
      expect(customEvent.tangentialPressure).toBe(0.25);
      expect(customEvent.tiltX).toBe(10);
      expect(customEvent.tiltY).toBe(-5);
      expect(customEvent.twist).toBe(30);
      expect(customEvent.pointerType).toBe("pen");
      expect(customEvent.isPrimary).toBe(false);

      const first = document.createElement("div");
      const second = document.createElement("div");

      expect(first.hasPointerCapture(1)).toBe(false);
      // Releasing an uncaptured pointer is a safe no-op.
      first.releasePointerCapture(1);
      expect(first.hasPointerCapture(1)).toBe(false);

      first.setPointerCapture(1);
      first.setPointerCapture(2);
      expect(first.hasPointerCapture(1)).toBe(true);
      expect(first.hasPointerCapture(2)).toBe(true);
      expect(second.hasPointerCapture(1)).toBe(false);

      first.releasePointerCapture(1);
      expect(first.hasPointerCapture(1)).toBe(false);
      expect(first.hasPointerCapture(2)).toBe(true);
    } finally {
      restore();
    }
  });

  it("0042-A9: restores prior descriptors on teardown, including pre-existing definitions", () => {
    const originalPointerEvent = Object.getOwnPropertyDescriptor(globalThis, "PointerEvent");
    const originalSet = Object.getOwnPropertyDescriptor(Element.prototype, "setPointerCapture");

    const fakeCapture = (): void => {};
    Object.defineProperty(Element.prototype, "setPointerCapture", {
      configurable: true,
      writable: true,
      value: fakeCapture,
    });

    try {
      const restore = installPointerEventsSupport();
      expect(
        Object.getOwnPropertyDescriptor(Element.prototype, "setPointerCapture")?.value,
      ).not.toBe(fakeCapture);
      restore();
      expect(Object.getOwnPropertyDescriptor(Element.prototype, "setPointerCapture")?.value).toBe(
        fakeCapture,
      );
      expect(Object.getOwnPropertyDescriptor(globalThis, "PointerEvent")).toEqual(
        originalPointerEvent,
      );
    } finally {
      if (originalSet === undefined) {
        Reflect.deleteProperty(Element.prototype, "setPointerCapture");
      } else {
        Object.defineProperty(Element.prototype, "setPointerCapture", originalSet);
      }
    }
  });

  describe("setupPointerEventsSupport lifecycle hook", () => {
    setupPointerEventsSupport();

    it("0042-A9: installs fresh capture tracking per test automatically", () => {
      const element = document.createElement("div");
      element.setPointerCapture(42);
      expect(element.hasPointerCapture(42)).toBe(true);
      const event = createPointerEvent("pointerup", { pointerId: 42 });
      expect(event.pointerId).toBe(42);
    });
  });
});
