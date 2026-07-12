import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { OrganizationAdminContext } from "@/lib/auth/organization-admin";

import { OrganizationUsersWorkspace } from "@/features/admin/users/components/organization-users-workspace";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/users",
  useRouter: () => ({
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(() => ({
    auth: {
      signOut: vi.fn(),
    },
  })),
}));

const organizationAdmin: OrganizationAdminContext = {
  id: "org-admin-profile-id",
  organizationId: "organization-id",
  role: "manager",
  teamId: null,
  displayName: "Nishan Poojary",
  jobTitle: "Software Developer",
  isOrganizationAdmin: true,
};

const readyDirectory = {
  organizationName: "FieldFlow Demo Motors",
  inviteTeams: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Metro North",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Metro South",
    },
  ],
  summary: {
    totalUsers: 3,
    activeUsers: 1,
    invitedUsers: 1,
    disabledUsers: 1,
  },
  users: [
    {
      userId: "99999999-9999-4999-8999-999999999999",
      name: "Maya Chen",
      roleLabel: "Sales Executive",
      statusLabel: "Active",
      statusVariant: "success" as const,
      teamName: "Metro North",
      isOrganizationAdmin: false,
      accountAction: "disable" as const,
    },
    {
      userId: "88888888-8888-4888-8888-888888888888",
      name: "Disabled User",
      roleLabel: "Manager",
      statusLabel: "Disabled",
      statusVariant: "neutral" as const,
      teamName: "Metro South",
      isOrganizationAdmin: false,
      accountAction: "reactivate" as const,
    },
    {
      userId: "77777777-7777-4777-8777-777777777777",
      name: "Invited User",
      roleLabel: "Sales Executive",
      statusLabel: "Invited",
      statusVariant: "info" as const,
      teamName: "Unassigned",
      isOrganizationAdmin: false,
      accountAction: null,
    },
  ],
};

describe("OrganizationUsersWorkspace", () => {
  it("renders the Invite User form with authorized team options and keeps the directory visible", () => {
    const markup = renderToStaticMarkup(
      <OrganizationUsersWorkspace
        organizationAdmin={organizationAdmin}
        invitationsResult={{ status: "ready", invitations: [] }}
        result={{
          status: "ready",
          data: readyDirectory,
        }}
      />,
    );
    const userDirectoryMarkup = markup.slice(
      markup.indexOf('id="organization-users-title"'),
      markup.indexOf("FieldFlow AI organization users"),
    );

    expect(markup).toContain("Send an organization invitation");
    expect(markup).toContain("Email address");
    expect(markup).toContain("Sales Executive");
    expect(markup).toContain("Manager");
    expect(markup).toContain("Metro North");
    expect(markup).toContain("Metro South");
    expect(markup).toContain(
      "View profile status, application role, team assignment, and Organization Admin permissions for this organization.",
    );
    expect(markup).toContain("User directory");
    expect(markup).toContain(
      "View organization users and manage access for eligible accounts.",
    );
    expect(markup).toContain(
      "Organization Admin and invited accounts are protected from these actions.",
    );
    expect(markup).toContain("Maya Chen");
    expect(markup).toContain("Disabled User");
    expect(markup).toContain("Invited User");
    expect(markup).toContain(">Disable</button>");
    expect(markup).toContain(">Reactivate</button>");
    expect(markup).toContain("No action");
    expect(markup).not.toContain("99999999-9999-4999-8999-999999999999");
    expect(markup).not.toContain("88888888-8888-4888-8888-888888888888");
    expect(markup).not.toContain("77777777-7777-4777-8777-777777777777");
    expect(markup).not.toContain("organizationId");
    expect(markup).not.toContain("actorProfileId");
    expect(markup).not.toContain("invitation_id");
    expect(markup).not.toContain("redirectTo");
    expect(markup).not.toContain("expiresAt");
    expect(markup).not.toContain("Read-only directory");
    expect(markup).not.toContain("A read-only view of profile status");
    expect(userDirectoryMarkup).not.toContain("sales_executive");
    expect(userDirectoryMarkup).not.toContain("reactivate_organization_user");
    expect(userDirectoryMarkup).not.toContain("disable_organization_user");
    expect(userDirectoryMarkup).not.toContain("/api/admin/users/disable");
    expect(userDirectoryMarkup).not.toContain(
      "/api/admin/users/reactivate",
    );
    expect(userDirectoryMarkup).not.toContain("userId");
  });

  it("renders safe invitation rows without IDs, tokens, links, or resend controls", () => {
    const markup = renderToStaticMarkup(
      <OrganizationUsersWorkspace
        organizationAdmin={organizationAdmin}
        invitationsResult={{
          status: "ready",
          invitations: [
            {
              invitationId: "33333333-3333-4333-8333-333333333333",
              invitedEmail: "manager@example.com",
              roleLabel: "Manager",
              teamName: "Metro South",
              jobTitle: "Regional Lead",
              statusLabel: "Sent",
              statusVariant: "progress",
              canRevoke: true,
              createdAt: "2026-06-27T10:00:00.000Z",
              expiresAt: "2026-07-04T10:00:00.000Z",
            },
            {
              invitationId: "44444444-4444-4444-8444-444444444444",
              invitedEmail: "maya@example.com",
              roleLabel: "Sales Executive",
              teamName: "Unassigned team",
              jobTitle: null,
              statusLabel: "Pending",
              statusVariant: "info",
              canRevoke: true,
              createdAt: "2026-06-26T10:00:00.000Z",
              expiresAt: "2026-07-03T10:00:00.000Z",
            },
            {
              invitationId: "55555555-5555-4555-8555-555555555555",
              invitedEmail: "accepted@example.com",
              roleLabel: "Sales Executive",
              teamName: "Metro North",
              jobTitle: null,
              statusLabel: "Accepted",
              statusVariant: "success",
              canRevoke: false,
              createdAt: "2026-06-25T10:00:00.000Z",
              expiresAt: "2026-07-02T10:00:00.000Z",
            },
            {
              invitationId: "66666666-6666-4666-8666-666666666666",
              invitedEmail: "expired@example.com",
              roleLabel: "Manager",
              teamName: "Metro North",
              jobTitle: null,
              statusLabel: "Expired",
              statusVariant: "warning",
              canRevoke: false,
              createdAt: "2026-06-24T10:00:00.000Z",
              expiresAt: "2026-07-01T10:00:00.000Z",
            },
            {
              invitationId: "77777777-7777-4777-8777-777777777777",
              invitedEmail: "revoked@example.com",
              roleLabel: "Sales Executive",
              teamName: "Metro South",
              jobTitle: null,
              statusLabel: "Revoked",
              statusVariant: "neutral",
              canRevoke: false,
              createdAt: "2026-06-23T10:00:00.000Z",
              expiresAt: "2026-06-30T10:00:00.000Z",
            },
            {
              invitationId: "88888888-8888-4888-8888-888888888888",
              invitedEmail: "expired-sent@example.com",
              roleLabel: "Manager",
              teamName: "Metro North",
              jobTitle: null,
              statusLabel: "Expired",
              statusVariant: "warning",
              canRevoke: false,
              createdAt: "2026-06-22T10:00:00.000Z",
              expiresAt: "2026-06-29T10:00:00.000Z",
            },
          ],
        }}
        result={{
          status: "ready",
          data: readyDirectory,
        }}
      />,
    );

    expect(markup).toContain("Invitation list");
    expect(markup).toContain(
      "Revoke is available only for eligible active invitations",
    );
    expect(markup).toContain("manager@example.com");
    expect(markup).toContain("maya@example.com");
    expect(markup).toContain("expired-sent@example.com");
    expect(markup).toContain("Regional Lead");
    expect(markup).toContain("Not provided");
    expect(markup).toContain("Metro South");
    expect(markup).toContain("Unassigned team");
    expect(markup).toContain("Sent");
    expect(markup).toContain("Pending");
    expect(markup).toContain("Accepted");
    expect(markup).toContain("Expired");
    expect(markup).toContain("Revoked");
    expect(markup).toContain("2026-06-27");
    expect(markup).toContain("2026-07-04");
    expect(markup.match(/>Revoke<\/button>/g)).toHaveLength(4);
    const invitationSectionMarkup = markup.slice(
      markup.indexOf("Invitation list"),
      markup.indexOf("Organization profile status"),
    );
    expect(markup).not.toContain("invitation-id");
    expect(markup).not.toContain("33333333-3333-4333-8333-333333333333");
    expect(markup).not.toContain("44444444-4444-4444-8444-444444444444");
    expect(markup).not.toContain("55555555-5555-4555-8555-555555555555");
    expect(markup).not.toContain("66666666-6666-4666-8666-666666666666");
    expect(markup).not.toContain("77777777-7777-4777-8777-777777777777");
    expect(markup).not.toContain("88888888-8888-4888-8888-888888888888");
    expect(markup).not.toContain("organization-id");
    expect(markup).not.toContain("actorProfileId");
    expect(markup).not.toContain("acceptedProfileId");
    expect(markup).not.toContain("token_hash");
    expect(markup).not.toContain("access_token");
    expect(markup).not.toContain("https://invite");
    expect(markup).not.toContain("raw database");
    expect(invitationSectionMarkup).not.toContain("sales_executive");
    expect(invitationSectionMarkup).not.toContain("send_failed");
    expect(markup).not.toContain("Resend");
    expect(markup).not.toContain("Action menu");
  });

  it("renders invitation empty and unavailable states without hiding the user directory", () => {
    const emptyMarkup = renderToStaticMarkup(
      <OrganizationUsersWorkspace
        organizationAdmin={organizationAdmin}
        invitationsResult={{ status: "ready", invitations: [] }}
        result={{
          status: "ready",
          data: readyDirectory,
        }}
      />,
    );

    expect(emptyMarkup).toContain("No invitations have been created yet");
    expect(emptyMarkup).toContain("Maya Chen");

    const unavailableMarkup = renderToStaticMarkup(
      <OrganizationUsersWorkspace
        organizationAdmin={organizationAdmin}
        invitationsResult={{ status: "unavailable" }}
        result={{
          status: "ready",
          data: readyDirectory,
        }}
      />,
    );

    expect(unavailableMarkup).toContain(
      "Invitations are currently unavailable",
    );
    expect(unavailableMarkup).toContain("Maya Chen");
    expect(unavailableMarkup).not.toContain("raw Supabase");
    expect(unavailableMarkup).not.toContain("raw database");
  });
});
