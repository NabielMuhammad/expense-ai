import { servePrivateReceipt } from "@/application/receipts/receipt-access";
import { loadServerConfig } from "@/infrastructure/config/env";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import { LocalReceiptStorage } from "@/infrastructure/storage/local-receipt-storage";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ transactionId: string }> },
): Promise<Response> {
  const { transactionId } = await context.params;
  const config = loadServerConfig();

  return servePrivateReceipt({
    requestHeaders: request.headers,
    transactionId,
    authSessionSecret: config.authSessionSecret,
    databaseConfigured: Boolean(config.databaseUrl),
    getPrisma: getPrismaClient,
    receiptStorage: new LocalReceiptStorage(config.receiptStorageDir),
  });
}
