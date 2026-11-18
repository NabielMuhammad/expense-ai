import {
  handleCreateCategoryRequest,
  handleDeleteCategoryRequest,
  handleListCategoriesRequest,
  handleUpdateCategoryRequest,
  withAuthenticatedRouteUser,
} from "@/application/dashboard/mutations-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleListCategoriesRequest(prisma, user);
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleCreateCategoryRequest(prisma, user, rawBody);
  });
}

export async function PATCH(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    const rawBody = await request.json().catch(() => null);
    return handleUpdateCategoryRequest(prisma, user, rawBody);
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return withAuthenticatedRouteUser(request, async ({ prisma, user }) => {
    return handleDeleteCategoryRequest(prisma, user, new URL(request.url));
  });
}
