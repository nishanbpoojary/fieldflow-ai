# FieldFlow AI

FieldFlow AI is a portfolio-style, role-based field-sales and dealership-operations copilot built with synthetic demo data. It gives managers a live view of team execution while helping Sales Executives track their assigned customers, visits, follow-ups, tasks, and personal performance.

The project is designed as a free-tier friendly demo: small synthetic datasets, on-demand AI/report generation, no background AI jobs, and no real customer or employee data.

## Roles and workspaces

### Manager

Managers can use:

- **Dashboard** - live team KPIs, charts, overdue work, priorities, Manager Insights, and Weekly Manager Report.
- **Customers** - authorized team customer directory and customer detail views.
- **Visits** - team visit planning and completed visit outcomes.
- **Follow-ups** - team follow-up tracking and Manager-created assignments.
- **Tasks** - team task tracking and Manager-created assignments.
- **Team Performance** - dedicated team execution workspace.
- **Territories** - dedicated territory performance workspace.
- **Manager Insights** - on-demand insight cards from Gemini when configured, otherwise a deterministic rules-based fallback.
- **Weekly Manager Report** - on-demand weekly report with copy/download Markdown support and deterministic fallback.

### Sales Executive

Sales Executives can use:

- **Overview** - live personal dashboard for assigned customers, visits, follow-ups, and tasks.
- **My Customers** - assigned customer directory and details.
- **Today's Visits** - assigned visit schedule and secure visit completion.
- **Follow-ups** - assigned follow-ups and secure follow-up completion.
- **Tasks** - assigned tasks and secure task completion.
- **My Performance** - dedicated personal KPI and workload workspace.

## Screenshots

### Manager workspace

![Manager dashboard showing live team KPIs, charts, and priorities](docs/screenshots/manager-dashboard.png)

Manager dashboard with authorized team KPIs, overdue work, priorities, and chart-based performance context.

![Manager insights and weekly report panels with generated recommendations](docs/screenshots/manager-insights-weekly-report.png)

On-demand Manager Insights and Weekly Manager Report output, with deterministic fallback support when Gemini is unavailable.

![Team Performance workspace showing Sales Executive execution metrics](docs/screenshots/team-performance.png)

Dedicated Team Performance workspace for comparing Sales Executive workload, completion, and overdue work.

![Territories workspace showing customer coverage and territory metrics](docs/screenshots/territories.png)

Territories workspace showing customer coverage, visit progress, and territory-level operational risk.

### Sales Executive workspace

![Sales Executive overview showing assigned visits, follow-ups, tasks, and personal priorities](docs/screenshots/sales-executive-overview.png)

Sales Executive overview focused on assigned customers, today's work, urgent follow-ups, and task priorities.

![Mobile My Performance workspace showing personal KPIs](docs/screenshots/my-performance-mobile.png)

Mobile My Performance workspace with personal KPIs, workload trends, and assigned customer coverage.

## Main workflow

1. Managers create and assign visit plans, follow-ups, and tasks.
2. Sales Executives complete their own assigned work.
3. Supabase Row Level Security and server-side checks keep each role scoped to authorized data.
4. Dashboards and workspaces refresh from live synthetic database records.
5. Manager Insights and Weekly Manager Report are generated on demand; they are not persisted by the current application code.

## Technology stack

- **Application:** Next.js App Router 16, React 19, TypeScript
- **Styling:** Tailwind CSS
- **Database/auth:** Supabase Auth and PostgreSQL
- **Authorization:** Supabase Row Level Security plus server-side current-user checks
- **Typed data access:** generated Supabase database types with typed browser/server clients
- **Charts:** Recharts
- **AI/report generation:** Gemini through server-side routes, with deterministic fallback logic
- **Testing:** Vitest
- **CI:** GitHub Actions

## Local setup

Use Node.js 24 to match the GitHub Actions workflow.

Install dependencies:

```bash
npm install
```

Create a local environment file from the placeholder names in `.env.example`. Do not commit real values.

```text
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
APP_BASE_URL=
GEMINI_API_KEY=
GEMINI_MODEL=
```

`GEMINI_API_KEY` is optional for local fallback behavior. Without it, Manager Insights and Weekly Manager Report use deterministic rules-based output.

`SUPABASE_SECRET_KEY` and `APP_BASE_URL` are required only for Organization Admin invitation and account-lifecycle workflows. `APP_BASE_URL` must be the app origin only, such as `http://localhost:3000` locally or `https://your-domain.example` in production; do not include `/auth/callback`.

Database prerequisite:

- Create a Supabase project.
- Create the expected synthetic demo Auth users before applying the bootstrap migration:
  - `manager@fieldflow.test`
  - `maya.chen@fieldflow.test`
- Apply the migrations in `supabase/migrations` in filename order using your normal Supabase workflow.
- Keep all data synthetic.

Run the development server:

```bash
npm run dev
```

Run quality checks:

```bash
npm run test
npm run lint
npm run build
```

## Architecture and security

- App Router routes live under `src/app`.
- Feature code lives under `src/features`.
- Supabase and auth utilities live under `src/lib`.
- Server Components and server-only data loaders are preferred for database reads.
- Client Components are used only where browser interaction is needed, such as forms, completion actions, charts, and on-demand report/insight buttons.
- Supabase Auth resolves the signed-in user; application role and team come from `public.profiles`.
- Managers are scoped to their team.
- Sales Executives are scoped to their assigned records.
- Workflow writes use secure Supabase RPCs instead of direct browser table writes.
- Browser code uses only publishable Supabase keys. Organization invitation delivery, activation, and account-lifecycle commands use a lazy server-only Admin client with `SUPABASE_SECRET_KEY`; no privileged key may use a `NEXT_PUBLIC_` name or enter browser code.
- Gemini calls are server-side only and are explicitly triggered by the Manager.
- Rules-based fallback logic keeps insights and reports usable without an AI key.

### Invitation operations

Organization Admin invitations follow this path:

```text
/admin/users
-> POST /api/admin/invitations
-> Supabase invite email
-> GET /auth/callback
-> /invite/accept
-> POST /api/invite/complete
-> assigned recipient workspace
```

The browser sends only safe invitation and completion fields. Server routes derive organization, actor, recipient, and assignment context from authenticated profiles and database RPCs. See [`docs/invitation-workflow.md`](docs/invitation-workflow.md) for the operational setup, Supabase Auth checklist, email template format, local smoke test, production readiness checklist, and safe troubleshooting notes.

The Admin Users page also shows safe invitation metadata for the current organization. Organization Admins can revoke eligible active invitations through the protected `/api/admin/invitations/revoke` route, which receives only `invitationId`. Expired-by-date, accepted, and already-revoked invitations are displayed as non-actionable.

### Organization Admin account lifecycle

The Admin Users page shows a scoped user directory for the current organization. Organization Admins can disable eligible active non-admin users and reactivate eligible disabled non-admin users. Self, Organization Admin, and invited rows have no lifecycle action.

Browser requests send only `{ userId }` to protected routes:

- `POST /api/admin/users/disable`
- `POST /api/admin/users/reactivate`

The database RPCs `disable_organization_user` and `reactivate_organization_user` remain authoritative for account status changes. Disabled users retain Supabase Auth credentials, but active-aware app authorization blocks workspace access. Password login checks the authenticated user's trusted profile, signs disabled users out, and shows: "Your account has been disabled. Please contact your organization administrator." Reactivated users regain normal application access. The current implementation does not claim Auth Admin session revocation, account deletion, or audit history.

Local verification checklist:

- Disable one eligible synthetic non-admin user and confirm they receive the disabled-account login message.
- Reactivate that same synthetic user and confirm normal workspace access returns.
- Confirm self, Organization Admin, and invited rows remain non-actionable.

## Testing and CI

The test suite focuses on deterministic business logic and API boundaries:

- Manager dashboard rules and chart-supporting calculations
- Manager Insights rules
- Weekly Manager Report fallback and Markdown output
- Manager Insights and Weekly Manager Report API boundary behavior
- Team Performance rules
- Territories rules
- My Performance rules

GitHub Actions runs on pull requests, pushes to `main`, and manual dispatch. The CI command sequence is:

```bash
npm ci
npm run test
npm run lint
npm run build
```

The workflow uses safe CI-only Supabase placeholder values for build-time configuration. It does not deploy.

## Current status

Implemented:

- Role-based authentication flow and protected workspaces
- Supabase schema, RLS policies, typed clients, and synthetic seed data
- Manager and Sales Executive dashboards with live authorized data
- Customers, Visits, Follow-ups, and Tasks workspaces
- Secure RPC-based workflow writes for planning and completion
- Team Performance, Territories, and My Performance dedicated pages
- Organization Admin user directory with invite listing, invitation revocation, and eligible user disable/reactivate actions
- Manager Insights and Weekly Manager Report with Gemini support and deterministic fallback
- Vitest test baseline and GitHub Actions quality gate

Final portfolio steps still pending:

- Responsive/mobile QA pass
- Accessibility QA pass
- Vercel deployment
- Live deployed smoke testing
- Optional future E2E and RLS integration coverage

No production deployment is documented in this repository yet.

See [`docs/project-plan.md`](docs/project-plan.md) for the detailed internal plan.
