# ZiriumAI Lead Dashboard — UI Design System

## 1. Design Tokens (`app/globals.css`)

All surfaces, borders, text, interactive accents, and status badges are driven by CSS custom properties defined in `:root` (Light) and `.dark` (Dark), mapped into Tailwind CSS v4 via `@theme inline`.

### Color Palette
- **Primary Accent (Zirium Cyan):** `--brand-cyan` (`#0e7fa3`), `--brand-cyan-deep` (`#095c77`), `--brand-blue` (`#41c6f1`), `--primary`, `--primary-hover`, `--primary-soft`, `--ring`.
- **Neutrals (Zirium Ice / Deep Teal):** `--background` (`#f2fafc` light / `#061820` dark), `--surface`, `--surface-secondary` (`#eaf5f8` light / `#102e3c` dark), `--surface-hover`, `--border` (`#d9eaf0` light / `#193d4d` dark), `--border-strong`, `--foreground` (`#063545` light / `#f2fafc` dark), `--text-secondary` (`#52717d`), `--text-muted`.
- **Semantic Status Colors (used strictly for lead status badges and alerts):**
  - Success: `--status-success-{bg,fg,border}`
  - Warning: `--status-warning-{bg,fg,border}`
  - Danger: `--status-danger-{bg,fg,border}`
  - Info: `--status-info-{bg,fg,border}`
  - Neutral: `--status-neutral-{bg,fg,border}`

### Typography & Spacing
- **Font Family:** Geist Sans (`--font-geist-sans`) with Geist Mono (`--font-geist-mono`) for IDs/codes/shortcuts.
- **Type Scale (4 sizes):** `12px` (`text-xs`), `14px` (`text-sm`, base body), `16px` (`text-base`), `20px/24px` (`text-xl sm:text-2xl`, page titles).
- **Weights:** `400` (regular), `500` (medium), `600` (semibold).
- **Layout Grid:** 4px base grid, full-width content area (`w-full flex-1`) occupying 100% of available workspace width beside the sidebar, `12px`/`16px` padding (`p-3 sm:p-4`).

---

## 2. Shared Components (`components/ui/`)

| Component | File | Purpose & Usage Rules |
|---|---|---|
| `Button` / `buttonClasses` | `components/ui/button.tsx` | 4-tier hierarchy: `primary` (at most 1 per view), `secondary`, `ghost`, `destructive`. Sizes: `sm`, `md`, `icon`. |
| `PageHeader` | `components/ui/page-header.tsx` | Consistent page title, optional breadcrumbs, status badge slot, concise description, and right-aligned action slot. |
| `StatCard` | `components/ui/stat-card.tsx` | Slim KPI card with tabular numbers, optional click/link target, and semantic icon accent. |
| `StatusBadge` | `components/ui/status-badge.tsx` | Pill badge mapping lead status kinds/codes to semantic status tones (green, amber, red, blue, neutral). |
| `EmptyState` / `ErrorState` / `AccessDeniedState` | `components/ui/empty-state.tsx` | Standardized empty states, retryable error states (`role="alert"`), and friendly direct-URL 403 screens linking back to Today (`/`). |
| `Skeleton` / `TableSkeleton` / `CardGridSkeleton` | `components/ui/skeleton.tsx` | Animated loading placeholders matching table and card layouts. |
| `ConfirmDialog` | `components/ui/confirm-dialog.tsx` | Accessible modal dialog with `Escape` close, backdrop dismissal, and destructive confirmation support. |
| `Stepper` | `components/ui/stepper.tsx` | Horizontal 4-step progress bar with completed checkmarks and back-navigation to completed steps. |
| `SegmentedTabs` / `UnderlineTabs` | `components/ui/tabs.tsx` | Accessible `tablist`/`tab` switchers with optional tabular count badges. |
| `DropdownMenu` / `DropdownMenuItem` | `components/ui/dropdown-menu.tsx` | Click-outside and `Escape`-dismissed popover menu used for `"..."` overflow menus, Filters, Columns, and Avatar menu. |
| `DataTableContainer` / `DataTableHeaderRow` | `components/ui/data-table.tsx` | Sticky header table container with subtle borders and row hover highlight (no zebra striping). |

---

## 3. Navigation & Accessibility Rules

- **Single Nav Source of Truth:** `components/shell/nav-config.ts` controls role visibility (`Admin` = 5 items, `Manager` = 5 items, `Marketing` = 3 items). Unauthorized controls are omitted from the DOM rather than disabled.
- **Unseen Badges:** Tracked strictly on `/`, `/leads`, `/upload`, and `/accounts` via `components/shell/use-sidebar-seen.ts` and cleared when visiting each destination.
- **Responsive Shell:** Desktop expanded sidebar (`240px`) with collapse toggle (`64px`), tablet icon rail (`64px` on `md`), and slide-out mobile drawer (`< md`).
- **Accessibility:** Global `:focus-visible` ring (`2px solid var(--ring)`), semantic ARIA roles (`dialog`, `tablist`, `menu`, `alert`), keyboard-navigable `Cmd/Ctrl + K` Command Palette, and `aria-label` on all icon-only buttons.
