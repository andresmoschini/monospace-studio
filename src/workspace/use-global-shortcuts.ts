import { useEffect, useLayoutEffect, useRef } from "react";
import { dispatchGlobalKeyDown } from "./shortcut-dispatch.ts";
import type { ShortcutHost } from "./shortcut-dispatch.ts";
import { readHistoryAvailability } from "./workspace-view-model.ts";

export type GlobalShortcutHost = Omit<ShortcutHost, "canUndo" | "canRedo">;

// Window keydown listener: the layout effect refreshes the latest host callbacks every commit
// so the single mounted listener always dispatches against current state.
export function useGlobalShortcuts(host: GlobalShortcutHost): void {
  const keyDownHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});

  useLayoutEffect(() => {
    keyDownHandlerRef.current = (event: KeyboardEvent): void => {
      const history = readHistoryAvailability(host.getSession());
      dispatchGlobalKeyDown(event, { ...host, ...history });
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      keyDownHandlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
