import {
  handleDeleteBudgetRequest,
  handleGetBudgetsRequest,
  handleUpsertBudgetRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleGetBudgetsRequest(prisma, user, new URL(request.url));
  });
}

export async function PUT(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleUpsertBudgetRequest(prisma, user, rawBody);
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleDeleteBudgetRequest(prisma, user, new URL(request.url));
  });
}
