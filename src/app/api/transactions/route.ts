import {
  handleCreateTransactionRequest,
  handleListTransactionsRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleListTransactionsRequest(prisma, user, new URL(request.url));
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleCreateTransactionRequest(prisma, user, rawBody);
  });
}
