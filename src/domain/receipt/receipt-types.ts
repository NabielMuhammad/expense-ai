import { z } from "zod";
import { ReceiptLineItemSchema } from "@/domain/ports/ai-finance-service";

export const ALLOWED_RECEIPT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedReceiptMimeType = (typeof ALLOWED_RECEIPT_MIME_TYPES)[number];

export const ReceiptRawItemsPayloadSchema = z.object({
  tax_amount: z.number().int().nonnegative().nullable().default(null),
  discount_amount: z.number().int().nonnegative().nullable().default(null),
  date_inferred: z.boolean().default(false),
  telegram_preview_message_id: z.number().int().positive().nullable().default(null),
  items: z.array(ReceiptLineItemSchema).max(100).default([]),
});

export type ReceiptRawItemsPayload = z.infer<typeof ReceiptRawItemsPayloadSchema>;

export function parseReceiptRawItemsPayload(
  raw: unknown,
): ReceiptRawItemsPayload | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const parsed = ReceiptRawItemsPayloadSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Infers a Gemini-compatible image MIME type using binary magic bytes first,
 * then normalized HTTP header, and finally file extension.
 * Prevents "application/octet-stream" errors from Telegram file CDN.
 */
export function inferImageMimeType(params: {
  readonly headerContentType?: string | null;
  readonly filePath?: string | null;
  readonly buffer?: Buffer | null;
}): AllowedReceiptMimeType | null {
  const buf = params.buffer;
  if (buf && buf.byteLength >= 12) {
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return "image/jpeg";
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return "image/png";
    }
    // WEBP: RIFF....WEBP
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return "image/webp";
    }
  }

  const normalizedHeader = params.headerContentType
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  if (normalizedHeader === "image/jpg" || normalizedHeader === "image/jpeg") {
    return "image/jpeg";
  }
  if (normalizedHeader === "image/png") {
    return "image/png";
  }
  if (normalizedHeader === "image/webp") {
    return "image/webp";
  }

  const ext = params.filePath?.split(".").pop()?.trim().toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";

  return null;
}

export function mimeTypeFromStoragePath(relativePath: string): string {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}
