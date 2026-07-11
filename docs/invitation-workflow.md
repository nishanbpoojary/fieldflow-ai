# FieldFlow AI invitation workflow operations

This guide documents the implemented Organization Admin invitation flow for local controlled testing and future production launch. It intentionally uses placeholder names only; never commit real keys, SMTP credentials, project IDs, invite links, or customer data.

## Workflow overview

```text
Organization Admin
-> /admin/users
-> POST /api/admin/invitations
-> Supabase invite email
-> GET /auth/callback
-> /invite/accept
-> POST /api/invite/complete
-> recipient workspace
```

An active Organization Admin invites a Manager or Sales Executive from `/admin/users`. The protected sender route reserves the invitation, asks Supabase Auth to send the email, and records safe lifecycle state. The recipient opens the email link, the callback establishes the cookie-backed session, `/invite/accept` verifies the invited profile state, and `/api/invite/complete` sets the password and activates the assigned profile through the database RPC.

## Trust boundaries

- Browser invitation form sends only `email`, `role`, `teamId`, and optional `jobTitle`.
- Browser revoke actions send only `invitationId` to `/api/admin/invitations/revoke`.
- Browser completion form sends only `displayName` and `password`.
- The cookie-aware server Supabase client handles `/auth/callback` and recipient session checks.
- `SUPABASE_SECRET_KEY` is server-only and is read through the lazy Admin client boundary.
- Database invitation RPCs are authoritative for reservation, lifecycle state, audit events, and profile activation.
- No privileged key may use a `NEXT_PUBLIC_` name or be imported by Client Components.

## Invitation listing and revoke behavior

`/admin/users` shows a scoped invitation list for active Organization Admins. The list displays only safe operational metadata: invited email, display role, team name, optional job title, display status, created date, and expiry date. It does not show invite links, tokens, Auth user IDs, organization IDs, profile IDs, raw database status values, raw role values, event history, or provider details.

Revoke is available only for eligible active invitations. The UI asks for confirmation before calling `/api/admin/invitations/revoke`, and that route uses the `revoke_organization_invitation` RPC as the authoritative command. Expired-by-date invitations display as `Expired` and do not show Revoke, even if their stored lifecycle row has not yet been transitioned to `expired`. Accepted, expired, and revoked invitations are non-actionable.

Revoke result messages stay intentionally generic and allow-listed, such as `Invitation revoked.`, `Invitation was already revoked.`, `Invitation has already expired.`, or `Invitations are currently unavailable.` The recipient-side eligibility preflight and final `accept_organization_invitation` RPC remain the protections for already-issued links, so revoked or expired invitations cannot activate an account through the normal invite flow.

## Required environment variable names

Public browser-safe Supabase configuration:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
```

Server-only invitation configuration:

```text
SUPABASE_SECRET_KEY
APP_BASE_URL
```

Existing optional Gemini configuration:

```text
GEMINI_API_KEY
GEMINI_MODEL
```

`APP_BASE_URL` must be the application origin only:

- Local example: `http://localhost:3000`
- Production example: `https://your-domain.example`

Do not include `/auth/callback` in `APP_BASE_URL`; the sender route appends that path.

## Supabase Auth configuration checklist

- Disable public self-signup for invite-only onboarding.
- Add these callback redirect URLs:
  - `http://localhost:3000/auth/callback`
  - `https://your-production-domain/auth/callback`
- Set Site URL to the app origin, not the callback path.
- Do not reuse invitation links generated before token-hash callback support; generate fresh links.

## Email template and SMTP note

Use the server-side token-hash callback format:

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite">
  Accept invitation
</a>
```

The app supports secure server-side token-hash invite verification at `/auth/callback`. Editable Supabase Auth email templates may require custom SMTP. Default email delivery can be useful for limited controlled/demo testing, but production external email delivery requires a configured SMTP provider and verified sender domain.

Never store SMTP credentials in the repository, browser environment variables, screenshots, logs, or documentation.

## Local controlled test checklist

- Use a fresh synthetic test email.
- Configure `APP_BASE_URL` as `http://localhost:3000`.
- Add `http://localhost:3000/auth/callback` to Supabase Auth redirect URLs.
- Sign in as an active Organization Admin and open `/admin/users`.
- Send one invitation to an authorized team.
- Confirm the invitation appears in the list with safe metadata only.
- Revoke only an eligible active invitation when testing revocation, and confirm expired, accepted, or already-revoked rows do not show Revoke.
- If the UI reports `delivery_state_unknown`, do not retry immediately; ask the recipient to check email first.
- Open the invite link on the same computer running `localhost`.
- Use an incognito window or separate browser profile for the invited recipient.
- Verify callback -> accept page -> password setup -> assigned workspace.
- Confirm the recipient sees only assigned customers, visits, follow-ups, tasks, and personal workspace data.

## Production readiness checklist

- Configure deployment-only server secrets; never expose Admin or SMTP keys to browser code.
- Set production `APP_BASE_URL` to the deployed app origin.
- Add the exact production redirect URL: `https://your-production-domain/auth/callback`.
- Confirm Supabase Auth Site URL is the production app origin.
- Confirm SMTP provider, sender domain, and invite email template readiness.
- Run one controlled synthetic invite smoke test after deployment.
- Verify the recipient reaches the assigned workspace and cannot access unauthorized organization/team data.

## Troubleshooting

### `Invitations are currently unavailable`

Check that the signed-in actor is an active Organization Admin, `SUPABASE_SECRET_KEY` is configured server-side, `APP_BASE_URL` is a valid origin, and the selected team belongs to the admin's organization. Keep errors generic in user-facing UI.

### `delivery_state_unknown`

The Auth invite may have been sent, but the app could not safely confirm delivery state afterward. Do not immediately send another invite. Ask the recipient to check email first. If the recipient completes the link, the acceptance RPC can repair the pending delivery-state-unknown path safely.

### Old link lands on `/login#access_token=...`

That link was generated with an older hash-fragment style. Generate a fresh invitation using the token-hash callback template:

```html
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite
```

### Callback redirect not working

Confirm the redirect allow-list contains the exact callback URL for the environment and that `APP_BASE_URL` is only the origin. Also confirm the email template uses `token_hash` and `type=invite`, not browser hash tokens.

### Expired or already-used invite

Expired, revoked, accepted, or incompatible invitations should fail safely and show generic unavailable messaging. Create a fresh invitation only after confirming the previous link cannot be used.
