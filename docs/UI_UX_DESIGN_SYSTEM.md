# UI/UX Design System & Frontend Architecture

**Document Status:** Phase 0 Baseline (Superseded)  
> **Note:** For the live Ant Design 6 + Lucide React + Google Stitch design system, unified `1400px` shell tokens, and responsive breakpoints, see [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).  
**Design Philosophy:** Precision legal workspace inspired by **Linear** (information density & keyboard speed), **Stripe** (crisp hierarchy & tabular clarity), **Notion** (calm document focus), and **Raycast** (`Ctrl+K` command-first ergonomics).  
**Anti-Patterns Explicitly Banned:** Generic Bootstrap/MUI admin templates, purple gradients, oversized empty dashboard cards, default generic `#2563EB` blue buttons everywhere, cluttered multi-level sidebars.

---

## 1. Visual Identity & Design Tokens

### 1.1 Color System (Light & Dark Modes via CSS Variables)
Foundation built on **Warm Charcoal & Alabaster Neutrals** with a **Restrained Terracotta/Copper-Amber Primary Accent** (or Deep Forest/Teal secondary for verified/executed states)—distinctive, editorial, and readable for long legal review sessions.

| Token | Light Mode | Dark Mode (Default Workspace Option) | Semantic Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#FAF9F6` (Warm Alabaster) | `#111110` (Warm Charcoal) | App background |
| `--bg-surface` | `#FFFFFF` | `#191917` | Cards, panels, drawers |
| `--bg-surface-elevated` | `#F4F2EE` | `#22221F` | Sidebar, table headers, hover rows |
| `--border-subtle` | `#E6E3DC` | `#2C2C28` | 1px hairlines, dividers |
| `--border-strong` | `#CFCAC0` | `#3E3E38` | Focused inputs, active frames |
| `--text-primary` | `#181816` | `#F3F2EE` | Primary headings & body |
| `--text-secondary` | `#5C5A54` | `#A3A098` | Labels, metadata |
| `--text-muted` | `#8A877F` | `#716E67` | Placeholders, timestamps |
| `--accent-primary` | `#B45309` (Burnished Amber) | `#D97706` (Warm Amber) | Primary CTA, active nav indicator |
| `--accent-primary-hover` | `#92400E` | `#F59E0B` | Primary CTA hover |
| `--status-success` | `#15803D` | `#22C55E` | Executed, Approved, Verified |
| `--status-warning` | `#A16207` | `#EAB308` | Expiring, Revision Requested |
| `--status-danger` | `#B91C1C` | `#EF4444` | Overdue, Rejected, High Risk |
| `--status-info` | `#0F766E` (Deep Teal) | `#2DD4BF` | In Review, AI Active, Negotiating |

### 1.2 Typography
- **UI & Headings:** `Inter` or `Geist` (`font-sans`, tight tracking `-0.015em` on headings, `tabular-nums` on all financial values, counts, and dates).
- **Technical Metadata:** `Geist Mono` / `JetBrains Mono` (`font-mono`) for Contract Numbers (`CON-2026-0042`), SHA-256 checksums, API key hints, token counts, and version tags (`v3`).

### 1.3 Elevation, Borders & Motion
- **Borders over Shadows:** Crisp `1px solid var(--border-subtle)` borders replace heavy drop shadows. Subtle elevation shadow reserved strictly for popovers, dropdowns, and the `Ctrl+K` Command Palette.
- **Spacing Scale:** Strict `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 48`).
- **Motion:** Functional, restrained transitions (`150ms cubic-bezier(0.16, 1, 0.3, 1)`). Zero decorative bounce or unnecessary animations.

---

## 2. Next.js Route Hierarchy, SEO Boundaries & Application Shell

### 2.1 App Router Groups & Rendering Boundaries
- **`(marketing)/` (Server Components / SSG for SEO):** Public landing page, product capabilities, security & compliance trust center, pricing, `sitemap.js`, `robots.js`, OpenGraph images, and JSON-LD `SoftwareApplication` metadata. Zero heavy workspace JS shipped to search crawlers or marketing visitors.
- **`(auth)/` (Client Interactive):** Login, Register, Email Verification, Forgot/Reset Password, MFA Challenge.
- **`(app)/` (Authenticated Workspace Shell — `'use client'`):** Dashboard, Contracts, Approvals, Signatures, Counterparties, Documents, Templates & Clauses, Renewals & Obligations, Workflows, AI Assistant & Playbooks, Reports, Integrations, Settings.
- **`external-review/[token]/`:** Token-scoped counterparty review view (`noindex, nofollow` meta robots header).
- **SSR Safety Rule:** `PDF.js` (`pdfjs-dist`), `TipTap`, and `@xyflow/react` MUST be loaded via `next/dynamic(..., { ssr: false })` inside `'use client'` components so server rendering never touches `window` or `DOMMatrix`.

```text
+-------------------------------------------------------------------------+
| [Org Switcher v]    Breadcrumbs: Contracts / CON-2026-0042   [Ctrl+K] [Bell] [User]
+--------------+----------------------------------------------------------+
| SIDEBAR      | MAIN WORKSPACE CANVAS                                    |
|              |                                                          |
| Core         |  (Single-column table / Split-pane Contract Detail /     |
|  - Dashboard |   Visual Workflow Canvas / Template Editor)              |
|  - Contracts |                                                          |
|  - Approvals |                                                          |
|  - Signatures|                                                          |
|              |                                                          |
| Directory    |                                                          |
|  - Counterparties                                                       |
|  - Documents |                                                          |
|  - Templates & Clauses                                                  |
|              |                                                          |
| Operations   |                                                          |
|  - Renewals & Obligations                                               |
|  - Workflows |                                                          |
|  - AI Assistant & Playbooks                                             |
|  - Reports & Analytics                                                  |
|              |                                                          |
| Admin        |                                                          |
|  - Integrations                                                         |
|  - Settings  |                                                          |
+--------------+----------------------------------------------------------+
```

- **Collapsible Sidebar (`[` shortcut):** Expands (`240px`) or collapses to icon rail (`56px`) with persisted user preference; mobile turns into a slide-over drawer.
- **Global Command Palette (`Ctrl+K` / `Cmd+K`):**
  - Jump to any contract, counterparty, document, or template.
  - Quick actions: *"New Contract"*, *"Upload Document"*, *"Switch Workspace"*, *"Toggle Dark Mode"*, *"Run AI Summary"*.

---

## 3. Flagship Experience Specifications

1. **Contract Management Table:** Compact, scannable rows with inline status pill selector (supporting forward & backward transitions), counterparty badges, renewal countdown, saved filter tabs, column sorting, and keyboard `j`/`k` + `Enter` navigation.
2. **Contract Detail Workspace (3-Zone Adaptive Split View):**
   - **Header Bar:** Contract Number (`font-mono`), Title (inline editable), Flexible Status Switcher (with transition confirmation modal when reason required), Primary Actions (*Request Approval*, *Send for Signature*, *Run AI Playbook*).
   - **Left/Center Main Pane (Tabbed):** Document Viewer (`PDF.js` + redline compare + annotations) | Metadata & Parties | Approvals & Workflows | Obligations & Renewals | Activity & Audit Timeline.
   - **Right Contextual Drawer (Toggleable):** AI Assistant (page-cited Q&A & extracted metadata review) OR Collaboration Comments & Action Items.
3. **Visual Workflow Builder:** Clean dot-grid canvas (`@xyflow/react`) with snap-to-grid nodes, left node palette, and right inspector drawer for node rules/SLA/assignees.
4. **Template Builder:** Dual-pane TipTap editor with left **Clause Library & Dynamic Placeholder** insert rail and right **Live Variable Preview**.

---

## 4. Core Design System Component Inventory (`src/components/ui/`)

Before feature pages are built in Phase 1:
- `Button` (variants: `primary`, `secondary`, `ghost`, `danger`, `outline`; sizes `sm`, `md`, `lg`; loading state)
- `Input`, `Textarea`, `Select`, `Combobox` (searchable multi-select for counterparties/tags)
- `Badge` / `StatusPill` (semantic tone mapping + dot indicator)
- `Dialog` / `Drawer` (Radix Dialog with accessible focus trap)
- `DropdownMenu` & `ContextMenu` (Radix primitives)
- `DataTable` (sortable headers, skeleton rows, empty state, pagination bar)
- `Tabs`, `Tooltip`, `Toast` / `Sonner`-style notification stack
- `CommandPalette` (`Ctrl+K` modal with fuzzy client + async server search)
- `FileDropzone` (drag-and-drop upload queue with real-time presigned S3 progress bar)
