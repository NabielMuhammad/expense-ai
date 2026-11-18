import {
  handleDeleteTransactionRequest,
  handleUpdateTransactionRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ transactionId: string }> },
): Promise<Response> {
  const { transactionId } = await context.params;
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleUpdateTransactionRequest(prisma, user, transactionId, rawBody);
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ transactionId: string }> },
): Promise<Response> {
  const { transactionId } = await context.params;
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleDeleteTransactionRequest(prisma, user, transactionId);
  });
}
