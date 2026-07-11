import { handleUserAccountLifecycleRequest } from "../account-lifecycle-route";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleUserAccountLifecycleRequest(request, "disable_organization_user");
}
