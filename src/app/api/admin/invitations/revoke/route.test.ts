import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireOrganizationAdmin } from "@/lib/auth/organization-admin";
import { createClient } from "@/lib/supabase/server";

import { POST } from "./route";

const adminState = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
  inviteUserByEmail: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/organization-admin", () => ({
  requireOrganizationAdmin: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: adminState.createSupabaseAdminClient,
}));

const requireOrganizationAdminMock = vi.mocked(requireOrganizationAdmin);
const createClientMock = vi.mocked(createClient);

const actorProfileId = "11111111-1111-4111-8111-111111111111";
const invitationId = "33333333-3333-4333-8333-333333333333";

function mockAuthenticatedClaims() {
  createClientMock.mockResolvedValue({
    auth: {
      getClaims: vi.fn().mockResolvedValue({
        data: { claims: { sub: actorProfileId } },
        error: null,
      }),
    },
  } as Awaited<ReturnType<typeof createClient>>);
}

function mockOrganizationAdmin() {
  requireOrganizationAdminMock.mockResolvedValue({
    id: actorProfileId,
    displayName: "Nishan Poojary",
    jobTitle: "Operations Lead",
    organizationId: "22222222-2222-4222-8222-222222222222",
    role: "manager",
    teamId: null,
    isOrganizationAdmin: true,
  });
}

function revokeRow(overrides: Record<string, unknown> = {}) {
  return {
    invitation_id: invitationId,
    invitation_status: "revoked",
    outcome: "revoked",
    newly_created: false,
    resend_count: 0,
    last_sent_at: null,
    expires_at: "2026-07-04T00:00:00.000Z",
    ...overrides,
  };
}

function mockAdminClient() {
  adminState.createSupabaseAdminClient.mockReturnValue({
    auth: {
      admin: {
        inviteUserByEmail: adminState.inviteUserByEmail,
      },
    },
    from: vi.fn(),
    rpc: adminState.rpc,
  });
  adminState.rpc.mockResolvedValue({
    data: [revokeRow()],
    error: null,
  });
}

function createJsonRequest(body: unknown, init?: RequestInit) {
  const headers = new Headers(init?.headers);

  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }

  if (!headers.has("Origin")) {
    headers.set("Origin", "https://app.example");
  }

  return new Request("https://app.example/api/admin/invitations/revoke", {
    method: "POST",
    ...init,
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function createValidBody(overrides: Record<string, unknown> = {}) {
  return {
    invitationId,
    ...overrides,
  };
}

async function readResult(response: Response) {
  return (await response.json()) as { result?: string };
}

function expectNoStore(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe(
    "private, no-store, max-age=0, must-revalidate",
  );
}

async function expectInvalidRequest(request: Request, expectedStatus = 400) {
  const response = await POST(request);
  const body = await readResult(response);

  expect(response.status).toBe(expectedStatus);
  expect(body).toEqual({ result: "invalid_request" });
  expectNoStore(response);
  expect(createClientMock).not.toHaveBeenCalled();
  expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
  expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  expect(adminState.rpc).not.toHaveBeenCalled();
}

describe("POST /api/admin/invitations/revoke", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedClaims();
    mockOrganizationAdmin();
    mockAdminClient();
  });

  it("rejects invalid content type before auth or Admin work", async () => {
    await expectInvalidRequest(
      createJsonRequest(createValidBody(), {
        headers: {
          "Content-Type": "text/plain",
          Origin: "https://app.example",
        },
      }),
      415,
    );
  });

  it.each([
    ["invalid JSON", "{"],
    ["non-object payload", "text"],
    ["array payload", []],
    ["missing invitation ID", {}],
    ["unknown key", createValidBody({ email: "maya@example.com" })],
    ["blank invitation ID", { invitationId: "   " }],
    ["invalid UUID", { invitationId: "not-a-uuid" }],
  ])("rejects %s before auth or Admin work", async (_caseName, body) => {
    await expectInvalidRequest(createJsonRequest(body));
  });

  it("rejects a literal missing request body before auth or Admin work", async () => {
    const response = await POST(
      new Request("https://app.example/api/admin/invitations/revoke", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.example",
        },
      }),
    );
    const body = await readResult(response);

    expect(response.status).toBe(400);
    expect(body).toEqual({ result: "invalid_request" });
    expect(JSON.stringify(body)).not.toContain("Unexpected end");
    expectNoStore(response);
    expect(createClientMock).not.toHaveBeenCalled();
    expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(adminState.rpc).not.toHaveBeenCalled();
  });

  it("rejects oversized requests before auth or Admin work", async () => {
    await expectInvalidRequest(
      createJsonRequest(createValidBody(), {
        headers: {
          "Content-Type": "application/json",
          "Content-Length": "5000",
          Origin: "https://app.example",
        },
      }),
    );
  });

  it("rejects missing Origin and cross-origin requests as invalid requests", async () => {
    const missingOriginResponse = await POST(
      new Request("https://app.example/api/admin/invitations/revoke", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(createValidBody()),
      }),
    );

    expect(missingOriginResponse.status).toBe(403);
    await expect(readResult(missingOriginResponse)).resolves.toEqual({
      result: "invalid_request",
    });
    expectNoStore(missingOriginResponse);

    const crossOriginResponse = await POST(
      createJsonRequest(createValidBody(), {
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
      }),
    );

    expect(crossOriginResponse.status).toBe(403);
    await expect(readResult(crossOriginResponse)).resolves.toEqual({
      result: "invalid_request",
    });
    expectNoStore(crossOriginResponse);
    expect(createClientMock).not.toHaveBeenCalled();
    expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it("returns unauthenticated without importing Admin client when claims are missing", async () => {
    createClientMock.mockResolvedValue({
      auth: {
        getClaims: vi.fn().mockResolvedValue({
          data: { claims: {} },
          error: null,
        }),
      },
    } as Awaited<ReturnType<typeof createClient>>);

    const response = await POST(createJsonRequest(createValidBody()));

    expect(response.status).toBe(401);
    await expect(readResult(response)).resolves.toEqual({
      result: "unauthenticated",
    });
    expectNoStore(response);
    expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it("returns forbidden for a non-Organization-Admin without importing Admin client", async () => {
    requireOrganizationAdminMock.mockRejectedValue(new Error("NEXT_REDIRECT"));

    const response = await POST(createJsonRequest(createValidBody()));

    expect(response.status).toBe(403);
    await expect(readResult(response)).resolves.toEqual({
      result: "forbidden",
    });
    expectNoStore(response);
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it("loads Admin client only after valid input and verified Organization Admin access", async () => {
    const response = await POST(createJsonRequest(createValidBody()));

    expect(response.status).toBe(200);
    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(requireOrganizationAdminMock).toHaveBeenCalledTimes(1);
    expect(adminState.createSupabaseAdminClient).toHaveBeenCalledTimes(1);
  });

  it("calls only the revoke RPC with trusted actor ID and browser invitation ID", async () => {
    const response = await POST(
      createJsonRequest({ invitationId: ` ${invitationId} ` }),
    );

    expect(response.status).toBe(200);
    await expect(readResult(response)).resolves.toEqual({ result: "revoked" });
    expect(adminState.rpc).toHaveBeenCalledTimes(1);
    expect(adminState.rpc).toHaveBeenCalledWith(
      "revoke_organization_invitation",
      {
        p_actor_profile_id: actorProfileId,
        p_invitation_id: invitationId,
      },
    );
    expect(adminState.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked", "revoked", "revoked"],
    ["already_revoked", "revoked", "already_revoked"],
    ["already_expired", "expired", "already_expired"],
  ] as const)(
    "maps safe RPC outcome %s to browser result %s",
    async (outcome, invitationStatus, expectedResult) => {
      adminState.rpc.mockResolvedValue({
        data: [
          revokeRow({
            invitation_status: invitationStatus,
            outcome,
          }),
        ],
        error: null,
      });

      const response = await POST(createJsonRequest(createValidBody()));

      expect(response.status).toBe(200);
      await expect(readResult(response)).resolves.toEqual({
        result: expectedResult,
      });
      expectNoStore(response);
    },
  );

  it.each([
    ["null data", null],
    ["empty rows", []],
    ["multiple rows", [revokeRow(), revokeRow()]],
    ["missing outcome", [revokeRow({ outcome: undefined })]],
    ["unexpected outcome", [revokeRow({ outcome: "accepted" })]],
    ["unexpected accepted state", [revokeRow({ invitation_status: "accepted", outcome: "not_revocable" })]],
    ["mismatched revoked status", [revokeRow({ invitation_status: "sent", outcome: "revoked" })]],
    ["mismatched expired status", [revokeRow({ invitation_status: "revoked", outcome: "already_expired" })]],
  ])("returns unavailable for malformed RPC data: %s", async (_caseName, data) => {
    adminState.rpc.mockResolvedValue({
      data,
      error: null,
    });

    const response = await POST(createJsonRequest(createValidBody()));
    const body = await readResult(response);

    expect(response.status).toBe(503);
    expect(body).toEqual({ result: "unavailable" });
    expect(JSON.stringify(body)).not.toContain(JSON.stringify(data));
    expectNoStore(response);
  });

  it("returns unavailable for RPC errors without leaking raw detail", async () => {
    adminState.rpc.mockResolvedValue({
      data: null,
      error: new Error("raw database invitation_unavailable"),
    });

    const response = await POST(createJsonRequest(createValidBody()));
    const body = await readResult(response);

    expect(response.status).toBe(503);
    expect(body).toEqual({ result: "unavailable" });
    expect(JSON.stringify(body)).not.toContain("raw database");
    expectNoStore(response);
  });

  it("returns unavailable for Admin configuration or RPC throws", async () => {
    adminState.createSupabaseAdminClient.mockImplementation(() => {
      throw new Error("raw secret configuration failure");
    });

    const configResponse = await POST(createJsonRequest(createValidBody()));
    const configBody = await readResult(configResponse);

    expect(configResponse.status).toBe(503);
    expect(configBody).toEqual({ result: "unavailable" });
    expect(JSON.stringify(configBody)).not.toContain("raw secret");
    expectNoStore(configResponse);

    mockAdminClient();
    adminState.rpc.mockRejectedValue(new Error("raw rpc thrown failure"));

    const rpcResponse = await POST(createJsonRequest(createValidBody()));
    const rpcBody = await readResult(rpcResponse);

    expect(rpcResponse.status).toBe(503);
    expect(rpcBody).toEqual({ result: "unavailable" });
    expect(JSON.stringify(rpcBody)).not.toContain("raw rpc");
    expectNoStore(rpcResponse);
  });

  it("never calls Auth Admin, resend, direct table helpers, or unrelated RPCs", async () => {
    const response = await POST(createJsonRequest(createValidBody()));

    expect(response.status).toBe(200);
    expect(adminState.inviteUserByEmail).not.toHaveBeenCalled();
    expect(adminState.rpc).not.toHaveBeenCalledWith(
      "reserve_organization_invitation",
      expect.anything(),
    );
    expect(adminState.rpc).not.toHaveBeenCalledWith(
      "record_organization_invitation_resend_success",
      expect.anything(),
    );
    expect(adminState.rpc).not.toHaveBeenCalledWith(
      "record_organization_invitation_resend_failure",
      expect.anything(),
    );
    expect(adminState.rpc).not.toHaveBeenCalledWith(
      "mark_organization_invitation_sent",
      expect.anything(),
    );
    expect(adminState.rpc).not.toHaveBeenCalledWith(
      "mark_organization_invitation_send_failed",
      expect.anything(),
    );
  });
});
