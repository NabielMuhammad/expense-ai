import { NextResponse } from "next/server";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import type { IReceiptStorage } from "@/domain/ports/receipt-storage";
import { mimeTypeFromStoragePath } from "@/domain/receipt/receipt-types";
import { authenticateRequestFromHeaders } from "@/infrastructure/auth/jwt-session";
import { findTransactionForUser } from "@/infrastructure/db/transaction-repository";

const UuidSchema = z.string().uuid();

export interface ServePrivateReceiptParams {
  readonly requestHeaders: Headers;
  readonly transactionId: string;
  readonly authSessionSecret: string | null;
  readonly databaseConfigured: boolean;
  readonly getPrisma: () => PrismaClient;
  readonly receiptStorage: IReceiptStorage;
}

export async function servePrivateReceipt(
  params: ServePrivateReceiptParams,
): Promise<Response> {
  const claims = authenticateRequestFromHeaders(
    params.requestHeaders,
    params.authSessionSecret,
  );
  if (!claims) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedId = UuidSchema.safeParse(params.transactionId);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid transactionId parameter" },
      { status: 400 },
    );
  }

  if (!params.databaseConfigured) {
    return NextResponse.json(
      { error: "Database belum dikonfigurasi" },
      { status: 503 },
    );
  }

  const tx = await findTransactionForUser(
    params.getPrisma(),
    parsedId.data,
    claims.sub,
  );

  if (
    !tx ||
    !tx.receiptPath ||
    tx.status === "DELETED" ||
    tx.status === "CANCELLED"
  ) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  let fileBuffer: Buffer;
  try {
    fileBuffer = await params.receiptStorage.readPrivateReceipt(tx.receiptPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT") {
      return NextResponse.json({ error: "Receipt file not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to read receipt file" },
      { status: 500 },
    );
  }

  const contentType = mimeTypeFromStoragePath(tx.receiptPath);

  return new Response(new Uint8Array(fileBuffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(fileBuffer.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
