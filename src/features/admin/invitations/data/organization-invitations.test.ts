import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OrganizationAdminContext } from "@/lib/auth/organization-admin";
import { createClient } from "@/lib/supabase/server";

import {
  getOrganizationInvitations,
  mapOrganizationInvitations,
} from "./organization-invitations";

const adminState = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
}));

vi.mock("server-only", () => ({}), { virtual: true });

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: adminState.createSupabaseAdminClient,
}));

type QueryResult = {
  data: unknown;
  error: Error | null;
};

type QueryRecord = {
  table: string;
  selectedFields: string | null;
  filters: Array<{ column: string; value: string }>;
  orderedBy: string | null;
  ascending: boolean | null;
};

interface MockQuery {
  select: (fields: string) => MockQuery;
  eq: (column: string, value: string) => MockQuery;
  order: (column: string, options: { ascending: boolean }) => Promise<QueryResult>;
}

const organizationAdmin: OrganizationAdminContext = {
  id: "org-admin-id",
  displayName: "Admin User",
  jobTitle: "Operations Lead",
  organizationId: "trusted-organization-id",
  role: "manager",
  teamId: null,
  isOrganizationAdmin: true,
};

const createClientMock = vi.mocked(createClient);
const evaluationTime = new Date("2026-06-28T00:00:00.000Z");
const futureExpiry = "2026-07-04T10:00:00.000Z";
const pastExpiry = "2026-06-20T10:00:00.000Z";

function invitationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    normalized_invited_email: "maya@example.com",
    target_role: "sales_executive",
    target_team_id: "team-a",
    job_title: "Sales Executive",
    status: "sent",
    created_at: "2026-06-27T10:00:00.000Z",
    expires_at: futureExpiry,
    ...overrides,
  };
}

function createSupabaseMock(result: QueryResult) {
  const records: QueryRecord[] = [];

  const from = vi.fn((table: string) => {
    const record: QueryRecord = {
      table,
      selectedFields: null,
      filters: [],
      orderedBy: null,
      ascending: null,
    };
    records.push(record);

    const query: MockQuery = {
      select(fields) {
        record.selectedFields = fields;
        return query;
      },
      eq(column, value) {
        record.filters.push({ column, value });
        return query;
      },
      async order(column, options) {
        record.orderedBy = column;
        record.ascending = options.ascending;
        return result;
      },
    };

    return query;
  });

  createClientMock.mockResolvedValue({
    from,
  } as unknown as Awaited<ReturnType<typeof createClient>>);

  return { from, records };
}

describe("organization invitations data", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("queries only safe organization invitation fields scoped to the trusted organization", async () => {
    const { from, records } = createSupabaseMock({
      data: [invitationRow()],
      error: null,
    });

    const result = await getOrganizationInvitations(organizationAdmin, [
      { id: "team-a", name: "Metro North" },
    ]);

    expect(result).toMatchObject({ status: "ready" });
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("organization_invitations");
    expect(records).toEqual([
      {
        table: "organization_invitations",
        selectedFields:
          "id, normalized_invited_email, target_role, target_team_id, job_title, status, created_at, expires_at",
        filters: [
          {
            column: "organization_id",
            value: "trusted-organization-id",
          },
        ],
        orderedBy: "created_at",
        ascending: false,
      },
    ]);
    expect(adminState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it("maps rows through trusted team names without exposing raw team IDs", () => {
    const invitations = mapOrganizationInvitations({
      now: evaluationTime,
      teams: [{ id: "team-a", name: "Metro North" }],
      rows: [
        invitationRow({
          normalized_invited_email: "manager@example.com",
          target_role: "manager",
          target_team_id: "team-a",
          job_title: null,
          status: "pending",
        }),
        invitationRow({
          id: "44444444-4444-4444-8444-444444444444",
          normalized_invited_email: "unknown-team@example.com",
          target_team_id: "team-hidden-id",
          status: "send_failed",
        }),
      ],
    });

    expect(invitations).toEqual([
      expect.objectContaining({
        invitedEmail: "manager@example.com",
        invitationId: "33333333-3333-4333-8333-333333333333",
        roleLabel: "Manager",
        teamName: "Metro North",
        jobTitle: null,
        statusLabel: "Pending",
        statusVariant: "info",
        canRevoke: true,
      }),
      expect.objectContaining({
        invitationId: "44444444-4444-4444-8444-444444444444",
        invitedEmail: "unknown-team@example.com",
        roleLabel: "Sales Executive",
        teamName: "Unassigned team",
        statusLabel: "Send failed",
        statusVariant: "danger",
        canRevoke: true,
      }),
    ]);
    expect(invitations).toEqual([
      expect.not.objectContaining({ role: expect.anything() }),
      expect.not.objectContaining({ status: expect.anything() }),
    ]);
    const serializedInvitations = JSON.stringify(invitations);
    expect(serializedInvitations).not.toContain("team-hidden-id");
    expect(serializedInvitations).not.toContain("sales_executive");
    expect(serializedInvitations).not.toContain("send_failed");
  });

  it("exposes only invitation ID as an action identifier and computes revocability server-side", () => {
    const invitations = mapOrganizationInvitations({
      now: evaluationTime,
      teams: [{ id: "team-a", name: "Metro North" }],
      rows: [
        invitationRow({ status: "pending" }),
        invitationRow({
          id: "44444444-4444-4444-8444-444444444444",
          status: "sent",
        }),
        invitationRow({
          id: "55555555-5555-4555-8555-555555555555",
          status: "send_failed",
        }),
        invitationRow({
          id: "66666666-6666-4666-8666-666666666666",
          status: "accepted",
        }),
        invitationRow({
          id: "77777777-7777-4777-8777-777777777777",
          status: "expired",
        }),
        invitationRow({
          id: "88888888-8888-4888-8888-888888888888",
          status: "revoked",
        }),
      ],
    });

    expect(invitations.map((invitation) => invitation.canRevoke)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);

    for (const invitation of invitations) {
      expect(Object.keys(invitation).sort()).toEqual([
        "canRevoke",
        "createdAt",
        "expiresAt",
        "invitationId",
        "invitedEmail",
        "jobTitle",
        "roleLabel",
        "statusLabel",
        "statusVariant",
        "teamName",
      ]);
      expect(invitation).not.toHaveProperty("role");
      expect(invitation).not.toHaveProperty("status");
      expect(invitation).not.toHaveProperty("teamId");
      expect(invitation).not.toHaveProperty("organizationId");
      expect(invitation).not.toHaveProperty("actorProfileId");
      expect(invitation).not.toHaveProperty("acceptedProfileId");
      expect(invitation).not.toHaveProperty("revokedByProfileId");
    }
  });

  it("makes live-status invitations revocable only before expiry", () => {
    const invitations = mapOrganizationInvitations({
      now: evaluationTime,
      teams: [{ id: "team-a", name: "Metro North" }],
      rows: [
        invitationRow({
          id: "33333333-3333-4333-8333-333333333333",
          status: "sent",
          expires_at: futureExpiry,
        }),
        invitationRow({
          id: "44444444-4444-4444-8444-444444444444",
          status: "pending",
          expires_at: futureExpiry,
        }),
        invitationRow({
          id: "55555555-5555-4555-8555-555555555555",
          status: "send_failed",
          expires_at: futureExpiry,
        }),
        invitationRow({
          id: "66666666-6666-4666-8666-666666666666",
          status: "sent",
          expires_at: pastExpiry,
        }),
        invitationRow({
          id: "77777777-7777-4777-8777-777777777777",
          status: "pending",
          expires_at: pastExpiry,
        }),
        invitationRow({
          id: "88888888-8888-4888-8888-888888888888",
          status: "send_failed",
          expires_at: pastExpiry,
        }),
      ],
    });

    expect(
      invitations.map((invitation) => ({
        canRevoke: invitation.canRevoke,
        statusLabel: invitation.statusLabel,
        statusVariant: invitation.statusVariant,
      })),
    ).toEqual([
      { canRevoke: true, statusLabel: "Sent", statusVariant: "progress" },
      { canRevoke: true, statusLabel: "Pending", statusVariant: "info" },
      { canRevoke: true, statusLabel: "Send failed", statusVariant: "danger" },
      { canRevoke: false, statusLabel: "Expired", statusVariant: "warning" },
      { canRevoke: false, statusLabel: "Expired", statusVariant: "warning" },
      { canRevoke: false, statusLabel: "Expired", statusVariant: "warning" },
    ]);
    expect(JSON.stringify(invitations)).not.toContain("send_failed");
    expect(JSON.stringify(invitations)).not.toContain('"status"');
  });

  it.each([
    ["query error", { data: null, error: new Error("raw database error") }],
    ["non-array data", { data: { rows: [] }, error: null }],
    ["malformed row", { data: [invitationRow({ status: "unknown" })], error: null }],
  ])("returns unavailable for %s without raw details", async (_caseName, queryResult) => {
    createSupabaseMock(queryResult);

    const result = await getOrganizationInvitations(organizationAdmin, []);

    expect(result).toEqual({ status: "unavailable" });
    expect(JSON.stringify(result)).not.toContain("raw database error");
  });

  it("returns unavailable when the query throws", async () => {
    createClientMock.mockRejectedValue(new Error("raw thrown failure"));

    const result = await getOrganizationInvitations(organizationAdmin, []);

    expect(result).toEqual({ status: "unavailable" });
    expect(JSON.stringify(result)).not.toContain("raw thrown failure");
  });
});
