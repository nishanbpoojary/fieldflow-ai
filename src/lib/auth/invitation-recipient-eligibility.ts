import "server-only";

import { createClient } from "@/lib/supabase/server";

export type InvitationRecipientEligibility =
  | { status: "eligible" }
  | { status: "unavailable" };

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

type InvitationEligibilityRpcClient = {
  rpc(
    functionName: "is_current_invitation_acceptance_eligible",
  ): Promise<{ data: unknown; error: unknown }>;
};

export async function resolveInvitationRecipientEligibility(
  supabase: ServerSupabaseClient,
): Promise<InvitationRecipientEligibility> {
  try {
    const { data, error } = await (
      supabase as unknown as InvitationEligibilityRpcClient
    ).rpc("is_current_invitation_acceptance_eligible");

    if (error || data !== true) {
      return { status: "unavailable" };
    }

    return { status: "eligible" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getInvitationRecipientEligibility(): Promise<InvitationRecipientEligibility> {
  const supabase = await createClient();

  return resolveInvitationRecipientEligibility(supabase);
}
