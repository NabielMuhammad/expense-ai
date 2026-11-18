import { describe, expect, it } from "vitest";
import {
  inferImageMimeType,
  mimeTypeFromStoragePath,
  parseReceiptRawItemsPayload,
} from "@/domain/receipt/receipt-types";

describe("Receipt MIME Inference & RawItems Helpers", () => {
  it("detects JPEG, PNG, and WEBP via binary magic bytes even when header is application/octet-stream", () => {
    const jpegBuf = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const pngBuf = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const webpBuf = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(
      inferImageMimeType({
        headerContentType: "application/octet-stream",
        filePath: "photos/file_1",
        buffer: jpegBuf,
      }),
    ).toBe("image/jpeg");

    expect(
      inferImageMimeType({
        headerContentType: "application/octet-stream",
        filePath: "photos/file_2",
        buffer: pngBuf,
      }),
    ).toBe("image/png");

    expect(
      inferImageMimeType({
        headerContentType: "application/octet-stream",
        filePath: "photos/file_3",
        buffer: webpBuf,
      }),
    ).toBe("image/webp");
  });

  it("normalizes charset parameters on HTTP content-type headers and falls back to file extensions", () => {
    expect(
      inferImageMimeType({
        headerContentType: "image/png; charset=utf-8",
        filePath: null,
        buffer: Buffer.from("short"),
      }),
    ).toBe("image/png");

    expect(
      inferImageMimeType({
        headerContentType: "image/jpg",
        filePath: null,
        buffer: null,
      }),
    ).toBe("image/jpeg");

    expect(
      inferImageMimeType({
        headerContentType: "application/octet-stream",
        filePath: "receipts/struk.webp",
        buffer: Buffer.from("short"),
      }),
    ).toBe("image/webp");
  });

  it("returns null for corrupt or unsupported binary files", () => {
    const unknownBuf = Buffer.from("<html><body>not an image</body></html>");

    expect(
      inferImageMimeType({
        headerContentType: "application/octet-stream",
        filePath: "files/payload.bin",
        buffer: unknownBuf,
      }),
    ).toBeNull();
  });

  it("maps storage path extensions cleanly to MIME types", () => {
    expect(mimeTypeFromStoragePath("u1/tx1.png")).toBe("image/png");
    expect(mimeTypeFromStoragePath("u1/tx1.webp")).toBe("image/webp");
    expect(mimeTypeFromStoragePath("u1/tx1.jpg")).toBe("image/jpeg");
  });

  it("validates structured receipt raw_items payloads cleanly", () => {
    const parsed = parseReceiptRawItemsPayload({
      tax_amount: 4500,
      discount_amount: 1000,
      date_inferred: true,
      telegram_preview_message_id: 42,
      items: [
        { name: "Indomie Goreng", qty: 2, unit_price: 3500, subtotal: 7000 },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.tax_amount).toBe(4500);
    expect(parsed?.telegram_preview_message_id).toBe(42);
    expect(parsed?.items).toHaveLength(1);

    expect(parseReceiptRawItemsPayload(null)).toBeNull();
    expect(parseReceiptRawItemsPayload("bad")).toBeNull();
  });
});
