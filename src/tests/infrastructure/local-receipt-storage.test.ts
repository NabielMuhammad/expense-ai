import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LocalReceiptStorage } from "@/infrastructure/storage/local-receipt-storage";

describe("LocalReceiptStorage (Private Storage & Path Traversal Defense)", () => {
  const createdDirs: string[] = [];

  afterEach(async () => {
    for (const dir of createdDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    createdDirs.length = 0;
  });

  it("saves, reads, and deletes receipt files safely within private root", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "expense-ai-receipt-"));
    createdDirs.push(tempDir);

    const storage = new LocalReceiptStorage(tempDir);
    const payload = Buffer.from("fake-jpeg-bytes");

    const ref = await storage.savePrivateReceipt({
      userId: "user_123",
      transactionId: "tx_456",
      buffer: payload,
      mimeType: "image/jpeg",
    });

    expect(ref.relativePath).toBe("user_123/tx_456.jpg");
    const loaded = await storage.readPrivateReceipt(ref.relativePath);
    expect(loaded.equals(payload)).toBe(true);

    await storage.deletePrivateReceipt(ref.relativePath);
    await expect(storage.readPrivateReceipt(ref.relativePath)).rejects.toThrow();
  });

  it("blocks path traversal attempts", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "expense-ai-receipt-"));
    createdDirs.push(tempDir);

    const storage = new LocalReceiptStorage(tempDir);

    await expect(
      storage.savePrivateReceipt({
        userId: "../escape",
        transactionId: "tx1",
        buffer: Buffer.from("x"),
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow();

    await expect(
      storage.readPrivateReceipt("../../etc/passwd"),
    ).rejects.toThrow("Path traversal blocked");
  });
});
