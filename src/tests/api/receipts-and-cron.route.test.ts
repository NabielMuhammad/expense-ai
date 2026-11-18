import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { handleExpirePendingCron } from "@/application/receipts/expire-pending";
import { servePrivateReceipt } from "@/application/receipts/receipt-access";
import { POST as cronExpireRoutePost } from "@/app/api/cron/expire-pending/route";
import { GET as receiptRouteGet } from "@/app/api/receipts/[transactionId]/route";
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/infrastructure/auth/jwt-session";
import { LocalReceiptStorage } from "@/infrastructure/storage/local-receipt-storage";
import { createInMemoryPrismaHarness } from "@/tests/helpers/in-memory-prisma";

describe("Phase 3 Protected Receipt & Cron API Handlers", () => {
  const AUTH_SECRET = "test-auth-session-secret-12345";
  const CRON_SECRET = "test-cron-secret-12345";
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it("GET /api/receipts/[transactionId]: enforces JWT auth, UUID validation, and strict user ownership", async () => {
    const storageDir = await mkdtemp(
      path.join(os.tmpdir(), "expense-ai-receipt-api-"),
    );
    tempDirs.push(storageDir);
    const storage = new LocalReceiptStorage(storageDir);
    const db = createInMemoryPrismaHarness();

    const owner = await db.prisma.user.create({
      data: { telegramUserId: 1001n, name: "Owner" },
    });
    const stranger = await db.prisma.user.create({
      data: { telegramUserId: 1002n, name: "Stranger" },
    });
    const catId = db.state.categories[0]!.id;

    const txId = "33333333-3333-4333-8333-333333333333";
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef,
    ]);
    const ref = await storage.savePrivateReceipt({
      userId: owner.id,
      transactionId: txId,
      buffer: pngBytes,
      mimeType: "image/png",
    });

    await db.prisma.transaction.create({
      data: {
        id: txId,
        userId: owner.id,
        categoryId: catId,
        amount: 25000n,
        description: "Struk Kopi",
        merchant: "Kopi Kenangan",
        transactionDate: new Date("2026-10-29T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "CONFIRMED",
        idempotencyKey: "tg:1:1:0",
        telegramChatId: 1n,
        telegramMessageId: 1n,
        receiptPath: ref.relativePath,
      },
    });

    const ownerJwt = signSessionToken({ userId: owner.id }, AUTH_SECRET);
    const strangerJwt = signSessionToken({ userId: stranger.id }, AUTH_SECRET);

    // 1. Missing session cookie -> 401
    const unauthRes = await servePrivateReceipt({
      requestHeaders: new Headers(),
      transactionId: txId,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      receiptStorage: storage,
    });
    expect(unauthRes.status).toBe(401);

    // 2. Malformed UUID -> 400
    const badIdRes = await servePrivateReceipt({
      requestHeaders: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${ownerJwt}` }),
      transactionId: "not-a-uuid",
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      receiptStorage: storage,
    });
    expect(badIdRes.status).toBe(400);

    // 3. Another user trying to access owner's receipt -> 404
    const forbiddenRes = await servePrivateReceipt({
      requestHeaders: new Headers({
        cookie: `${SESSION_COOKIE_NAME}=${strangerJwt}`,
      }),
      transactionId: txId,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      receiptStorage: storage,
    });
    expect(forbiddenRes.status).toBe(404);

    // 4. Valid owner -> 200 binary stream with hardened headers
    const okRes = await servePrivateReceipt({
      requestHeaders: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${ownerJwt}` }),
      transactionId: txId,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      receiptStorage: storage,
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("image/png");
    expect(okRes.headers.get("cache-control")).toBe("private, no-store");
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    const responseBytes = Buffer.from(await okRes.arrayBuffer());
    expect(responseBytes.equals(pngBytes)).toBe(true);

    // 5. Missing file on disk -> 404 cleanly
    await storage.deletePrivateReceipt(ref.relativePath);
    const missingFileRes = await servePrivateReceipt({
      requestHeaders: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${ownerJwt}` }),
      transactionId: txId,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      receiptStorage: storage,
    });
    expect(missingFileRes.status).toBe(404);
  });

  it("Next.js GET /api/receipts/[transactionId] route rejects unauthenticated calls cleanly", async () => {
    const req = new Request(
      "http://localhost:3000/api/receipts/33333333-3333-4333-8333-333333333333",
    );
    const res = await receiptRouteGet(req, {
      params: Promise.resolve({
        transactionId: "33333333-3333-4333-8333-333333333333",
      }),
    });
    expect(res.status).toBe(401);
  });

  it("POST /api/cron/expire-pending verifies CRON_SECRET and expires >24h PENDING receipts", async () => {
    let clock = new Date("2026-10-28T01:00:00.000Z");
    const db = createInMemoryPrismaHarness(() => clock);
    const user = await db.prisma.user.create({
      data: { telegramUserId: 2001n, name: "User" },
    });
    const catId = db.state.categories[0]!.id;

    // 25h old PENDING
    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: catId,
        amount: 30000n,
        description: "Stale Receipt",
        merchant: "Alfamart",
        transactionDate: new Date("2026-10-28T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "PENDING",
        idempotencyKey: "tg:2:1:0",
        telegramChatId: 2n,
        telegramMessageId: 1n,
      },
    });

    // 2h old PENDING
    clock = new Date("2026-10-29T00:00:00.000Z");
    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: catId,
        amount: 45000n,
        description: "Recent Receipt",
        merchant: "Indomaret",
        transactionDate: new Date("2026-10-29T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "PENDING",
        idempotencyKey: "tg:2:2:0",
        telegramChatId: 2n,
        telegramMessageId: 2n,
      },
    });

    const cronNow = new Date("2026-10-29T02:00:00.000Z");

    // Unauthorized request -> 401
    const unauthRes = await handleExpirePendingCron({
      requestHeaders: new Headers({ authorization: "Bearer wrong-secret" }),
      cronSecret: CRON_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      now: () => cronNow,
    });
    expect(unauthRes.status).toBe(401);

    // Authorized request -> 200 + expiredCount: 1
    const okRes = await handleExpirePendingCron({
      requestHeaders: new Headers({ authorization: `Bearer ${CRON_SECRET}` }),
      cronSecret: CRON_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      now: () => cronNow,
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { ok: boolean; expiredCount: number };
    expect(body.ok).toBe(true);
    expect(body.expiredCount).toBe(1);
    expect(db.state.transactions[0]!.status).toBe("EXPIRED");
    expect(db.state.transactions[1]!.status).toBe("PENDING");

    // Actual Next.js route rejects unauthenticated POST with 401
    const routeRes = await cronExpireRoutePost(
      new Request("http://localhost:3000/api/cron/expire-pending", {
        method: "POST",
      }),
    );
    expect(routeRes.status).toBe(401);
  });
});
