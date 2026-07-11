import { handleUserAccountLifecycleRequest } from "../account-lifecycle-route";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleUserAccountLifecycleRequest(
    request,
    "reactivate_organization_user",
  );
}
