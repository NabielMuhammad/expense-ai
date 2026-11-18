"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export type ColorSchemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "color-scheme";
const THEME_EVENT = "ea-theme-change";

function getSystemSchemeSnapshot(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readStoredSchemeSnapshot(): ColorSchemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === "light" || val === "dark") return val;
    return "system";
  } catch {
    return "system";
  }
}

function applySchemeMeta(pref: ColorSchemePreference): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", pref === "system" ? "light dark" : pref);
  }
}

function subscribeColorScheme(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      applySchemeMeta(readStoredSchemeSnapshot());
      onChange();
    }
  };

  mq.addEventListener("change", onChange);
  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, onChange);

  return () => {
    mq.removeEventListener("change", onChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}

function getColorSchemeSnapshot(): string {
  return `${readStoredSchemeSnapshot()}:${getSystemSchemeSnapshot()}`;
}

function getColorSchemeServerSnapshot(): string {
  return "system:light";
}

const emptySubscribe = () => () => {};

export function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export function useColorScheme() {
  const mounted = useIsClient();
  const composite = useSyncExternalStore(
    subscribeColorScheme,
    getColorSchemeSnapshot,
    getColorSchemeServerSnapshot,
  );

  const [prefPart, sysPart] = composite.split(":") as [
    ColorSchemePreference,
    "light" | "dark",
  ];
  const preference: ColorSchemePreference = prefPart ?? "system";
  const systemScheme: "light" | "dark" = sysPart ?? "light";
  const resolvedScheme: "light" | "dark" =
    preference === "system" ? systemScheme : preference;

  const setPreference = useCallback((next: ColorSchemePreference) => {
    try {
      if (next === "system") {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore blocked storage; still apply theme on page
    }
    applySchemeMeta(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTwoState = useCallback(() => {
    const currentResolved: "light" | "dark" =
      preference === "system" ? systemScheme : preference;
    const target: "light" | "dark" =
      currentResolved === "dark" ? "light" : "dark";

    // Two-state toggle removes stored override when target equals current system preference
    if (target === systemScheme) {
      setPreference("system");
    } else {
      setPreference(target);
    }
  }, [preference, systemScheme, setPreference]);

  return {
    mounted,
    preference,
    resolvedScheme,
    systemScheme,
    setPreference,
    toggleTwoState,
  };
}

/**
 * Compact two-state toggle for sidebar footer card per dark-mode-toggle.
 */
export function SidebarThemeToggle({
  compact = false,
}: {
  readonly compact?: boolean;
}) {
  const { mounted, resolvedScheme, toggleTwoState } = useColorScheme();
  const isDark = mounted && resolvedScheme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTwoState}
      aria-label={isDark ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
      aria-pressed={isDark}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border px-3 text-xs font-medium transition-colors hover:opacity-90"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--bg)",
        color: "var(--text)",
      }}
    >
      {isDark ? (
        <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      {!compact && <span>{isDark ? "Terang" : "Gelap"}</span>}
    </button>
  );
}

/**
 * Explicit three-state selector for the Settings page (Terang / Gelap / Sistem).
 */
export function SettingsThemeSelector() {
  const { mounted, preference, systemScheme, setPreference } = useColorScheme();

  const options: Array<{
    value: ColorSchemePreference;
    label: string;
    description: string;
    Icon: typeof Sun;
  }> = [
    {
      value: "light",
      label: "Terang",
      description: "Latar Cream #F3EEE3 hangat",
      Icon: Sun,
    },
    {
      value: "dark",
      label: "Gelap",
      description: "Latar Ink #111111 nyaman malam",
      Icon: Moon,
    },
    {
      value: "system",
      label: mounted
        ? `Sistem (saat ini ${systemScheme === "dark" ? "Gelap" : "Terang"})`
        : "Sistem",
      description: "Ikuti tema perangkat secara otomatis",
      Icon: Monitor,
    },
  ];

  return (
    <fieldset className="grid gap-3 sm:grid-cols-3">
      <legend className="visually-hidden">Pilih tema tampilan</legend>
      {options.map((opt) => {
        const selected = mounted ? preference === opt.value : opt.value === "system";
        const Icon = opt.Icon;
        return (
          <label
            key={opt.value}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors"
            style={{
              borderColor: selected ? "var(--brand)" : "var(--border)",
              backgroundColor: selected ? "var(--brand-tint)" : "var(--bg)",
            }}
          >
            <input
              type="radio"
              name="theme-preference"
              value={opt.value}
              checked={selected}
              onChange={() => setPreference(opt.value)}
              className="mt-1 h-4 w-4"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{opt.label}</span>
              </div>
              <p
                className="mt-0.5 text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {opt.description}
              </p>
            </div>
          </label>
        );
      })}
    </fieldset>
  );
}
