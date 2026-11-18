"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, WifiOff, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED_KEY = "expense-ai-install-dismissed";
const INSTALL_DISMISSED_EVENT = "ea-install-dismissed-change";

function subscribeOnline(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function subscribeInstallDismissed(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onChange);
  window.addEventListener(INSTALL_DISMISSED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(INSTALL_DISMISSED_EVENT, onChange);
  };
}

function getInstallDismissedSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function PwaStatusBanners({
  offlineCached = false,
}: {
  readonly offlineCached?: boolean;
}) {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    () => true,
  );
  const dismissed = useSyncExternalStore(
    subscribeInstallDismissed,
    getInstallDismissedSnapshot,
    () => true,
  );
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const dismissInstallCard = () => {
    setInstallPrompt(null);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event(INSTALL_DISMISSED_EVENT));
  };

  const triggerInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === "accepted") {
      dismissInstallCard();
    }
  };

  return (
    <>
      {(!isOnline || offlineCached) && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-warning-tint)",
            borderColor: "var(--status-warning)",
            color: "var(--status-warning-text)",
          }}
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Kamu sedang offline. Menampilkan data terakhir.</span>
        </div>
      )}

      {installPrompt && !dismissed && (
        <div className="ea-card mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on-fill)",
              }}
            >
              Rp
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                Pasang Expense AI ke Layar Utama
              </p>
              <p
                className="text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                Akses dashboard keuangan lebih cepat layaknya aplikasi native.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={triggerInstall}
              className="ea-btn-primary inline-flex min-h-11 items-center gap-2 px-3.5 text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Pasang</span>
            </button>
            <button
              type="button"
              onClick={dismissInstallCard}
              aria-label="Tutup ajakan instalasi PWA"
              className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border"
              style={{
                borderColor: "var(--border)",
                color: "var(--text-secondary)",
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
