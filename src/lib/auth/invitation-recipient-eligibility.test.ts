import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@/lib/supabase/server";

import {
  getInvitationRecipientEligibility,
  resolveInvitationRecipientEligibility,
} from "./invitation-recipient-eligibility";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

const adminState = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: adminState.createSupabaseAdminClient,
}));

const createClientMock = vi.mocked(createClient);

function createRpcClient({
  data,
  error = null,
  throws = false,
}: {
  data?: unknown;
  error?: unknown;
  throws?: boolean;
}) {
  const rpc = throws
    ? vi.fn().mockRejectedValue(new Error("raw rpc failure"))
    : vi.fn().mockResolvedValue({ data, error });
  const client = {
    rpc,
  } as unknown as Awaited<ReturnType<typeof createClient>>;

  return { client, rpc };
}

describe("invitation recipient eligibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("treats exact boolean true as eligible", async () => {
    const { client, rpc } = createRpcClient({ data: true });

    await expect(resolveInvitationRecipientEligibility(client)).resolves.toEqual(
      { status: "eligible" },
    );

    expect(rpc).toHaveBeenCalledWith(
      "is_current_invitation_acceptance_eligible",
    );
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it.each([
    ["boolean false", false],
    ["null", null],
    ["object", { eligible: true }],
    ["string", "true"],
  ] as const)("treats malformed or unavailable %s as unavailable", async (
    _caseName,
    data,
  ) => {
    const { client } = createRpcClient({ data });

    await expect(resolveInvitationRecipientEligibility(client)).resolves.toEqual(
      { status: "unavailable" },
    );
  });

  it("treats RPC errors as unavailable without leaking details", async () => {
    const { client } = createRpcClient({
      data: true,
      error: new Error("raw eligibility failure"),
    });

    await expect(resolveInvitationRecipientEligibility(client)).resolves.toEqual(
      { status: "unavailable" },
    );
  });

  it("treats thrown RPC operations as unavailable", async () => {
    const { client } = createRpcClient({ throws: true });

    await expect(resolveInvitationRecipientEligibility(client)).resolves.toEqual(
      { status: "unavailable" },
    );
  });

  it("uses the cookie-aware server client in the top-level helper", async () => {
    const { client, rpc } = createRpcClient({ data: true });
    createClientMock.mockResolvedValue(client);

    await expect(getInvitationRecipientEligibility()).resolves.toEqual({
      status: "eligible",
    });

    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      "is_current_invitation_acceptance_eligible",
    );
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });
});

describe("is_current_invitation_acceptance_eligible migration contract", () => {
  const migrationSql = readFileSync(
    join(
      process.cwd(),
      "supabase/migrations/20260622240000_add_invitation_recipient_eligibility_rpc.sql",
    ),
    "utf8",
  );

  it("defines a no-argument boolean recipient-scoped RPC", () => {
    expect(migrationSql).toContain(
      "create function public.is_current_invitation_acceptance_eligible()",
    );
    expect(migrationSql).toContain("returns boolean");
    expect(migrationSql).toContain("security definer");
    expect(migrationSql).toContain("set search_path = ''");
    expect(migrationSql).toContain("profile.id = (select auth.uid())");
    expect(migrationSql).toContain("join auth.users as auth_user");
    expect(migrationSql).not.toContain("returns table");
    expect(migrationSql).not.toContain("p_invitation_id");
    expect(migrationSql).not.toContain("p_recipient_profile_id");
  });

  it("grants execution only to authenticated and returns no invitation metadata", () => {
    expect(migrationSql).toContain(
      "revoke all on function public.is_current_invitation_acceptance_eligible()",
    );
    expect(migrationSql).toContain(
      "from public, anon, authenticated, service_role",
    );
    expect(migrationSql).toContain(
      "grant execute on function public.is_current_invitation_acceptance_eligible()",
    );
    expect(migrationSql).toContain("to authenticated");
    expect(migrationSql).not.toContain("invitation.id");
    expect(migrationSql).not.toContain("invitation.organization_id");
    expect(migrationSql).not.toContain("invitation.target_team_id");
    expect(migrationSql).not.toContain("invitation.target_role");
  });
});
