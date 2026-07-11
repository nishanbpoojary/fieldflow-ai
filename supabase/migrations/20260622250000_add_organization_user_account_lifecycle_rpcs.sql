-- FieldFlow AI Organization Admin user account lifecycle commands.
-- These service-role-only commands let a future protected server route disable
-- and reactivate existing organization users. They do not call Supabase Auth
-- Admin, change passwords, send email, or expose browser-executable writes.

create function public.disable_organization_user(
  p_actor_profile_id uuid,
  p_target_profile_id uuid
)
returns table (
  target_profile_id uuid,
  profile_status public.profile_status,
  outcome text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  command_now timestamptz := now();
  actor_profile public.profiles%rowtype;
  target_profile public.profiles%rowtype;
begin
  if p_actor_profile_id is null or p_target_profile_id is null then
    return query
    select null::uuid, null::public.profile_status, 'unavailable'::text;
    return;
  end if;

  select profile.*
  into actor_profile
  from public.profiles as profile
  where profile.id = p_actor_profile_id
    and profile.status = 'active'::public.profile_status
    and profile.is_organization_admin = true
    and profile.organization_id is not null;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'not_allowed'::text;
    return;
  end if;

  select profile.*
  into target_profile
  from public.profiles as profile
  where profile.id = p_target_profile_id
  for update;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'target_unavailable'::text;
    return;
  end if;

  if target_profile.organization_id is distinct from actor_profile.organization_id
    or target_profile.id = actor_profile.id
    or target_profile.is_organization_admin = true
    or target_profile.status = 'invited'::public.profile_status
  then
    return query
    select null::uuid, null::public.profile_status, 'not_allowed'::text;
    return;
  end if;

  if target_profile.status = 'disabled'::public.profile_status then
    return query
    select target_profile.id, target_profile.status, 'already_disabled'::text;
    return;
  end if;

  if target_profile.status <> 'active'::public.profile_status then
    return query
    select target_profile.id, target_profile.status, 'target_unavailable'::text;
    return;
  end if;

  update public.profiles as profile
  set
    status = 'disabled'::public.profile_status,
    updated_at = command_now
  where profile.id = target_profile.id
    and profile.status = 'active'::public.profile_status
    and profile.organization_id = actor_profile.organization_id
    and profile.is_organization_admin = false
  returning *
  into target_profile;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'unavailable'::text;
    return;
  end if;

  return query
  select target_profile.id, target_profile.status, 'disabled'::text;
end;
$$;

create function public.reactivate_organization_user(
  p_actor_profile_id uuid,
  p_target_profile_id uuid
)
returns table (
  target_profile_id uuid,
  profile_status public.profile_status,
  outcome text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  command_now timestamptz := now();
  actor_profile public.profiles%rowtype;
  target_profile public.profiles%rowtype;
  target_team_exists boolean;
  active_manager_exists boolean;
begin
  if p_actor_profile_id is null or p_target_profile_id is null then
    return query
    select null::uuid, null::public.profile_status, 'unavailable'::text;
    return;
  end if;

  select profile.*
  into actor_profile
  from public.profiles as profile
  where profile.id = p_actor_profile_id
    and profile.status = 'active'::public.profile_status
    and profile.is_organization_admin = true
    and profile.organization_id is not null;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'not_allowed'::text;
    return;
  end if;

  select profile.*
  into target_profile
  from public.profiles as profile
  where profile.id = p_target_profile_id
  for update;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'target_unavailable'::text;
    return;
  end if;

  if target_profile.organization_id is distinct from actor_profile.organization_id
    or target_profile.id = actor_profile.id
    or target_profile.is_organization_admin = true
    or target_profile.status = 'invited'::public.profile_status
  then
    return query
    select null::uuid, null::public.profile_status, 'not_allowed'::text;
    return;
  end if;

  if target_profile.status = 'active'::public.profile_status then
    return query
    select target_profile.id, target_profile.status, 'already_active'::text;
    return;
  end if;

  if target_profile.status <> 'disabled'::public.profile_status then
    return query
    select target_profile.id, target_profile.status, 'target_unavailable'::text;
    return;
  end if;

  select exists (
    select 1
    from public.teams as team
    where team.id = target_profile.team_id
      and team.organization_id = actor_profile.organization_id
  )
  into target_team_exists;

  if target_profile.organization_id is null
    or target_profile.team_id is null
    or not target_team_exists
  then
    return query
    select target_profile.id, target_profile.status, 'target_unavailable'::text;
    return;
  end if;

  if target_profile.role = 'manager'::public.app_role then
    select exists (
      select 1
      from public.profiles as profile
      where profile.organization_id = actor_profile.organization_id
        and profile.team_id = target_profile.team_id
        and profile.role = 'manager'::public.app_role
        and profile.status = 'active'::public.profile_status
        and profile.id <> target_profile.id
    )
    into active_manager_exists;

    if active_manager_exists then
      return query
      select target_profile.id, target_profile.status, 'manager_unavailable'::text;
      return;
    end if;
  end if;

  update public.profiles as profile
  set
    status = 'active'::public.profile_status,
    updated_at = command_now
  where profile.id = target_profile.id
    and profile.status = 'disabled'::public.profile_status
    and profile.organization_id = actor_profile.organization_id
    and profile.team_id is not null
    and profile.is_organization_admin = false
  returning *
  into target_profile;

  if not found then
    return query
    select null::uuid, null::public.profile_status, 'unavailable'::text;
    return;
  end if;

  return query
  select target_profile.id, target_profile.status, 'reactivated'::text;
end;
$$;

comment on function public.disable_organization_user(uuid, uuid) is
  'Service-role-only command for disabling an active non-admin user in the actor organization.';
comment on function public.reactivate_organization_user(uuid, uuid) is
  'Service-role-only command for reactivating a disabled non-admin user with a valid organization and team assignment.';

revoke all on function public.disable_organization_user(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.reactivate_organization_user(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.disable_organization_user(uuid, uuid)
  to service_role;
grant execute on function public.reactivate_organization_user(uuid, uuid)
  to service_role;
