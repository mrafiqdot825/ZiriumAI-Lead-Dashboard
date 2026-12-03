# ZiriumAI Lead Dashboard — UI Audit & Route Consolidation Plan

**Date:** 2026-12-03  
**Scope:** Frontend-only audit of `app/`, `components/`, and shared UI styling prior to simplifying navigation, page layouts, and visual design system.

---

## 1. Current Routes Inventory

| Route | Component | Purpose | Roles with Access (UI / Server) |
|---|---|---|---|
| `/` | `DashboardView` | KPI cards, status donut chart, 14-day outreach bar chart, account capacity rings, source lists | Admin, Manager, Marketing (scoped) |
| `/accounts` | `AccountsDirectoryView` | All-platform account directory + Create Account modal | Admin only (sidebar & `/api/v1/accounts` 403 for others) |
| `/accounts/[id]` | `AccountPageView` | Single account lead register + daily/weekly limit header | Admin, Manager, Marketing (assigned only) |
| `/linkedin` | `LinkedInProfilesView` | LinkedIn profiles card grid + Create LinkedIn profile modal (Admin) | Admin, Manager, Marketing (assigned only) |
| `/linkedin/[id]` | `LinkedInProfileDetailView` | LinkedIn profile workspace (leads, limits, notes, Add Lead, edit metadata) | Admin, Manager (edit metadata), Marketing (assigned, read-only + Add Lead) |
| `/leads` | `LeadRegisterView` | Full lead register with search, filters, presets, saved views, bulk actions, CSV export, Add Lead | Admin, Manager, Marketing (assigned account, read-only + Add Lead) |
| `/leads/[id]` | `LeadDetailView` | Full lead profile, contacts, channels, interaction logger, timeline, follow-ups, tags, provenance, merge/delete/erase | Admin, Manager, Marketing (assigned account, read-only) |
| `/lists/[id]` | `ListPageView` | Lead register filtered to a specific source list | Admin, Manager, Marketing (scoped) |
| `/inbox` | `InboxView` | Leads in `replied` status awaiting human decision (Move to Meeting, Follow-up +3d, Not Interested) | Admin, Manager, Marketing (read-only) |
| `/follow-ups` | `FollowUpsView` | Open follow-ups grouped by Overdue / Due Today / This Week / Later (Done, +3d, Skip) | Admin, Manager, Marketing (read-only) |
| `/drafts` | `DraftQueueView` | Deterministic draft queue (Generate, Copy, Edit, Mark Ready, Mark Sent, Skip) | Admin, Manager, Marketing (read-only + Copy) |
| `/meetings` | `MeetingsView` | Post-reply pipeline tabs (`meeting_agreed`, `meeting_done`, `proposal_sent`, `won`) | Admin, Manager, Marketing (read-only) |
| `/upload` | `UploadWizard` + `StagedUploadsPanel` | Two-stage client-side Excel/CSV import, email dedup, dry-run, 200-row batched commit / submit for review, pending approvals, batch Undo | Admin (commit + approve), Manager & Marketing (submit for review) |
| `/review` | `NeedsReviewView` | Duplicate candidate comparison & merge + flagged `needs_review` leads | Admin, Manager, Marketing (read-only) |
| `/activity` | `ActivityLogView` | Immutable audit log with user/type/lead/batch/date filters + CSV export | Admin, Manager, Marketing |
| `/chat` | `TeamChatView` | Polling-based team chat with `@mentions`, lead links, edit/delete | Admin, Manager, Marketing |
| `/reports` | `ReportsView` | Date-range outreach activity, Account funnel, Source List funnel, legacy summary, CSV export | Admin, Manager, Marketing |
| `/settings` | `SettingsView` | 7-tab admin console (Users, Accounts, Statuses, Templates, Rules, Fields & Tags, System) | Admin only |
| `/login` | `LoginPage` | Email + password sign-in | Public (unauthenticated) |

---

## 2. Top 10 Sources of Clutter & Confusion

1. **Overloaded 12+ item flat sidebar + 3 dynamic inline lists:** Primary nav has 7–8 items, Operations nav has 5–6 items, plus inline Accounts, Lists/Folders, and Saved Views lists—forcing users to scan 20+ links to decide where to start.
2. **No clear "What do I do first?" screen:** Actionable work is fragmented across four separate pages (`/`, `/inbox`, `/follow-ups`, `/drafts`), while `/` mixes KPIs, heavy charts, and account rings instead of surfacing today's queue.
3. **Duplicate account directories (`/accounts` vs `/linkedin`):** LinkedIn profiles live on a separate top-level page from Accounts, creating two different mental models and two different URL hierarchies for the same underlying `account` entity.
4. **No shared design system or dark mode:** Zero reusable UI primitives exist under `components/ui/`. Every view hand-rolls headers, cards, tables, modals, badges, and loading/error states with inconsistent cyan/slate/amber styling and no dark mode support.
5. **Dense Lead Register toolbar and 8-column default table:** Search, 8+ filter dropdowns, preset chips, saved views, sort, density, columns, and bulk actions compete for attention on screen at once; default table shows 8 columns instead of the essential 6.
6. **1,149-line single-scroll Lead Detail page:** Profile fields, contacts, per-channel statuses, interaction logger, timeline, follow-ups, tags, raw provenance (`status_raw`, `country_raw`, file/sheet/row), merge, and delete/erase are all stacked on one long page with competing primary buttons.
7. **All-at-once 1,085-line Import page:** File upload, column mapping, unknown-value resolution, email deduplication, dry-run preview, commit progress, staged approvals, and import history all stack vertically instead of guiding users one step at a time.
8. **Technical jargon in user-facing copy:** Subtitles reference internal spec IDs (e.g., `(SRS FR-REP-1 / FR-REP-2)`) and internal column/status names (`Needs Review`) instead of plain operational language (`Possible duplicates`).
9. **Role visibility gaps & noisy non-actionable UI:** Marketing users see nav items for analytics/activity/meetings that aren't part of their core workflow, and read-only views still expose full operational chrome.
10. **Scattered secondary tools (Chat & Settings):** Team Chat occupies a full-page nav slot instead of being accessible alongside lead work in a floating drawer, and Admin Settings sits alongside daily operational links instead of the user avatar menu.

---

## 3. Route-Mapping & Consolidation Plan

### New 5-Item Primary Sidebar

| Primary Item | Route | Absorbs | Unseen Badge |
|---|---|---|---|
| **Today** | `/` | Dashboard KPIs, Inbox (`Replies`), Follow-Ups, Draft Queue, Upcoming Meetings | Yes (clears on visit) |
| **Leads** | `/leads` | Lead Register (`All`), Needs Review (`Possible duplicates`), Meetings (`Meetings`), Lead Detail | Yes (clears on visit) |
| **Import** | `/upload` | 4-step Import Wizard, Pending Approvals / My Submissions, Import History & Batch Undo | Yes (immediate alert on pending) |
| **Accounts** | `/accounts` | All Accounts + LinkedIn Profiles unified with platform filter tabs (`All`, `LinkedIn`, `Email`, `WhatsApp`, `Phone`) | Yes (clears on visit) |
| **Insights** | `/insights` | Overview charts (Status Donut, 14-day Trend, Account Capacity), Reports, Activity Log | No |

### Secondary Placement

- **Team Chat:** Floating button (bottom-right) with unread badge opening a slide-over drawer; `/chat` stays alive as full-page route.
- **Settings:** Inside the user avatar menu in the top bar (Admin only); `/settings` stays alive with all 7 tabs.
- **Source Lists (`/lists/[id]`):** Kept alive; reachable via Leads Filters popover, Lead Detail provenance links, and `Cmd/Ctrl + K` Command Palette.

### Legacy URL Redirects

| Old Route | Redirect Target |
|---|---|
| `/inbox` | `/?tab=replies` |
| `/follow-ups` | `/?tab=follow-ups` |
| `/drafts` | `/?tab=drafts` |
| `/meetings` | `/leads?view=meetings` |
| `/review` | `/leads?view=review` |
| `/linkedin` | `/accounts?platform=linkedin` |
| `/reports` | `/insights?tab=reports` |
| `/activity` | `/insights?tab=activity` |

### Role Visibility Summary (Hide, Never Gray Out)

- **Admin:** `Today`, `Leads`, `Import`, `Accounts`, `Insights` + `Settings` in avatar menu + Floating Chat.
- **Manager:** `Today`, `Leads`, `Import`, `Accounts`, `Insights` + Floating Chat. (Direct `/settings` → friendly Access Denied screen.)
- **Marketing:** `Today` (read-only), `Leads` (assigned account only, read-only + Add Lead), `Import` (submit for review) + Floating Chat. (Direct `/insights` or `/settings` → friendly Access Denied screen.)
