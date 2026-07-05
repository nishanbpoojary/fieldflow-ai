import { NextResponse } from "next/server";

import { validateInvitationRevocationRequestBody } from "@/features/admin/invitations/data/invitation-request-validation";
import { requireOrganizationAdmin } from "@/lib/auth/organization-admin";
import type { Database } from "@/lib/supabase/database.types";
import type { createSupabaseAdminClient as createSupabaseAdminClientType } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const cacheControlHeader = "private, no-store, max-age=0, must-revalidate";
const maxRequestBodyLength = 4096;

type RevokeInvitationResult =
  | "revoked"
  | "already_revoked"
  | "already_expired"
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "unavailable";

type RevokeInvitationResponse = {
  result: RevokeInvitationResult;
};

type RevokeInvitationCommandRow =
  Database["public"]["Functions"]["revoke_organization_invitation"]["Returns"][number];

function jsonResponse(body: RevokeInvitationResponse, init: ResponseInit) {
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

function getCommandRow(data: unknown): RevokeInvitationCommandRow | null {
  if (!Array.isArray(data) || data.length !== 1) {
    return null;
  }

  const row = data[0];

  if (typeof row !== "object" || row === null || Array.isArray(row)) {
    return null;
  }

  const commandRow = row as Partial<RevokeInvitationCommandRow>;

  if (
    typeof commandRow.outcome !== "string" ||
    typeof commandRow.invitation_status !== "string"
  ) {
    return null;
  }

  return commandRow as RevokeInvitationCommandRow;
}

function mapRevokeOutcome(data: unknown): RevokeInvitationResult | null {
  const row = getCommandRow(data);

  if (!row) {
    return null;
  }

  if (row.outcome === "revoked" && row.invitation_status === "revoked") {
    return "revoked";
  }

  if (
    row.outcome === "already_revoked" &&
    row.invitation_status === "revoked"
  ) {
    return "already_revoked";
  }

  if (
    row.outcome === "already_expired" &&
    row.invitation_status === "expired"
  ) {
    return "already_expired";
  }

  return null;
}

export async function POST(request: Request) {
  const requestUrl = new URL(request.url);

  if (!isJsonContentType(request.headers.get("Content-Type"))) {
    return invalidRequestResponse(415);
  }

  if (!isSameOriginRequest(request, requestUrl)) {
    return invalidRequestResponse(403);
  }

  const body = await parseRequestBody(request);
  const validation = validateInvitationRevocationRequestBody(body);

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
    const { data, error } = await admin.rpc("revoke_organization_invitation", {
      p_actor_profile_id: organizationAdmin.id,
      p_invitation_id: validation.values.invitationId,
    });

    if (error) {
      return jsonResponse({ result: "unavailable" }, { status: 503 });
    }

    const mappedOutcome = mapRevokeOutcome(data);

    if (!mappedOutcome) {
      return jsonResponse({ result: "unavailable" }, { status: 503 });
    }

    return jsonResponse({ result: mappedOutcome }, { status: 200 });
  } catch {
    return jsonResponse({ result: "unavailable" }, { status: 503 });
  }
}
