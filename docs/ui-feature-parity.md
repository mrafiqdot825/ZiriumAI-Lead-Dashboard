# ZiriumAI Lead Dashboard — UI Feature Parity Checklist

Every capability from the original product remains reachable in **at most 2 clicks**, with all server-side RBAC checks, API routes, stored procedures, and product safeguards untouched.

| Original Feature / Module | Old Route | New Location (≤ 2 clicks) | Roles | Status |
|---|---|---|---|---|
| **Dashboard KPIs** | `/` | **Today** (`/`) slim 4-card KPI strip | All (scoped) | Preserved |
| **Inbox (Replies Waiting)** | `/inbox` | **Today** (`/`, Replies group or `Replies` tab); `/inbox` redirects to `/?tab=replies` | All (Marketing read-only) | Preserved |
| **Follow-Ups Queue** | `/follow-ups` | **Today** (`/`, Follow-ups group or `Follow-ups` tab); `/follow-ups` redirects to `/?tab=follow-ups` | All (Marketing read-only) | Preserved |
| **Deterministic Draft Queue** (Generate, Copy, Edit, Mark Ready, Mark Sent, Skip) | `/drafts` | **Today** (`/`, Drafts group or `Drafts` tab + `Generate drafts` button); `/drafts` redirects to `/?tab=drafts` | All (Marketing copy/read-only) | Preserved |
| **Lead Register** (Search, Filters, Presets, Saved Views, Bulk Actions, Columns, Density, Page Size, CSV Export) | `/leads` | **Leads** (`/leads`, `All` view) | All (Marketing scoped + Add Lead) | Preserved |
| **Add Lead** (Manual form + Drag & Drop file + Email dedup) | `/leads` | **Leads** → `Add Lead` button (or `Cmd/Ctrl + K` → `Create new lead`) | Admin, Manager, Marketing (assigned account) | Preserved |
| **Possible Duplicates (Needs Review)** | `/review` | **Leads** → `Possible duplicates` tab (`/leads?view=review`); `/review` redirects | All (Marketing read-only) | Preserved |
| **Meetings Pipeline** (`meeting_agreed` → `won`) | `/meetings` | **Leads** → `Meetings` tab (`/leads?view=meetings`); `/meetings` redirects | All (Marketing read-only) | Preserved |
| **Lead Detail** (Profile, If-Match concurrency, Contacts, Channels, Timeline composer, Follow-ups, Tags, Custom fields, Raw provenance, Merge, Soft Delete + Undo, Admin Erase) | `/leads/[id]` | **Leads** → click any row → `/leads/[id]` (4 tabs: `Timeline`, `Contacts`, `Follow-ups`, `Details` + collapsed `Advanced`) | All (Marketing read-only) | Preserved |
| **Source Lists** | `/lists/[id]` | **Leads** → `Filters` popover → Source list, Lead Detail provenance link, or `Cmd/Ctrl + K` | All | Preserved |
| **Two-Stage Import** (Client parsing up to 50 MB, saved mappings, unknown-value halt, live `/api/v1/leads/check-emails`, dry-run, 200-row batches) | `/upload` | **Import** (`/upload`, 4-step `Stepper` showing 1 step at a time) | Admin (Commit), Manager & Marketing (Submit for review) | Preserved |
| **Pending Approvals / My Submissions** | `/upload` | **Import** → `Pending approvals` (Admin) / `My submissions` (Manager/Marketing) tab | All | Preserved |
| **Import History & Batch Undo** | `/upload` | **Import** → `Import history` tab (plus post-commit `Undo this import` button) | Admin (Undo), All (View) | Preserved |
| **All Accounts Directory** | `/accounts` | **Accounts** (`/accounts`, `All` platform tab) | Admin (create/assign/toggle), Manager (view) | Preserved |
| **LinkedIn Profiles Directory & Workspace** | `/linkedin`, `/linkedin/[id]` | **Accounts** → `LinkedIn` tab (`/accounts?platform=linkedin`, `/linkedin` redirects); clicking card opens `/linkedin/[id]` | Admin (create/assign/edit), Manager (edit metadata/limits), Marketing (assigned read-only) | Preserved |
| **Account Detail Workspace** | `/accounts/[id]` | **Accounts** → click any non-LinkedIn account card → `/accounts/[id]` | Admin, Manager, Marketing (assigned) | Preserved |
| **Pipeline Charts** (Status Donut, 14-day Trend, Account Capacity Rings) | `/` | **Insights** (`/insights`, `Overview` tab) | Admin, Manager | Preserved |
| **Date-Range Reports & Funnel Tables** | `/reports` | **Insights** → `Reports` tab (`/insights?tab=reports`); `/reports` redirects | Admin, Manager | Preserved |
| **Immutable Activity Log** | `/activity` | **Insights** → `Activity Log` tab (`/insights?tab=activity`); `/activity` redirects | Admin, Manager | Preserved |
| **Team Chat** (Polling, `@mentions`, lead links, edit/delete) | `/chat` | Floating **Team Chat** button (bottom-right) opening slide-over drawer; `/chat` full page kept alive | All | Preserved |
| **Admin Settings** (Users, Accounts, Statuses, Templates, Rules, Fields & Tags, System) | `/settings` | Top-bar **Avatar Menu** → `Workspace settings` (Admin only); `/settings` kept alive | Admin only (others see Access Denied) | Preserved |
| **Global Search & Quick Navigation** | N/A (New) | `Cmd/Ctrl + K` Command Palette (leads, pages, source lists, recent leads, quick actions) | All (role-filtered) | Added |

---

## Safeguards Verified Intact

- **Zero outbound sending:** No email/WhatsApp/LinkedIn send SDKs or API calls (`lib/__tests__/release-gates.test.ts` green). Drafts are always Copy → Manual send → Mark Sent.
- **Zero AI copy:** All drafts remain 100% deterministic template/rule-based (`lib/__tests__/release-gates.test.ts` green).
- **Unknown-value halt:** Step 3 of Import strictly halts until every unknown status and country is explicitly mapped.
- **Deduplication & Concurrency:** Pre-upload email dedup, server-side re-verification, `If-Match` 412 conflict handling, soft-delete + Undo toast, batch Undo, and immutable Activity Log are all unchanged.
