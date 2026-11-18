import type { TelegramMessage, TelegramPhotoSize } from "@/infrastructure/telegram/telegram-schemas";

export const MAX_TEXT_LENGTH = 500;
export const MAX_RECEIPT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_PREFERRED_PHOTO_DIMENSION = 1280;

export type PayloadValidationResult =
  | { readonly ok: true; readonly kind: "TEXT"; readonly text: string }
  | {
      readonly ok: true;
      readonly kind: "PHOTO";
      readonly photo: TelegramPhotoSize;
      readonly caption: string | null;
    }
  | {
      readonly ok: false;
      readonly reason:
        | "DOCUMENT_REJECTED"
        | "TEXT_TOO_LONG"
        | "PHOTO_TOO_LARGE"
        | "UNSUPPORTED_MESSAGE";
      readonly replyHtml: string;
    };

/**
 * Selects the highest-resolution compressed photo variant up to ~1280px
 * and under the 2MB cap, falling back to the smallest variant if needed.
 */
export function selectOptimalTelegramPhoto(
  photos: readonly TelegramPhotoSize[],
): TelegramPhotoSize | null {
  if (photos.length === 0) {
    return null;
  }

  const withinDimensionsAndSize = photos.filter((photo) => {
    const maxDim = Math.max(photo.width, photo.height);
    const withinDim = maxDim <= MAX_PREFERRED_PHOTO_DIMENSION;
    const withinSize =
      photo.file_size === undefined || photo.file_size <= MAX_RECEIPT_FILE_BYTES;
    return withinDim && withinSize;
  });

  if (withinDimensionsAndSize.length > 0) {
    return withinDimensionsAndSize.reduce((best, current) =>
      current.width * current.height > best.width * best.height ? current : best,
    );
  }

  const withinSizeOnly = photos.filter(
    (photo) =>
      photo.file_size === undefined || photo.file_size <= MAX_RECEIPT_FILE_BYTES,
  );

  if (withinSizeOnly.length > 0) {
    return withinSizeOnly.reduce((best, current) =>
      current.width * current.height > best.width * best.height ? current : best,
    );
  }

  return null;
}

/**
 * Layer 5 — Payload & Token Exhaustion Guardrails
 */
export function validateTelegramMessagePayload(
  message: TelegramMessage,
): PayloadValidationResult {
  // Reject raw document files (PRD Section 11, Layer 5)
  if (message.document) {
    return {
      ok: false,
      reason: "DOCUMENT_REJECTED",
      replyHtml:
        "❌ <b>Format file tidak didukung</b>\nKirim struk sebagai <b>foto langsung</b> (bukan sebagai File/Dokumen) agar bisa terbaca ya.",
    };
  }

  if (message.photo && message.photo.length > 0) {
    const caption = message.caption?.trim() ?? null;
    if (caption && caption.length > MAX_TEXT_LENGTH) {
      return {
        ok: false,
        reason: "TEXT_TOO_LONG",
        replyHtml: `⚠️ Keterangan foto terlalu panjang (maksimal ${MAX_TEXT_LENGTH} karakter). Ringkas catatanmu lalu kirim ulang ya.`,
      };
    }

    const selectedPhoto = selectOptimalTelegramPhoto(message.photo);
    if (!selectedPhoto) {
      return {
        ok: false,
        reason: "PHOTO_TOO_LARGE",
        replyHtml:
          "⚠️ Ukuran foto struk terlalu besar (maksimal 2 MB). Kirim foto yang lebih ringkas atau ketik manual seperti <code>Indomaret 48500</code>.",
      };
    }

    return {
      ok: true,
      kind: "PHOTO",
      photo: selectedPhoto,
      caption,
    };
  }

  if (typeof message.text === "string") {
    const trimmed = message.text.trim();
    if (trimmed.length > MAX_TEXT_LENGTH) {
      return {
        ok: false,
        reason: "TEXT_TOO_LONG",
        replyHtml: `⚠️ Pesan terlalu panjang (${trimmed.length}/${MAX_TEXT_LENGTH} karakter). Pisahkan atau ringkas catatanmu agar lebih cepat diproses.`,
      };
    }

    if (trimmed.length === 0) {
      return {
        ok: false,
        reason: "UNSUPPORTED_MESSAGE",
        replyHtml:
          "Kirim catatan pengeluaran seperti <code>ayam geprek 25rb</code> atau kirim foto struk ya.",
      };
    }

    return {
      ok: true,
      kind: "TEXT",
      text: trimmed,
    };
  }

  return {
    ok: false,
    reason: "UNSUPPORTED_MESSAGE",
    replyHtml:
      "Saat ini saya baru bisa membaca pesan teks atau foto struk belanja. Ketik /help untuk melihat contohnya.",
  };
}
