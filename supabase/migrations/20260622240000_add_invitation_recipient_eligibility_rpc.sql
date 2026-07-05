-- FieldFlow AI invitation recipient eligibility preflight.
-- This authenticated, recipient-scoped read-only helper prevents revoked,
-- expired, failed, or otherwise unavailable invitations from rendering the
-- completion form or updating an Auth password before the final activation RPC.

create function public.is_current_invitation_acceptance_eligible()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as profile
    join auth.users as auth_user
      on auth_user.id = profile.id
    join public.organization_invitations as invitation
      on invitation.normalized_invited_email = lower(btrim(auth_user.email))
    where profile.id = (select auth.uid())
      and profile.status = 'invited'::public.profile_status
      and profile.organization_id is null
      and profile.team_id is null
      and profile.is_organization_admin = false
      and auth_user.email is not null
      and lower(btrim(auth_user.email)) <> ''
      and char_length(lower(btrim(auth_user.email))) <= 254
      and lower(btrim(auth_user.email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      and invitation.status in (
        'pending'::public.organization_invitation_status,
        'sent'::public.organization_invitation_status
      )
      and invitation.expires_at > now()
  );
$$;

comment on function public.is_current_invitation_acceptance_eligible() is
  'Recipient-scoped boolean-only preflight for invite acceptance; uses auth.uid() and Auth email internally and returns no invitation metadata.';

revoke all on function public.is_current_invitation_acceptance_eligible()
  from public, anon, authenticated, service_role;

grant execute on function public.is_current_invitation_acceptance_eligible()
  to authenticated;
