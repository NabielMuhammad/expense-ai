import { NextResponse } from "next/server";
import { toAuthUserProfile } from "@/application/auth/auth-service";
import {
  handleUpdateSettingsRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ user }) => {
    return NextResponse.json({ user: toAuthUserProfile(user) }, { status: 200 });
  });
}

export async function PATCH(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleUpdateSettingsRequest(prisma, user, rawBody);
  });
}
