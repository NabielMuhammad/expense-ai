import {
  handleGetSettingsRequest,
  handleUpdateSettingsRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleGetSettingsRequest(prisma, user);
  });
}

export async function PATCH(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleUpdateSettingsRequest(prisma, user, rawBody);
  });
}
