import { useEffect, useRef, useState } from "react";

export type ToastVariant = "info" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  variant: ToastVariant;
}

export interface ToastController {
  toast: ToastMessage | null;
  showToast: (message: string, variant?: ToastVariant) => void;
  dismissToast: () => void;
}

export const TOAST_DURATION_MS = 3000;

export function useToast(durationMs: number = TOAST_DURATION_MS): ToastController {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  function clearTimer(): void {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function showToast(message: string, variant: ToastVariant = "info"): void {
    clearTimer();
    nextIdRef.current += 1;
    setToast({ id: nextIdRef.current, message, variant });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setToast(null);
    }, durationMs);
  }

  function dismissToast(): void {
    clearTimer();
    setToast(null);
  }

  return { toast, showToast, dismissToast };
}
