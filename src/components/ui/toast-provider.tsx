"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void | Promise<void>;
}

export interface ToastInput {
  readonly title: string;
  readonly description?: string;
  readonly variant?: ToastVariant;
  readonly durationMs?: number;
  readonly action?: ToastAction;
}

interface ActiveToast extends Required<Omit<ToastInput, "action" | "description">> {
  readonly id: string;
  readonly description?: string;
  readonly action?: ToastAction;
}

interface ToastContextValue {
  readonly showToast: (toast: ToastInput) => void;
  readonly dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast harus dipakai di dalam ToastProvider.");
  }
  return ctx;
}

const VARIANT_META: Record<
  ToastVariant,
  {
    borderColor: string;
    iconColor: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    borderColor: "var(--status-safe)",
    iconColor: "var(--status-safe-text)",
    Icon: CheckCircle2,
  },
  warning: {
    borderColor: "var(--status-warning)",
    iconColor: "var(--status-warning-text)",
    Icon: AlertTriangle,
  },
  error: {
    borderColor: "var(--status-danger)",
    iconColor: "var(--status-danger-text)",
    Icon: XCircle,
  },
  info: {
    borderColor: "var(--border)",
    iconColor: "var(--brand-text)",
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (input: ToastInput) => {
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const durationMs = input.durationMs ?? (input.action ? 7000 : 4500);

      const entry: ActiveToast = {
        id,
        title: input.title,
        description: input.description,
        variant: input.variant ?? "info",
        durationMs,
        action: input.action,
      };

      setToasts((prev) => [...prev.slice(-3), entry]);

      if (durationMs > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }
    },
    [dismissToast],
  );

  // Sync popover="manual" top-layer visibility with active toasts
  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== "function") return;

    try {
      if (toasts.length > 0 && !el.matches(":popover-open")) {
        el.showPopover();
      } else if (toasts.length === 0 && el.matches(":popover-open")) {
        el.hidePopover();
      }
    } catch {
      // Safe fallback when popover API cannot promote in non-DOM test envs
    }
  }, [toasts.length]);

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      for (const t of map.values()) {
        clearTimeout(t);
      }
      map.clear();
    };
  }, []);

  const value = useMemo(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        ref={popoverRef}
        {...({ popover: "manual" } as Record<string, string>)}
        className="ea-toast-layer"
        aria-live="polite"
        aria-atomic="false"
        role="region"
        aria-label="Pemberitahuan aplikasi"
      >
        {toasts.length > 0 && (
          <div className="flex flex-col gap-2.5">
            {toasts.map((toast) => {
              const meta = VARIANT_META[toast.variant];
              const Icon = meta.Icon;
              return (
                <div
                  key={toast.id}
                  className="ea-card flex items-start gap-3 p-3.5 shadow-lg"
                  style={{
                    borderColor: meta.borderColor,
                    borderInlineStartWidth: "4px",
                  }}
                >
                  <Icon
                    aria-hidden="true"
                    className="mt-0.5 h-5 w-5 shrink-0"
                    style={{ color: meta.iconColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{toast.title}</p>
                    {toast.description && (
                      <p
                        className="mt-0.5 text-xs"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {toast.description}
                      </p>
                    )}
                    {toast.action && (
                      <button
                        type="button"
                        onClick={async () => {
                          await toast.action?.onClick();
                          dismissToast(toast.id);
                        }}
                        className="mt-2 inline-flex min-h-9 items-center rounded-lg border px-2.5 py-1 text-xs font-semibold"
                        style={{
                          borderColor: "var(--border)",
                          color: "var(--brand-text)",
                          backgroundColor: "var(--bg)",
                        }}
                      >
                        {toast.action.label}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    aria-label="Tutup pemberitahuan"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:opacity-80"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
