"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

interface ModalDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly mobileSheet?: boolean;
  readonly preventBackdropClose?: boolean;
  readonly maxWidthClass?: string;
  readonly children: React.ReactNode;
}

/**
 * Native accessible <dialog> using showModal(), top-layer rendering, closedby="any"
 * with pointer-geometry light-dismiss fallback, and clean close returnValue reset.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  mobileSheet = true,
  preventBackdropClose = false,
  maxWidthClass,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("close", handleClose);
    };
  }, [onClose]);

  // Fallback light-dismiss when HTMLDialogElement.prototype.closedBy is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || preventBackdropClose) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      pressedOutsideRef.current = isOutside(e);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutsideRef.current && isOutside(e)) {
        dialog.close();
      }
      pressedOutsideRef.current = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);

    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [preventBackdropClose]);

  const dialogProps = {
    closedby: preventBackdropClose ? "closerequest" : "any",
  } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...dialogProps}
      className={`ea-dialog ${maxWidthClass ?? ""}`}
      data-sheet={mobileSheet ? "mobile" : undefined}
      aria-labelledby={titleId}
    >
      <div
        className="flex items-start justify-between gap-4 border-b px-5 py-4"
        style={{ borderColor: "var(--border)" }}
      >
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-bold tracking-tight">
            {title}
          </h2>
          {subtitle && (
            <p
              className="mt-0.5 text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              {subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Tutup dialog"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border transition-colors hover:opacity-80"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg)",
            color: "var(--text)",
          }}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="max-h-[calc(90dvh-5.5rem)] overflow-y-auto px-5 py-4">
        {children}
      </div>
    </dialog>
  );
}
