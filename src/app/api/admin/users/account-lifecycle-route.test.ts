import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireOrganizationAdmin } from "@/lib/auth/organization-admin";
import { createClient } from "@/lib/supabase/server";

import { POST as disablePOST } from "./disable/route";
import { POST as reactivatePOST } from "./reactivate/route";

const adminState = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
  from: vi.fn(),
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
const organizationId = "22222222-2222-4222-8222-222222222222";
const targetUserId = "33333333-3333-4333-8333-333333333333";

type RouteCase = {
  label: string;
  path: string;
  post: (request: Request) => Promise<Response>;
  rpcName: "disable_organization_user" | "reactivate_organization_user";
  successRow: Record<string, unknown>;
  successResult: string;
};

const routeCases: RouteCase[] = [
  {
    label: "disable",
    path: "/api/admin/users/disable",
    post: disablePOST,
    rpcName: "disable_organization_user",
    successRow: {
      target_profile_id: targetUserId,
      profile_status: "disabled",
      outcome: "disabled",
    },
    successResult: "disabled",
  },
  {
    label: "reactivate",
    path: "/api/admin/users/reactivate",
    post: reactivatePOST,
    rpcName: "reactivate_organization_user",
    successRow: {
      target_profile_id: targetUserId,
      profile_status: "active",
      outcome: "reactivated",
    },
    successResult: "reactivated",
  },
];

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
    organizationId,
    role: "manager",
    teamId: null,
    isOrganizationAdmin: true,
  });
}

function mockAdminClient(row: Record<string, unknown>) {
  adminState.createSupabaseAdminClient.mockReturnValue({
    auth: {
      admin: {
        inviteUserByEmail: adminState.inviteUserByEmail,
      },
    },
    from: adminState.from,
    rpc: adminState.rpc,
  });
  adminState.rpc.mockResolvedValue({
    data: [row],
    error: null,
  });
}

function createJsonRequest(
  routeCase: RouteCase,
  body: unknown,
  init?: RequestInit,
) {
  const headers = new Headers(init?.headers);

  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }

  if (!headers.has("Origin")) {
    headers.set("Origin", "https://app.example");
  }

  return new Request(`https://app.example${routeCase.path}`, {
    method: "POST",
    ...init,
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    userId: targetUserId,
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

async function expectInvalidRequest(
  routeCase: RouteCase,
  request: Request,
  expectedStatus = 400,
) {
  const response = await routeCase.post(request);
  const body = await readResult(response);

  expect(response.status).toBe(expectedStatus);
  expect(body).toEqual({ result: "invalid_request" });
  expectNoStore(response);
  expect(createClientMock).not.toHaveBeenCalled();
  expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
  expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  expect(adminState.rpc).not.toHaveBeenCalled();
}

describe.each(routeCases)(
  "POST $path Organization Admin user lifecycle route",
  (routeCase) => {
    beforeEach(() => {
      vi.clearAllMocks();
      mockAuthenticatedClaims();
      mockOrganizationAdmin();
      mockAdminClient(routeCase.successRow);
    });

    it("rejects invalid content type before auth or Admin work", async () => {
      await expectInvalidRequest(
        routeCase,
        createJsonRequest(routeCase, createBody(), {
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
      ["non-object payload", 42],
      ["array payload", []],
      ["missing user ID", {}],
      ["unknown key", createBody({ role: "manager" })],
      ["blank user ID", { userId: "   " }],
      ["invalid UUID", { userId: "not-a-uuid" }],
    ])("rejects %s before auth or Admin work", async (_caseName, body) => {
      await expectInvalidRequest(routeCase, createJsonRequest(routeCase, body));
    });

    it("rejects a literal missing request body before auth or Admin work", async () => {
      await expectInvalidRequest(
        routeCase,
        new Request(`https://app.example${routeCase.path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://app.example",
          },
        }),
      );
    });

    it("rejects oversized requests before auth or Admin work", async () => {
      await expectInvalidRequest(
        routeCase,
        createJsonRequest(routeCase, createBody(), {
          headers: {
            "Content-Type": "application/json",
            "Content-Length": "5000",
            Origin: "https://app.example",
          },
        }),
      );
    });

    it("rejects missing Origin and cross-origin requests as invalid requests", async () => {
      const missingOriginResponse = await routeCase.post(
        new Request(`https://app.example${routeCase.path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(createBody()),
        }),
      );

      expect(missingOriginResponse.status).toBe(403);
      await expect(readResult(missingOriginResponse)).resolves.toEqual({
        result: "invalid_request",
      });
      expectNoStore(missingOriginResponse);

      const crossOriginResponse = await routeCase.post(
        createJsonRequest(routeCase, createBody(), {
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

      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );

      expect(response.status).toBe(401);
      await expect(readResult(response)).resolves.toEqual({
        result: "unauthenticated",
      });
      expectNoStore(response);
      expect(requireOrganizationAdminMock).not.toHaveBeenCalled();
      expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
      expect(adminState.rpc).not.toHaveBeenCalled();
    });

    it("returns forbidden for a non-Organization-Admin without importing Admin client", async () => {
      requireOrganizationAdminMock.mockRejectedValue(new Error("NEXT_REDIRECT"));

      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );

      expect(response.status).toBe(403);
      await expect(readResult(response)).resolves.toEqual({
        result: "forbidden",
      });
      expectNoStore(response);
      expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
      expect(adminState.rpc).not.toHaveBeenCalled();
    });

    it("loads Admin client only after valid input and verified Organization Admin access", async () => {
      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );

      expect(response.status).toBe(200);
      expect(createClientMock).toHaveBeenCalledTimes(1);
      expect(requireOrganizationAdminMock).toHaveBeenCalledTimes(1);
      expect(adminState.createSupabaseAdminClient).toHaveBeenCalledTimes(1);
    });

    it("calls only the expected account lifecycle RPC with trusted actor ID and browser target ID", async () => {
      const response = await routeCase.post(
        createJsonRequest(routeCase, { userId: ` ${targetUserId} ` }),
      );

      expect(response.status).toBe(200);
      await expect(readResult(response)).resolves.toEqual({
        result: routeCase.successResult,
      });
      expect(adminState.rpc).toHaveBeenCalledTimes(1);
      expect(adminState.rpc).toHaveBeenCalledWith(routeCase.rpcName, {
        p_actor_profile_id: actorProfileId,
        p_target_profile_id: targetUserId,
      });
      expect(adminState.inviteUserByEmail).not.toHaveBeenCalled();
      expect(adminState.from).not.toHaveBeenCalled();
    });

    it("returns unavailable for target-unavailable RPC outcomes without leaking target details", async () => {
      adminState.rpc.mockResolvedValue({
        data: [
          {
            target_profile_id: null,
            profile_status: null,
            outcome: "target_unavailable",
          },
        ],
        error: null,
      });

      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );
      const body = await readResult(response);

      expect(response.status).toBe(503);
      expect(body).toEqual({ result: "unavailable" });
      expect(JSON.stringify(body)).not.toContain(targetUserId);
      expectNoStore(response);
    });

    it.each([
      ["null data", null],
      ["empty rows", []],
      ["multiple rows", [routeCase.successRow, routeCase.successRow]],
      ["missing outcome", [{ ...routeCase.successRow, outcome: undefined }]],
      ["unexpected outcome", [{ ...routeCase.successRow, outcome: "deleted" }]],
      ["mismatched status", [{ ...routeCase.successRow, profile_status: "invited" }]],
    ])(
      "returns unavailable for malformed RPC data: %s",
      async (_caseName, data) => {
        adminState.rpc.mockResolvedValue({
          data,
          error: null,
        });

        const response = await routeCase.post(
          createJsonRequest(routeCase, createBody()),
        );
        const body = await readResult(response);

        expect(response.status).toBe(503);
        expect(body).toEqual({ result: "unavailable" });
        expect(JSON.stringify(body)).not.toContain(JSON.stringify(data));
        expectNoStore(response);
      },
    );

    it("returns unavailable for RPC errors without leaking raw detail", async () => {
      adminState.rpc.mockResolvedValue({
        data: null,
        error: new Error("raw database account_lifecycle_unavailable"),
      });

      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );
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

      const configResponse = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );
      const configBody = await readResult(configResponse);

      expect(configResponse.status).toBe(503);
      expect(configBody).toEqual({ result: "unavailable" });
      expect(JSON.stringify(configBody)).not.toContain("raw secret");
      expectNoStore(configResponse);

      mockAdminClient(routeCase.successRow);
      adminState.rpc.mockRejectedValue(new Error("raw rpc thrown failure"));

      const rpcResponse = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );
      const rpcBody = await readResult(rpcResponse);

      expect(rpcResponse.status).toBe(503);
      expect(rpcBody).toEqual({ result: "unavailable" });
      expect(JSON.stringify(rpcBody)).not.toContain("raw rpc");
      expectNoStore(rpcResponse);
    });

    it("never calls Auth Admin, invitation RPCs, direct table helpers, or unrelated RPCs", async () => {
      const response = await routeCase.post(
        createJsonRequest(routeCase, createBody()),
      );

      expect(response.status).toBe(200);
      expect(adminState.inviteUserByEmail).not.toHaveBeenCalled();
      expect(adminState.from).not.toHaveBeenCalled();
      expect(adminState.rpc).not.toHaveBeenCalledWith(
        "reserve_organization_invitation",
        expect.anything(),
      );
      expect(adminState.rpc).not.toHaveBeenCalledWith(
        "revoke_organization_invitation",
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
  },
);

describe("POST /api/admin/users/disable outcome mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedClaims();
    mockOrganizationAdmin();
    mockAdminClient(routeCases[0].successRow);
  });

  it.each([
    ["disabled", "disabled", "disabled"],
    ["already_disabled", "disabled", "already_disabled"],
    ["not_allowed", null, "not_allowed"],
  ] as const)(
    "maps safe RPC outcome %s to browser result %s",
    async (outcome, profileStatus, expectedResult) => {
      adminState.rpc.mockResolvedValue({
        data: [
          {
            target_profile_id: profileStatus ? targetUserId : null,
            profile_status: profileStatus,
            outcome,
          },
        ],
        error: null,
      });

      const response = await disablePOST(
        createJsonRequest(routeCases[0], createBody()),
      );

      expect(response.status).toBe(200);
      await expect(readResult(response)).resolves.toEqual({
        result: expectedResult,
      });
      expectNoStore(response);
    },
  );
});

describe("POST /api/admin/users/reactivate outcome mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedClaims();
    mockOrganizationAdmin();
    mockAdminClient(routeCases[1].successRow);
  });

  it.each([
    ["reactivated", "active", "reactivated"],
    ["already_active", "active", "already_active"],
    ["manager_unavailable", "disabled", "manager_unavailable"],
    ["not_allowed", null, "not_allowed"],
  ] as const)(
    "maps safe RPC outcome %s to browser result %s",
    async (outcome, profileStatus, expectedResult) => {
      adminState.rpc.mockResolvedValue({
        data: [
          {
            target_profile_id: profileStatus ? targetUserId : null,
            profile_status: profileStatus,
            outcome,
          },
        ],
        error: null,
      });

      const response = await reactivatePOST(
        createJsonRequest(routeCases[1], createBody()),
      );

      expect(response.status).toBe(200);
      await expect(readResult(response)).resolves.toEqual({
        result: expectedResult,
      });
      expectNoStore(response);
    },
  );
});
