import { OrganizationUsersWorkspace } from "@/features/admin/users/components/organization-users-workspace";
import { getOrganizationInvitations } from "@/features/admin/invitations/data/organization-invitations";
import { getOrganizationUsersDirectory } from "@/features/admin/users/data/organization-users";
import { requireOrganizationAdmin } from "@/lib/auth/organization-admin";

export default async function OrganizationUsersPage() {
  const organizationAdmin = await requireOrganizationAdmin();
  const result = await getOrganizationUsersDirectory(organizationAdmin);
  const invitationsResult =
    result.status === "ready"
      ? await getOrganizationInvitations(
          organizationAdmin,
          result.data.inviteTeams,
        )
      : { status: "unavailable" as const };

  return (
    <OrganizationUsersWorkspace
      organizationAdmin={organizationAdmin}
      invitationsResult={invitationsResult}
      result={result}
    />
  );
}
