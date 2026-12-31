import { useEffect } from "react";
import type { DiagramSession, OpenSession } from "../session/diagram-session.ts";
import { freeDiagramSession } from "../session/diagram-session.ts";
import { readDiagramDraft, removeDiagramDraft } from "../session/diagram-storage.ts";
import {
  MAX_SHARE_URL_LENGTH,
  decodeDiagramHash,
  encodeDiagramHash,
  extractDiagramHashParam,
} from "../share/url-codec.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "../canvas/complete-text.ts";
import { copyText } from "../ui/clipboard.ts";
import { downloadTextFile } from "../ui/download.ts";
import { useToast } from "../ui/use-toast.ts";
import type { ToastMessage } from "../ui/use-toast.ts";

export { removeDiagramDraft } from "../session/diagram-storage.ts";

// Spec 0027: with no shared link, resolve the saved draft before the initial session opens so
// the first paint already shows the recovered diagram, never an empty frame.
export function resolveStartupDraft(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    if (extractDiagramHashParam(window.location.hash) !== null) {
      return null;
    }
  } catch {
    return null;
  }
  return readDiagramDraft();
}

export interface ReplacementFlags {
  clearHash: boolean;
  clearAlert: boolean;
  persist: boolean;
}

export interface DocumentIoOptions {
  openSession: OpenSession;
  getSession: () => DiagramSession | null;
  isMounted: () => boolean;
  runUserMutation: (action?: () => void) => boolean;
  replaceSessionAndClearSelection: (next: DiagramSession, options: ReplacementFlags) => boolean;
  getLastError: () => string | null;
  setError: (error: string | null) => void;
  clearGenerationState: () => void;
  clearDiagram: () => boolean;
  onCloseNewDiagramModal: () => void;
}

export interface DocumentIo {
  toast: ToastMessage | null;
  startNewDiagram: () => void;
  handleNew: () => void;
  handleShare: () => Promise<void>;
  handleCopyDiagram: () => void;
  handleOpenFile: (file: File) => Promise<void>;
  handleSaveJson: () => void;
  handleSaveText: () => void;
}

// Document in/out in the browser: shared links, clipboard and downloads, file open, local
// draft recovery, and startup from `#d=` or a saved draft. Every write is gated by the
// mutation lock and every async continuation checks that its session is still mounted.
export function useDocumentIo(options: DocumentIoOptions): DocumentIo {
  const {
    openSession,
    getSession,
    isMounted,
    runUserMutation,
    replaceSessionAndClearSelection,
    getLastError,
    setError,
    clearGenerationState,
    clearDiagram,
    onCloseNewDiagramModal,
  } = options;
  const toast = useToast();

  // Spec 0027: a valid saved draft opens through the same session factory and replacement path
  // with empty history, no selection and origin (0,0). An unopenable draft is removed silently.
  function restoreSavedDraft(clearAlert: boolean): boolean {
    const draft = readDiagramDraft();
    if (draft === null) {
      return false;
    }
    let session: DiagramSession;
    try {
      session = openSession(draft);
    } catch {
      removeDiagramDraft();
      return false;
    }
    const previousError = getLastError();
    const adopted = replaceSessionAndClearSelection(session, {
      clearHash: true,
      clearAlert,
      persist: false,
    });
    if (adopted) {
      clearGenerationState();
      return true;
    }
    removeDiagramDraft();
    if (getLastError() !== previousError) {
      setError(clearAlert ? null : previousError);
    }
    return false;
  }

  useEffect(() => {
    let cancelled = false;
    const hash = window.location.hash;
    let payload: string | null;
    try {
      payload = extractDiagramHashParam(hash);
    } catch (error) {
      setError(`Invalid shared diagram link: ${String(error)}`);
      void (async () => {
        await Promise.resolve();
        if (!cancelled) {
          restoreSavedDraft(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    if (payload === null) {
      // Spec 0027: the saved draft already resolved as the initial session above.
      return;
    }
    void (async () => {
      let json: string;
      try {
        json = await decodeDiagramHash(hash);
      } catch (error) {
        if (!cancelled && window.location.hash === hash) {
          setError(`Invalid shared diagram link: ${String(error)}`);
          restoreSavedDraft(false);
        }
        return;
      }
      if (cancelled || window.location.hash !== hash) {
        return;
      }
      let session: DiagramSession;
      try {
        session = openSession(json);
      } catch (error) {
        if (!cancelled && window.location.hash === hash) {
          setError(`Invalid shared diagram link: ${String(error)}`);
          restoreSavedDraft(false);
        }
        return;
      }
      if (cancelled || window.location.hash !== hash) {
        freeDiagramSession(session);
        return;
      }
      if (
        replaceSessionAndClearSelection(session, {
          clearHash: false,
          clearAlert: true,
          persist: false,
        })
      ) {
        clearGenerationState();
      } else {
        restoreSavedDraft(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Spec 0026: New diagram opens a fresh empty session through the factory and adopts it
  // through the single replacement path. A failed open or refused render keeps the previous
  // session, picture, selection and telemetry, and shows the error in role="alert".
  function startNewDiagram(): void {
    let adopted = false;
    try {
      const next = openSession({ next_id: 1, shapes: [] });
      adopted = replaceSessionAndClearSelection(next, {
        clearHash: true,
        clearAlert: true,
        persist: true,
      });
    } catch (error) {
      setError(String(error));
    }
    if (adopted) {
      clearGenerationState();
    }
    onCloseNewDiagramModal();
  }

  // Spec 0049: File → New clears a non-empty session in one undoable step and
  // confirms it with an informative toast. Without an active session it falls
  // back to opening an empty session through the factory.
  function handleNew(): void {
    if (!runUserMutation()) {
      return;
    }
    if (getSession() === null) {
      startNewDiagram();
      return;
    }
    if (clearDiagram()) {
      toast.showToast("Canvas cleared", "info");
    }
  }

  async function handleShare(): Promise<void> {
    const session = getSession();
    if (session === null) {
      return;
    }
    let serialized: string;
    try {
      serialized = session.serialize();
    } catch (error) {
      toast.showToast(String(error), "error");
      return;
    }
    let hash: string;
    try {
      hash = await encodeDiagramHash(serialized);
    } catch (error) {
      if (!isMounted()) {
        return;
      }
      toast.showToast(String(error), "error");
      return;
    }
    if (!isMounted()) {
      return;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    if (shareUrl.length > MAX_SHARE_URL_LENGTH) {
      toast.showToast(
        "This diagram is too large for a shareable link. Use Save diagram as JSON instead.",
        "error",
      );
      return;
    }
    copyText(
      shareUrl,
      () => {
        if (!isMounted()) {
          return;
        }
        toast.showToast("Share link copied", "info");
      },
      (error) => {
        if (!isMounted()) {
          return;
        }
        toast.showToast(`Could not share diagram: ${String(error)}`, "error");
      },
    );
  }

  function handleCopyDiagram(): void {
    const session = getSession();
    if (session === null) return;
    let text: string;
    try {
      text = renderCompleteDiagramText(session);
    } catch (error) {
      toast.showToast(String(error), "error");
      return;
    }

    copyText(
      formatDiagramAsMarkdown(text),
      () => {
        if (!isMounted()) return;
        toast.showToast("Copied as Markdown", "info");
      },
      (error) => {
        if (!isMounted()) return;
        toast.showToast(`Could not copy diagram: ${String(error)}`, "error");
      },
    );
  }

  // Spec 0007 open: the file is read in the browser and opened through the same
  // session factory as every other open, then adopted through the single
  // replacement path (which frees the previous session, renders the new one and
  // clears the selection); a refusal at any step alerts and leaves the previous
  // session and picture untouched.
  async function handleOpenFile(file: File): Promise<void> {
    if (!runUserMutation()) {
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      setError(String(error));
      return;
    }
    if (!runUserMutation()) {
      return;
    }
    let session: DiagramSession;
    try {
      session = openSession(text);
    } catch (error) {
      setError(String(error));
      return;
    }
    if (!runUserMutation()) {
      freeDiagramSession(session);
      return;
    }
    if (
      replaceSessionAndClearSelection(session, {
        clearHash: true,
        clearAlert: true,
        persist: true,
      })
    ) {
      clearGenerationState();
    }
  }

  // Spec 0007 save: JSON is the session's saved description; text is the
  // complete diagram over its footprint, never clipped to the visible window.
  function handleSaveJson(): void {
    const session = getSession();
    if (session === null) {
      return;
    }
    try {
      downloadTextFile("diagram.json", session.serialize(), "application/json");
    } catch (error) {
      setError(String(error));
      return;
    }
    if (getLastError() !== null) {
      setError(null);
    }
  }

  function handleSaveText(): void {
    const session = getSession();
    if (session === null) {
      return;
    }
    try {
      downloadTextFile("diagram.txt", renderCompleteDiagramText(session), "text/plain");
    } catch (error) {
      setError(String(error));
      return;
    }
    if (getLastError() !== null) {
      setError(null);
    }
  }

  return {
    toast: toast.toast,
    startNewDiagram,
    handleNew,
    handleShare,
    handleCopyDiagram,
    handleOpenFile,
    handleSaveJson,
    handleSaveText,
  };
}
