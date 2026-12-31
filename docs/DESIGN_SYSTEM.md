# Clausen Design System

Unified design system generated and anchored in Google Stitch (**Project:** `Clausen Mobile`, `projects/6915797885202337924`, **Design System:** `assets/fddc22dfb3c04d2a9a3553685892803f`).

Stack: **Next.js App Router + Ant Design 6 + Lucide React + `globals.css` (`--cl-*` CSS variables)**. Tailwind CSS is not used; all utility classes have been removed from `frontend/src/`.

## 1. Color Tokens (`frontend/src/app/globals.css`)
- **Primary**: `#1b4673` (light) / `#60a0dc` (dark)
- **Primary Subtle**: `#eef3f8` (light) / `rgba(96, 160, 220, 0.14)` (dark)
- **Canvas**: `#f6f7f9` (light) / `#0d1014` (dark)
- **Surface**: `#ffffff` (light) / `#14181e` (dark)
- **Subtle Surface**: `#f8f9fb` (light) / `#181d24` (dark)
- **Borders**: `#e2e5ea` / `#262d36` (default), `#eceef2` / `#1e242c` (subtle)
- **Text**: `#14181f` / `#edf0f3` (primary), `#374151` / `#c2cbd5` (secondary), `#5b6472` / `#939eab` (muted)
- **Semantic Status**: Success (`#047857`/`#ecfdf5`), Warning (`#92400e`/`#fffbeb`), Danger (`#b91c1c`/`#fef2f2`), Info (`#1d4ed8`/`#eff6ff`)
- **External Signing Portal**: Standalone teal (`#0f766e`)
- **Dark-Mode SSR Overrides**: Explicit `[data-theme="dark"]` rules in `globals.css` style `.ant-input-affix-wrapper`, `.ant-input-outlined`, `.ant-btn-default`, `.ant-select-selector`, placeholders, and password icons to prevent white flashes during SSR/hydration on mobile browsers.

## 2. Typography
- **Sans**: `Geist` (`--font-geist-sans`)
- **Mono**: `Geist Mono` (`tabular-nums`) for contract IDs, currency, dates, and audit timestamps
- **Scale**: Hero `30–48px`, Page Title `22px`, Section Heading `14–18px`, Body `13–13.5px`, Caption `12px`, Badge/Label `11px`

## 3. Unified Shell, Containers & Chrome Rules
All three application surfaces share the exact same shell width, horizontal gutters, header height, theme toggle button, and footer bar:

- **Shared Shell Tokens**: `--cl-shell-max-width: 1400px`, `--cl-shell-gutter: clamp(16px, 2.5vw, 32px)` (`14px` on `< 768px`).
- **Header Height**: `56px` on desktop/tablet, `52px` on mobile (`< 768px`), with `background: var(--cl-surface)` and `1px solid var(--cl-border)` bottom hairline.
- **Footer (`.cl-footer` / `.cl-footer-row`)**: Full-width bar with `min-height: 56px`, `background: var(--cl-surface)`, `1px solid var(--cl-border)` top hairline, left brand/copyright (`Clausen  © 2026 Clausen`), right links (`Platform`, `Security`, plus `Sign In`/`Workspace` on public/auth routes or `Settings` inside the app).
  - Public & auth pages always show `PublicFooter` on both desktop and mobile.
  - Authenticated mobile (`< 768px`) hides `.cl-shell > .cl-footer` behind the fixed bottom navigation bar.
- **Public website (`PublicChrome.jsx`)**: `.cl-pub-container` matches `--cl-shell-max-width` / `--cl-shell-gutter`. Covers `/` (Landing) and `/security` (Security Architecture).
- **Auth pages (`AuthSplitLayout.jsx`)**: Wrapped in `.cl-pub-shell` using the full-width `PublicHeader` (hides redundant `Sign In` button on `/login`) and `PublicFooter`. The 2-column split fills `flex: 1` cleanly between them on desktop (`≥ 992px`) and collapses to single-column on mobile.
- **Authenticated app (`AppShell.jsx`)**: `.cl-container` aligns `AppHeader`, `AppNavbar`, main workspace content, and `AppFooter`. `AppMobileNav` renders **outside** sticky `.cl-chrome` so `position: fixed; bottom: 0` anchors directly to the viewport (`z-index: 1000`, `env(safe-area-inset-bottom)` with `viewportFit: "cover"` in `app/layout.jsx`).
- **External portals**: `/sign/[token]` and `/external-review/[token]` remain intentionally standalone teal portals with responsive horizontal padding.

## 4. Responsive Breakpoints
- **Desktop**: `≥ 1081px` (full 4-column KPI strip, 3:1 Dashboard grid, grouped top navbar with `24px` item gap)
- **Tablet**: `768px – 1080px` (`14px` navbar gap so all 7 nav items fit without clipping, 2×2 KPI strip, single-column Dashboard stack)
- **Mobile**: `320px – 767px` (`52px` compact header, fixed bottom tab bar + grouped drawer, stacked cards replacing wide tables, centered empty states outside horizontal scroll, `.cl-segmented-scroll`, single-column forms, `calc(100vw - 24px)` modals, `100dvh` shell height)
- **Small Mobile**: `≤ 360px` (1-column KPI strip; odd trailing KPI cells span full width at tablet/mobile)

## 5. Key Shared Components
- `PublicHeader` / `PublicFooter` (`components/layout/PublicChrome.jsx`) — unified public & auth chrome with `Tooltip` `Sun`/`Moon` theme toggle
- `AuthSplitLayout` (`components/auth/AuthSplitLayout.jsx`) — split auth layout reusing `PublicHeader` and `PublicFooter`
- `AppShell` / `AppHeader` / `AppNavbar` / `AppMobileNav` / `AppFooter` (`components/layout/`) — unified authenticated shell
- `PageHeader` (`components/page-header.jsx`) — consistent title, count pill, subtitle, and wrapping action group
- `DataTable` (`components/data-table.jsx`) — searchable, sortable table with full-width mobile search and centered `<EmptyState />` outside horizontal scroll
- `StatusBadge` / `StatusPill` — consistent semantic status indicators
- `cl-panel` / `cl-panel-header` / `cl-panel-body` / `cl-list-row` — hairline-bordered surfaces

## 6. Google Stitch Reference Screens (17)
Generated in Stitch project `Clausen Mobile` (`projects/6915797885202337924`):
- **Public & Auth**: Landing Page, Security Architecture, Sign In
- **Dashboard**: Desktop, Tablet (`768px`), Mobile (`390px`)
- **Contracts**: Repository (Desktop/Mobile), Contract Detail Overview (Desktop/Mobile), Discussion (Mobile)
- **Intelligence & Governance**: Obligations Register (Desktop/Mobile), Risk & Compliance (Desktop/Mobile), Redline Review Workspace (Desktop)
- **Admin**: Profile & Settings (Desktop)
