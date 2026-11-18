import {
  handleAnalyticsRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleAnalyticsRequest(prisma, user, new URL(request.url));
  });
}
