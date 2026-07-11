import type { Database } from "@/lib/supabase/database.types";

export type OrganizationUserRole = Database["public"]["Enums"]["app_role"];
export type OrganizationUserStatus =
  Database["public"]["Enums"]["profile_status"];

export interface OrganizationUserTeamRow {
  id: string;
  name: string;
}

export interface OrganizationInviteTeamOption {
  id: string;
  name: string;
}

export interface OrganizationUserProfileRow {
  id: string;
  display_name: string;
  role: OrganizationUserRole;
  status: OrganizationUserStatus;
  team_id: string | null;
  is_organization_admin: boolean;
}

export type OrganizationUserAccountAction = "disable" | "reactivate" | null;
export type OrganizationUserStatusVariant = "success" | "info" | "neutral";

export interface OrganizationUserRecord {
  userId: string;
  name: string;
  roleLabel: string;
  statusLabel: string;
  statusVariant: OrganizationUserStatusVariant;
  teamName: string;
  isOrganizationAdmin: boolean;
  accountAction: OrganizationUserAccountAction;
}

export interface OrganizationUsersSummary {
  totalUsers: number;
  activeUsers: number;
  invitedUsers: number;
  disabledUsers: number;
}

export interface OrganizationUsersDirectoryData {
  organizationName: string;
  inviteTeams: OrganizationInviteTeamOption[];
  summary: OrganizationUsersSummary;
  users: OrganizationUserRecord[];
}

export type OrganizationUsersDirectoryResult =
  | { status: "ready"; data: OrganizationUsersDirectoryData }
  | { status: "unavailable" };
