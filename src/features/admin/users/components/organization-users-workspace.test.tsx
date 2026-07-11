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
    totalUsers: 1,
    activeUsers: 1,
    invitedUsers: 0,
    disabledUsers: 0,
  },
  users: [
    {
      name: "Maya Chen",
      role: "sales_executive" as const,
      roleLabel: "Sales Executive",
      status: "active" as const,
      statusLabel: "Active",
      teamName: "Metro North",
      isOrganizationAdmin: false,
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

    expect(markup).toContain("Send an organization invitation");
    expect(markup).toContain("Email address");
    expect(markup).toContain("Sales Executive");
    expect(markup).toContain("Manager");
    expect(markup).toContain("Metro North");
    expect(markup).toContain("Metro South");
    expect(markup).toContain("Read-only user directory");
    expect(markup).toContain("Maya Chen");
    expect(markup).not.toContain("organizationId");
    expect(markup).not.toContain("actorProfileId");
    expect(markup).not.toContain("invitation_id");
    expect(markup).not.toContain("redirectTo");
    expect(markup).not.toContain("expiresAt");
  });

  it("renders safe passive invitation rows without IDs, tokens, or action controls", () => {
    const markup = renderToStaticMarkup(
      <OrganizationUsersWorkspace
        organizationAdmin={organizationAdmin}
        invitationsResult={{
          status: "ready",
          invitations: [
            {
              invitedEmail: "manager@example.com",
              roleLabel: "Manager",
              teamName: "Metro South",
              jobTitle: "Regional Lead",
              statusLabel: "Sent",
              statusVariant: "progress",
              createdAt: "2026-06-27T10:00:00.000Z",
              expiresAt: "2026-07-04T10:00:00.000Z",
            },
            {
              invitedEmail: "maya@example.com",
              roleLabel: "Sales Executive",
              teamName: "Unassigned team",
              jobTitle: null,
              statusLabel: "Pending",
              statusVariant: "info",
              createdAt: "2026-06-26T10:00:00.000Z",
              expiresAt: "2026-07-03T10:00:00.000Z",
            },
          ],
        }}
        result={{
          status: "ready",
          data: readyDirectory,
        }}
      />,
    );

    expect(markup).toContain("Read-only invitation list");
    expect(markup).toContain("manager@example.com");
    expect(markup).toContain("maya@example.com");
    expect(markup).toContain("Regional Lead");
    expect(markup).toContain("Not provided");
    expect(markup).toContain("Metro South");
    expect(markup).toContain("Unassigned team");
    expect(markup).toContain("Sent");
    expect(markup).toContain("Pending");
    expect(markup).toContain("2026-06-27");
    expect(markup).toContain("2026-07-04");
    const invitationSectionMarkup = markup.slice(
      markup.indexOf("Read-only invitation list"),
      markup.indexOf("Organization profile status"),
    );
    expect(markup).not.toContain("invitation-id");
    expect(markup).not.toContain("organization-id");
    expect(markup).not.toContain("actorProfileId");
    expect(markup).not.toContain("acceptedProfileId");
    expect(markup).not.toContain("token_hash");
    expect(markup).not.toContain("access_token");
    expect(markup).not.toContain("https://invite");
    expect(markup).not.toContain("raw database");
    expect(invitationSectionMarkup).not.toContain("sales_executive");
    expect(invitationSectionMarkup).not.toContain("send_failed");
    expect(markup).not.toContain("Revoke");
    expect(markup).not.toContain("Resend");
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
