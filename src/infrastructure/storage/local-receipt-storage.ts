import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  IReceiptStorage,
  StoredReceiptRef,
} from "@/domain/ports/receipt-storage";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;

export class LocalReceiptStorage implements IReceiptStorage {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  public async savePrivateReceipt(params: {
    readonly userId: string;
    readonly transactionId: string;
    readonly buffer: Buffer;
    readonly mimeType: string;
  }): Promise<StoredReceiptRef> {
    if (!SAFE_SEGMENT.test(params.userId) || !SAFE_SEGMENT.test(params.transactionId)) {
      throw new Error("Invalid identifier for receipt storage path");
    }

    const normalizedMime = params.mimeType.split(";")[0]?.trim().toLowerCase() ?? "image/jpeg";
    const ext = MIME_TO_EXT[normalizedMime] ?? ".jpg";
    const relativePath = path.posix.join(
      params.userId,
      `${params.transactionId}${ext}`,
    );
    const absoluteTarget = this.resolveSafePath(relativePath);

    await mkdir(path.dirname(absoluteTarget), { recursive: true });
    await writeFile(absoluteTarget, params.buffer);

    return {
      relativePath,
      sizeBytes: params.buffer.byteLength,
      mimeType: params.mimeType,
    };
  }

  public async readPrivateReceipt(relativePath: string): Promise<Buffer> {
    const absoluteTarget = this.resolveSafePath(relativePath);
    return readFile(absoluteTarget);
  }

  public async deletePrivateReceipt(relativePath: string): Promise<void> {
    const absoluteTarget = this.resolveSafePath(relativePath);
    await unlink(absoluteTarget).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") {
        throw error;
      }
    });
  }

  private resolveSafePath(relativePath: string): string {
    const resolved = path.resolve(this.baseDir, relativePath);
    const basePrefix = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : `${this.baseDir}${path.sep}`;

    if (!resolved.startsWith(basePrefix)) {
      throw new Error("Path traversal blocked in private receipt storage");
    }

    return resolved;
  }
}
