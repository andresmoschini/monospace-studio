import type { ReactElement } from "react";
import type { ToastMessage } from "./use-toast.ts";

export type { ToastMessage } from "./use-toast.ts";

export interface ToastProps {
  toast: ToastMessage | null;
}

export function Toast({ toast }: ToastProps): ReactElement | null {
  if (toast === null) {
    return null;
  }
  const role = toast.variant === "error" ? "alert" : "status";
  return (
    <div className="toast-container" data-testid="toast-container">
      <div key={toast.id} className={`toast toast-${toast.variant}`} role={role}>
        {toast.message}
      </div>
    </div>
  );
}
