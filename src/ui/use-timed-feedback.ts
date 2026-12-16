import { useEffect, useRef, useState } from "react";

export interface TimedFeedback<T> {
  value: T;
  activate: (value: T) => void;
  reset: () => void;
}

export function useTimedFeedback<T>(
  initialValue: T,
  idleValue: T,
  durationMs: number,
): TimedFeedback<T> {
  const [value, setValue] = useState<T>(initialValue);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  function activate(next: T): void {
    setValue(next);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setValue(idleValue);
    }, durationMs);
  }

  function reset(): void {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setValue(initialValue);
  }

  return { value, activate, reset };
}
