import { StrictMode } from "react";
import type { ReactNode } from "react";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSession } from "../test/support/fake-session.ts";
import type { Description, DiagramSession } from "./diagram-session.ts";
import { useDiagramSession } from "./use-diagram-session.ts";
import type { UseDiagramSession, UseDiagramSessionOptions } from "./use-diagram-session.ts";

const INITIAL: Description = { next_id: 1, shapes: [] };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useDiagramSession", () => {
  it("0010-A2: opens with the initial description, renders that session and exposes it", () => {
    const session = new FakeSession();
    const openSession = vi.fn((): DiagramSession => session);
    const renderSession = vi.fn((): boolean => true);

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession },
    });

    expect(openSession).toHaveBeenCalledTimes(1);
    expect(openSession).toHaveBeenCalledWith(INITIAL);
    expect(renderSession).toHaveBeenCalledWith(session);
    expect(result.current.getSession()).toBe(session);
    expect(result.current.isMounted()).toBe(true);
  });

  it("0010-A2: renders the replacement before assigning it, so the previous session is still active during render", () => {
    const sessionA = new FakeSession();
    const sessionB = new FakeSession();
    let latest: UseDiagramSession | null = null;
    let capturedDuringRender: DiagramSession | null | undefined;
    const openSession = vi.fn((): DiagramSession => sessionA);
    const renderSession = vi.fn((): boolean => {
      capturedDuringRender = latest?.getSession() ?? null;
      return true;
    });

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession },
    });
    latest = result.current;
    capturedDuringRender = undefined;

    let replaced = false;
    act(() => {
      replaced = result.current.replaceSession(sessionB);
    });

    expect(replaced).toBe(true);
    expect(renderSession).toHaveBeenCalledWith(sessionB);
    expect(capturedDuringRender).toBe(sessionA);
    expect(result.current.getSession()).toBe(sessionB);
    expect(sessionA.freeCount).toBe(1);
  });

  it("0010-A2: frees a session whose initial render is refused, assigns none and does not report an open error", () => {
    const session = new FakeSession();
    const openSession = vi.fn((): DiagramSession => session);
    const renderSession = vi.fn((): boolean => false);
    const onOpenError = vi.fn((): void => {});

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession, onOpenError },
    });

    expect(session.freeCount).toBe(1);
    expect(result.current.getSession()).toBeNull();
    expect(onOpenError).not.toHaveBeenCalled();
  });

  it("0010-A2: reports a throwing open through onOpenError and assigns no session", () => {
    const openSession = vi.fn((): DiagramSession => {
      throw new Error("open failed for test");
    });
    const renderSession = vi.fn((): boolean => true);
    const onOpenError = vi.fn((): void => {});

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession, onOpenError },
    });

    expect(onOpenError).toHaveBeenCalledTimes(1);
    expect(onOpenError).toHaveBeenCalledWith("Error: open failed for test");
    expect(renderSession).not.toHaveBeenCalled();
    expect(result.current.getSession()).toBeNull();
  });

  it("0010-A2: opens the initial fallback silently when the initial open throws", () => {
    const fallback = new FakeSession();
    const openSession = vi.fn((input: Description | string): DiagramSession => {
      if (input === "invalid draft") {
        throw new Error("invalid draft for test");
      }
      return fallback;
    });
    const renderSession = vi.fn((): boolean => true);
    const onInitialRejected = vi.fn((): void => {});
    const onOpenError = vi.fn((): void => {});

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: {
        initial: "invalid draft",
        initialFallback: INITIAL,
        openSession,
        renderSession,
        onInitialRejected,
        onOpenError,
      },
    });

    expect(openSession).toHaveBeenNthCalledWith(1, "invalid draft");
    expect(openSession).toHaveBeenNthCalledWith(2, INITIAL);
    expect(renderSession).toHaveBeenCalledTimes(1);
    expect(renderSession).toHaveBeenCalledWith(fallback);
    expect(onInitialRejected).toHaveBeenCalledTimes(1);
    expect(onOpenError).not.toHaveBeenCalled();
    expect(result.current.getSession()).toBe(fallback);
  });

  it("0010-A2: falls back when the initial render is refused, freeing the refused session", () => {
    const rejected = new FakeSession();
    const fallback = new FakeSession();
    let calls = 0;
    const openSession = vi.fn((): DiagramSession => {
      calls += 1;
      return calls === 1 ? rejected : fallback;
    });
    const renderSession = vi.fn((session: DiagramSession): boolean => session === fallback);
    const onInitialRejected = vi.fn((): void => {});
    const onOpenError = vi.fn((): void => {});

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: {
        initial: "refused draft",
        initialFallback: INITIAL,
        openSession,
        renderSession,
        onInitialRejected,
        onOpenError,
      },
    });

    expect(rejected.freeCount).toBe(1);
    expect(fallback.freeCount).toBe(0);
    expect(result.current.getSession()).toBe(fallback);
    expect(onInitialRejected).toHaveBeenCalledTimes(1);
    expect(onOpenError).not.toHaveBeenCalled();
  });

  it("0010-A2: replaces atomically on success, freeing the previous session exactly once", () => {
    const sessionA = new FakeSession();
    const sessionB = new FakeSession();
    const openSession = vi.fn((): DiagramSession => sessionA);
    const renderSession = vi.fn((): boolean => true);

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession },
    });

    let replaced = false;
    act(() => {
      replaced = result.current.replaceSession(sessionB);
    });

    expect(replaced).toBe(true);
    expect(result.current.getSession()).toBe(sessionB);
    expect(sessionA.freeCount).toBe(1);
    expect(sessionB.freeCount).toBe(0);
  });

  it("0010-A2: keeps the previous session live and frees the refused replacement on failure", () => {
    const sessionA = new FakeSession();
    const sessionB = new FakeSession();
    const openSession = vi.fn((): DiagramSession => sessionA);
    const renderSession = vi.fn((session: DiagramSession): boolean => session !== sessionB);

    const { result } = renderHook((props: UseDiagramSessionOptions) => useDiagramSession(props), {
      initialProps: { initial: INITIAL, openSession, renderSession },
    });

    let replaced = true;
    act(() => {
      replaced = result.current.replaceSession(sessionB);
    });

    expect(replaced).toBe(false);
    expect(result.current.getSession()).toBe(sessionA);
    expect(sessionA.freeCount).toBe(0);
    expect(sessionB.freeCount).toBe(1);
  });

  it("0010-A2: frees the active session exactly once on unmount, reports unmounted and cleans up once", () => {
    const session = new FakeSession();
    const openSession = vi.fn((): DiagramSession => session);
    const renderSession = vi.fn((): boolean => true);
    const onCleanup = vi.fn((): void => {});

    const { result, unmount } = renderHook(
      (props: UseDiagramSessionOptions) => useDiagramSession(props),
      { initialProps: { initial: INITIAL, openSession, renderSession, onCleanup } },
    );

    unmount();

    expect(session.freeCount).toBe(1);
    expect(result.current.isMounted()).toBe(false);
    expect(result.current.getSession()).toBeNull();
    expect(onCleanup).toHaveBeenCalledTimes(1);
  });

  it("0010-A2: leaves exactly one live session under StrictMode remounting", () => {
    const created: FakeSession[] = [];
    const openSession = vi.fn((): DiagramSession => {
      const session = new FakeSession();
      created.push(session);
      return session;
    });
    const renderSession = vi.fn((): boolean => true);
    let api: UseDiagramSession | null = null;
    function Harness(): ReactNode {
      api = useDiagramSession({ initial: INITIAL, openSession, renderSession });
      return null;
    }

    // A rendered component (not renderHook) so StrictMode really simulates
    // the mount -> cleanup -> remount cycle in this environment.
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    if (api === null) {
      throw new Error("hook harness did not render");
    }
    const current: UseDiagramSession = api;

    expect(openSession).toHaveBeenCalledTimes(2);
    expect(created).toHaveLength(2);
    const live = created.filter((session) => session.freeCount === 0);
    const freed = created.filter((session) => session.freeCount === 1);
    expect(live).toHaveLength(1);
    expect(freed).toHaveLength(1);
    expect(current.getSession()).toBe(live[0]);
  });

  it("0010-A3: changing callback identities after mount neither frees nor reopens, and replacement uses the latest callbacks", () => {
    const sessionA = new FakeSession();
    const sessionB = new FakeSession();
    const openFirst = vi.fn((): DiagramSession => sessionA);
    const renderFirst = vi.fn((): boolean => true);
    const onOpenErrorFirst = vi.fn((): void => {});
    const onCleanupFirst = vi.fn((): void => {});

    const { result, rerender, unmount } = renderHook(
      (props: UseDiagramSessionOptions) => useDiagramSession(props),
      {
        initialProps: {
          initial: INITIAL,
          openSession: openFirst,
          renderSession: renderFirst,
          onOpenError: onOpenErrorFirst,
          onCleanup: onCleanupFirst,
        },
      },
    );
    expect(result.current.getSession()).toBe(sessionA);
    const renderFirstCallsAfterMount = renderFirst.mock.calls.length;

    const openSecond = vi.fn((): DiagramSession => sessionB);
    const renderSecond = vi.fn((): boolean => true);
    const onOpenErrorSecond = vi.fn((): void => {});
    const onCleanupSecond = vi.fn((): void => {});

    rerender({
      initial: INITIAL,
      openSession: openSecond,
      renderSession: renderSecond,
      onOpenError: onOpenErrorSecond,
      onCleanup: onCleanupSecond,
    });

    expect(openSecond).not.toHaveBeenCalled();
    expect(openFirst).toHaveBeenCalledTimes(1);
    expect(sessionA.freeCount).toBe(0);
    expect(result.current.getSession()).toBe(sessionA);

    let replaced = false;
    act(() => {
      replaced = result.current.replaceSession(sessionB);
    });

    expect(replaced).toBe(true);
    expect(renderSecond).toHaveBeenCalledWith(sessionB);
    expect(renderFirst.mock.calls.length).toBe(renderFirstCallsAfterMount);
    expect(result.current.getSession()).toBe(sessionB);
    expect(sessionA.freeCount).toBe(1);

    unmount();
    expect(onCleanupSecond).toHaveBeenCalledTimes(1);
    expect(onCleanupFirst).not.toHaveBeenCalled();
  });
});
