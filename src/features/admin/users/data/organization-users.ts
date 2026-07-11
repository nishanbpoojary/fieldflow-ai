import "server-only";

import type { OrganizationAdminContext } from "@/lib/auth/organization-admin";
import { createClient } from "@/lib/supabase/server";

import type {
  OrganizationUserProfileRow,
  OrganizationUserAccountAction,
  OrganizationUsersDirectoryData,
  OrganizationUsersDirectoryResult,
  OrganizationUserRecord,
  OrganizationUserRole,
  OrganizationUserStatusVariant,
  OrganizationUserTeamRow,
} from "@/features/admin/users/types";

type OrganizationRow = {
  name: string;
};

function formatRole(role: OrganizationUserRole) {
  return role === "manager" ? "Manager" : "Sales Executive";
}

function formatStatus(status: string): {
  label: string;
  variant: OrganizationUserStatusVariant;
} {
  if (status === "active") {
    return { label: "Active", variant: "success" };
  }

  if (status === "disabled") {
    return { label: "Disabled", variant: "neutral" };
  }

  if (status === "invited") {
    return { label: "Invited", variant: "info" };
  }

  return { label: "Unavailable", variant: "neutral" };
}

function getTeamName(
  profile: OrganizationUserProfileRow,
  teamNamesById: Map<string, string>,
) {
  if (profile.team_id) {
    return teamNamesById.get(profile.team_id) ?? "Unknown team";
  }

  if (profile.is_organization_admin) {
    return "Organization-wide";
  }

  return "Unassigned";
}

function getAccountAction(
  profile: OrganizationUserProfileRow,
  currentOrganizationAdminId: string,
): OrganizationUserAccountAction {
  if (
    profile.id === currentOrganizationAdminId ||
    profile.is_organization_admin
  ) {
    return null;
  }

  if (profile.status === "active") {
    return "disable";
  }

  if (profile.status === "disabled") {
    return "reactivate";
  }

  return null;
}

export function mapOrganizationUsersDirectory({
  organization,
  teams,
  profiles,
  currentOrganizationAdminId,
}: {
  organization: OrganizationRow;
  teams: OrganizationUserTeamRow[];
  profiles: OrganizationUserProfileRow[];
  currentOrganizationAdminId: string;
}): OrganizationUsersDirectoryData {
  const teamNamesById = new Map(teams.map((team) => [team.id, team.name]));
  const users = profiles
    .map<OrganizationUserRecord>((profile) => {
      const status = formatStatus(profile.status);

      return {
        userId: profile.id,
        name: profile.display_name,
        roleLabel: formatRole(profile.role),
        statusLabel: status.label,
        statusVariant: status.variant,
        teamName: getTeamName(profile, teamNamesById),
        isOrganizationAdmin: profile.is_organization_admin,
        accountAction: getAccountAction(profile, currentOrganizationAdminId),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    organizationName: organization.name,
    inviteTeams: teams.map((team) => ({ id: team.id, name: team.name })),
    summary: {
      totalUsers: users.length,
      activeUsers: profiles.filter((profile) => profile.status === "active")
        .length,
      invitedUsers: profiles.filter((profile) => profile.status === "invited")
        .length,
      disabledUsers: profiles.filter(
        (profile) => profile.status === "disabled",
      ).length,
    },
    users,
  };
}

export async function getOrganizationUsersDirectory(
  organizationAdmin: OrganizationAdminContext,
): Promise<OrganizationUsersDirectoryResult> {
  const supabase = await createClient();

  const [organizationResult, teamsResult, profilesResult] = await Promise.all([
    supabase
      .from("organizations")
      .select("name")
      .eq("id", organizationAdmin.organizationId)
      .maybeSingle(),
    supabase
      .from("teams")
      .select("id, name")
      .eq("organization_id", organizationAdmin.organizationId)
      .order("name", { ascending: true }),
    supabase
      .from("profiles")
      .select(
        "id, display_name, role, status, team_id, is_organization_admin",
      )
      .eq("organization_id", organizationAdmin.organizationId)
      .order("display_name", { ascending: true }),
  ]);

  if (
    organizationResult.error ||
    teamsResult.error ||
    profilesResult.error ||
    !organizationResult.data
  ) {
    return { status: "unavailable" };
  }

  return {
    status: "ready",
    data: mapOrganizationUsersDirectory({
      organization: organizationResult.data,
      teams: teamsResult.data ?? [],
      profiles: profilesResult.data ?? [],
      currentOrganizationAdminId: organizationAdmin.id,
    }),
  };
}
