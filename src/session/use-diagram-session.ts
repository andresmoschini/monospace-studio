import { useCallback, useLayoutEffect, useRef } from "react";
import type { Description } from "./diagram-session.ts";
import { freeDiagramSession } from "./diagram-session.ts";
import type { DiagramSession, OpenSession } from "./diagram-session.ts";

export interface UseDiagramSessionOptions {
  initial: Description | string;
  openSession: OpenSession;
  renderSession: (session: DiagramSession) => boolean;
  onOpenError?: (message: string) => void;
  onCleanup?: () => void;
}

export interface UseDiagramSession {
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
}

export function useDiagramSession({
  initial,
  openSession,
  renderSession,
  onOpenError,
  onCleanup,
}: UseDiagramSessionOptions): UseDiagramSession {
  const sessionRef = useRef<DiagramSession | null>(null);
  const mountedRef = useRef<boolean>(false);
  // Latest-ref: callbacks are read from this ref at operation time, so a
  // new callback identity after mount neither reopens the session nor is
  // ignored by later operations. The ref starts with the first render's
  // callbacks and is refreshed after every commit.
  const callbacksRef = useRef({ openSession, renderSession, onOpenError, onCleanup });

  useLayoutEffect(() => {
    callbacksRef.current = { openSession, renderSession, onOpenError, onCleanup };
  });

  // Opens before the first paint, rendering before assigning: a refused
  // initial render frees the new session and assigns none, and a throwing
  // open reports through onOpenError. Depends only on `initial`; under
  // StrictMode the cleanup frees the first session and the remount effect
  // reopens, leaving exactly one live session.
  useLayoutEffect(() => {
    mountedRef.current = true;
    if (sessionRef.current === null) {
      let session: DiagramSession | null = null;
      let openError: string | null = null;
      try {
        session = callbacksRef.current.openSession(initial);
      } catch (error) {
        openError = String(error);
      }
      if (session !== null) {
        if (callbacksRef.current.renderSession(session)) {
          sessionRef.current = session;
        } else {
          freeDiagramSession(session);
        }
      } else if (openError !== null) {
        callbacksRef.current.onOpenError?.(openError);
      }
    }
    return () => {
      mountedRef.current = false;
      freeDiagramSession(sessionRef.current);
      sessionRef.current = null;
      callbacksRef.current.onCleanup?.();
    };
  }, [initial]);

  const getSession = useCallback((): DiagramSession | null => sessionRef.current, []);

  const isMounted = useCallback((): boolean => mountedRef.current, []);

  // Atomic replacement: render the new session first, and only swap and
  // free the previous one after that render succeeds. A refusal frees the
  // new session and keeps the previous session untouched.
  const replaceSession = useCallback((next: DiagramSession): boolean => {
    const previous = sessionRef.current;
    if (!callbacksRef.current.renderSession(next)) {
      if (previous !== next) {
        freeDiagramSession(next);
      }
      return false;
    }
    if (previous !== next) {
      sessionRef.current = next;
      freeDiagramSession(previous);
    }
    return true;
  }, []);

  return { getSession, replaceSession, isMounted };
}
