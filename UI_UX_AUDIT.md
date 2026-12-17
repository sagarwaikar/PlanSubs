# MemSubs UI/UX Audit

## Scope

Audited the shared dashboard shell, Business Admin pages, Super Admin pages, shared cards, tables, forms, dialogs, charts, pagination, notification surfaces, loading states and mobile navigation.

## Findings

### Shared shell

- Both portals retain exactly five main sidebar menus.
- Mobile navigation exists in the shared header, but the desktop sidebar and mobile drawer use different visual language and spacing.
- Header content is functional but dense at small widths; profile and notification controls need predictable shrinking and stacking.
- Page content uses multiple max-width and padding patterns across the two portal layouts.

### Cards and hierarchy

- Cards are generally consistent but use heavy rounded corners and shadows in several places.
- KPI cards need stronger number hierarchy, tabular number alignment and more predictable responsive grids.
- Page headers and chart headers need a shared compact rhythm for title, description and actions.

### Tables and mobile

- The shared table wrapper provides horizontal scrolling, but its fixed desktop minimum width can make narrow screens feel cramped.
- Member and payment pages already provide mobile record-card alternatives; the shared table treatment should make the desktop/tablet boundary clearer.
- Table headers, row density and action controls vary across pages.

### Forms and dialogs

- Shared inputs and buttons have good touch targets, but dialog surfaces need a consistent mobile max-height and scroll container.
- Dialog footer actions should remain visible while long forms scroll.
- Several page-level form grids rely on local spacing instead of shared primitive rhythm.

### Charts and empty/loading states

- Charts are reusable and responsive in isolation, but their surrounding cards vary in padding and height.
- Loading and empty states exist, but their surface, border and typography should match the shared card system.

## Priorities

1. Standardize shell spacing, sidebar active state, header height and mobile drawer behavior.
2. Refine shared Card, PageHeader, StatCard, ChartCard, Table, Button, Input and Dialog primitives.
3. Improve dashboard grid behavior at mobile and tablet breakpoints.
4. Preserve all existing routes, actions, calculations, API calls, auth and database behavior.
