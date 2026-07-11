import { NextResponse } from "next/server";

import { validateUserAccountLifecycleRequestBody } from "@/features/admin/users/data/user-account-lifecycle-request-validation";
import { requireOrganizationAdmin } from "@/lib/auth/organization-admin";
import type { createSupabaseAdminClient as createSupabaseAdminClientType } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

const cacheControlHeader = "private, no-store, max-age=0, must-revalidate";
const maxRequestBodyLength = 4096;

type AccountLifecycleCommandName =
  | "disable_organization_user"
  | "reactivate_organization_user";

type DisableUserResult =
  | "disabled"
  | "already_disabled"
  | "not_allowed"
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "unavailable";

type ReactivateUserResult =
  | "reactivated"
  | "already_active"
  | "manager_unavailable"
  | "not_allowed"
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "unavailable";

type AccountLifecycleResult = DisableUserResult | ReactivateUserResult;

type AccountLifecycleResponse = {
  result: AccountLifecycleResult;
};

type DisableUserCommandRow =
  Database["public"]["Functions"]["disable_organization_user"]["Returns"][number];
type ReactivateUserCommandRow =
  Database["public"]["Functions"]["reactivate_organization_user"]["Returns"][number];

type AccountLifecycleCommandRow = Partial<
  DisableUserCommandRow | ReactivateUserCommandRow
>;

function jsonResponse(body: AccountLifecycleResponse, init: ResponseInit) {
  const response = NextResponse.json(body, init);

  response.headers.set("Cache-Control", cacheControlHeader);

  return response;
}

function invalidRequestResponse(status = 400) {
  return jsonResponse({ result: "invalid_request" }, { status });
}

function isJsonContentType(contentType: string | null) {
  return contentType?.toLowerCase().split(";")[0].trim() === "application/json";
}

function isSameOriginRequest(request: Request, requestUrl: URL) {
  const origin = request.headers.get("Origin");

  return origin !== null && origin === requestUrl.origin;
}

async function parseRequestBody(request: Request) {
  const contentLength = Number(request.headers.get("Content-Length") ?? 0);

  if (Number.isFinite(contentLength) && contentLength > maxRequestBodyLength) {
    return null;
  }

  const text = await request.text();

  if (text.length > maxRequestBodyLength) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function hasAuthenticatedClaims() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();

    return !error && typeof data?.claims.sub === "string";
  } catch {
    return false;
  }
}

function getCommandRow(data: unknown): AccountLifecycleCommandRow | null {
  if (!Array.isArray(data) || data.length !== 1) {
    return null;
  }

  const row = data[0];

  if (typeof row !== "object" || row === null || Array.isArray(row)) {
    return null;
  }

  const commandRow = row as AccountLifecycleCommandRow;

  if (typeof commandRow.outcome !== "string") {
    return null;
  }

  return commandRow;
}

function mapDisableOutcome(data: unknown): DisableUserResult | null {
  const row = getCommandRow(data);

  if (!row) {
    return null;
  }

  if (row.outcome === "disabled" && row.profile_status === "disabled") {
    return "disabled";
  }

  if (
    row.outcome === "already_disabled" &&
    row.profile_status === "disabled"
  ) {
    return "already_disabled";
  }

  if (row.outcome === "not_allowed") {
    return "not_allowed";
  }

  if (
    row.outcome === "target_unavailable" ||
    row.outcome === "unavailable"
  ) {
    return "unavailable";
  }

  return null;
}

function mapReactivateOutcome(data: unknown): ReactivateUserResult | null {
  const row = getCommandRow(data);

  if (!row) {
    return null;
  }

  if (row.outcome === "reactivated" && row.profile_status === "active") {
    return "reactivated";
  }

  if (row.outcome === "already_active" && row.profile_status === "active") {
    return "already_active";
  }

  if (
    row.outcome === "manager_unavailable" &&
    row.profile_status === "disabled"
  ) {
    return "manager_unavailable";
  }

  if (row.outcome === "not_allowed") {
    return "not_allowed";
  }

  if (
    row.outcome === "target_unavailable" ||
    row.outcome === "unavailable"
  ) {
    return "unavailable";
  }

  return null;
}

function mapAccountLifecycleOutcome(
  commandName: AccountLifecycleCommandName,
  data: unknown,
) {
  if (commandName === "disable_organization_user") {
    return mapDisableOutcome(data);
  }

  return mapReactivateOutcome(data);
}

export async function handleUserAccountLifecycleRequest(
  request: Request,
  commandName: AccountLifecycleCommandName,
) {
  const requestUrl = new URL(request.url);

  if (!isJsonContentType(request.headers.get("Content-Type"))) {
    return invalidRequestResponse(415);
  }

  if (!isSameOriginRequest(request, requestUrl)) {
    return invalidRequestResponse(403);
  }

  const body = await parseRequestBody(request);
  const validation = validateUserAccountLifecycleRequestBody(body);

  if (!validation.success) {
    return invalidRequestResponse();
  }

  if (!(await hasAuthenticatedClaims())) {
    return jsonResponse({ result: "unauthenticated" }, { status: 401 });
  }

  let organizationAdmin: Awaited<ReturnType<typeof requireOrganizationAdmin>>;

  try {
    organizationAdmin = await requireOrganizationAdmin();
  } catch {
    return jsonResponse({ result: "forbidden" }, { status: 403 });
  }

  let admin: ReturnType<typeof createSupabaseAdminClientType>;

  try {
    const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
    admin = createSupabaseAdminClient();
  } catch {
    return jsonResponse({ result: "unavailable" }, { status: 503 });
  }

  try {
    const { data, error } = await admin.rpc(commandName, {
      p_actor_profile_id: organizationAdmin.id,
      p_target_profile_id: validation.values.userId,
    });

    if (error) {
      return jsonResponse({ result: "unavailable" }, { status: 503 });
    }

    const mappedOutcome = mapAccountLifecycleOutcome(commandName, data);

    if (!mappedOutcome) {
      return jsonResponse({ result: "unavailable" }, { status: 503 });
    }

    return jsonResponse(
      { result: mappedOutcome },
      { status: mappedOutcome === "unavailable" ? 503 : 200 },
    );
  } catch {
    return jsonResponse({ result: "unavailable" }, { status: 503 });
  }
}
