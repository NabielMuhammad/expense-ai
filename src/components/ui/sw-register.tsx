"use client";

import { useEffect } from "react";

/**
 * Registers the PWA Service Worker and bridges CSS :user-invalid states with
 * aria-invalid (accessible-error-announcement + validate-input-after-interaction).
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      window.location.protocol !== "file:"
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Silent no-op when SW registration is unavailable
      });
    }

    const supportsUserInvalid =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("selector(:user-invalid)");

    const dirtyMap = new WeakMap<
      Element,
      { hasInteracted: boolean; hasBlurred: boolean }
    >();

    const syncAria = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select")) return;

      const el = target as
        | HTMLInputElement
        | HTMLTextAreaElement
        | HTMLSelectElement;

      if (supportsUserInvalid) {
        if (el.matches(":user-invalid")) {
          el.setAttribute("aria-invalid", "true");
        } else {
          el.removeAttribute("aria-invalid");
        }
        return;
      }

      const valid = el.checkValidity();
      el.classList.toggle("user-invalid-fallback", !valid);
      el.classList.toggle("user-valid-fallback", valid);
      if (!valid) {
        el.setAttribute("aria-invalid", "true");
      } else {
        el.removeAttribute("aria-invalid");
      }
    };

    const onBlur = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select")) return;

      if (!supportsUserInvalid) {
        const state = dirtyMap.get(target) ?? {
          hasInteracted: false,
          hasBlurred: false,
        };
        state.hasBlurred = true;
        dirtyMap.set(target, state);
        if (!state.hasInteracted) return;
      }
      syncAria(target);
    };

    const onInput = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select")) return;

      if (!supportsUserInvalid) {
        const state = dirtyMap.get(target) ?? {
          hasInteracted: false,
          hasBlurred: false,
        };
        state.hasInteracted = true;
        dirtyMap.set(target, state);
        if (state.hasBlurred) {
          syncAria(target);
        }
        return;
      }

      if (target.hasAttribute("aria-invalid")) {
        syncAria(target);
      }
    };

    document.addEventListener("blur", onBlur, true);
    document.addEventListener("input", onInput, true);

    return () => {
      document.removeEventListener("blur", onBlur, true);
      document.removeEventListener("input", onInput, true);
    };
  }, []);

  return null;
}
