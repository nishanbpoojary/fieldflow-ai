import "server-only";

import type { OrganizationAdminContext } from "@/lib/auth/organization-admin";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

import type { OrganizationInviteTeamOption } from "@/features/admin/users/types";

type InvitationRole = Database["public"]["Enums"]["app_role"];
type InvitationStatus =
  Database["public"]["Enums"]["organization_invitation_status"];
type InvitationStatusVariant =
  | "info"
  | "progress"
  | "success"
  | "warning"
  | "neutral"
  | "danger";
type InvitationRow = Pick<
  Database["public"]["Tables"]["organization_invitations"]["Row"],
  | "id"
  | "normalized_invited_email"
  | "target_role"
  | "target_team_id"
  | "job_title"
  | "status"
  | "created_at"
  | "expires_at"
>;

export interface OrganizationInvitationRecord {
  invitationId: string;
  invitedEmail: string;
  roleLabel: string;
  teamName: string;
  jobTitle: string | null;
  statusLabel: string;
  statusVariant: InvitationStatusVariant;
  canRevoke: boolean;
  createdAt: string;
  expiresAt: string;
}

export type OrganizationInvitationsResult =
  | { status: "ready"; invitations: OrganizationInvitationRecord[] }
  | { status: "unavailable" };

const safeInvitationFields =
  "id, normalized_invited_email, target_role, target_team_id, job_title, status, created_at, expires_at";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInvitationRole(value: unknown): value is InvitationRole {
  return value === "manager" || value === "sales_executive";
}

function isInvitationStatus(value: unknown): value is InvitationStatus {
  return (
    value === "pending" ||
    value === "sent" ||
    value === "accepted" ||
    value === "expired" ||
    value === "revoked" ||
    value === "send_failed"
  );
}

function formatRole(role: InvitationRole) {
  return role === "manager" ? "Manager" : "Sales Executive";
}

function formatStatus(status: InvitationStatus) {
  if (status === "pending") {
    return "Pending";
  }

  if (status === "sent") {
    return "Sent";
  }

  if (status === "accepted") {
    return "Accepted";
  }

  if (status === "expired") {
    return "Expired";
  }

  if (status === "revoked") {
    return "Revoked";
  }

  return "Send failed";
}

function getStatusVariant(status: InvitationStatus): InvitationStatusVariant {
  if (status === "pending") {
    return "info";
  }

  if (status === "sent") {
    return "progress";
  }

  if (status === "accepted") {
    return "success";
  }

  if (status === "expired") {
    return "warning";
  }

  if (status === "revoked") {
    return "neutral";
  }

  return "danger";
}

function canRevokeInvitation(status: InvitationStatus) {
  return status === "pending" || status === "sent" || status === "send_failed";
}

function isInvitationRow(value: unknown): value is InvitationRow {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    typeof value.normalized_invited_email === "string" &&
    isInvitationRole(value.target_role) &&
    typeof value.target_team_id === "string" &&
    (value.job_title === null || typeof value.job_title === "string") &&
    isInvitationStatus(value.status) &&
    typeof value.created_at === "string" &&
    typeof value.expires_at === "string"
  );
}

export function mapOrganizationInvitations({
  rows,
  teams,
}: {
  rows: InvitationRow[];
  teams: OrganizationInviteTeamOption[];
}): OrganizationInvitationRecord[] {
  const teamNamesById = new Map(teams.map((team) => [team.id, team.name]));

  return rows.map((row) => ({
    invitationId: row.id,
    invitedEmail: row.normalized_invited_email,
    roleLabel: formatRole(row.target_role),
    teamName: teamNamesById.get(row.target_team_id) ?? "Unassigned team",
    jobTitle: row.job_title,
    statusLabel: formatStatus(row.status),
    statusVariant: getStatusVariant(row.status),
    canRevoke: canRevokeInvitation(row.status),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }));
}

export async function getOrganizationInvitations(
  organizationAdmin: OrganizationAdminContext,
  teams: OrganizationInviteTeamOption[],
): Promise<OrganizationInvitationsResult> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("organization_invitations")
      .select(safeInvitationFields)
      .eq("organization_id", organizationAdmin.organizationId)
      .order("created_at", { ascending: false });

    if (error || !Array.isArray(data) || !data.every(isInvitationRow)) {
      return { status: "unavailable" };
    }

    return {
      status: "ready",
      invitations: mapOrganizationInvitations({
        rows: data,
        teams,
      }),
    };
  } catch {
    return { status: "unavailable" };
  }
}
