# Shared UI Surfaces

Theme tokens are managed in `app/providers/theme/ThemeProvider.tsx`. The
`SurfaceTokens` bridge exposes the same spacing, background, border, radius and
shadow values to legacy layouts in `styles.css`.

## Page Structure

- `PageScaffold` renders the page heading through `PageBanner`, followed by page
  content with consistent spacing. Keep existing page actions in `extra`.
  Use `bannerContent` to combine contextual filters and metrics with the heading
  in a single banner, and `embedded` on `OperationalOverviewCard` to avoid a
  second Card surface inside it.
- `BannerSurface` provides the dark, translucent surface and a scoped Ant Design
  theme with white text and yellow accents. It does not change the surrounding
  page theme. Use `flush` only when the contents manage their own padding.
  When moving an existing banner into `PageScaffold.bannerContent`, pass
  `embedded` to reuse its content without creating another surface or theme.
- `OperationalOverviewCard` renders existing operational metrics and actions on
  the shared banner surface. Metrics wrap on narrow screens. Use
  `showHeader={false}` for totals whose identity is already in the page heading;
  keep the header for branch/account identity, metadata and contextual actions.
  Embedded headers omit the redundant category eyebrow and use compact spacing.
- `SectionContainer` wraps a table, form, chart or related content in an Ant Design
  Card. Use `tone="subtle"` for the outer container of repeated summary cards.
- `DailySummaryCard` is the shared keyboard-accessible daily summary. Its
  `onClick` callback opens the existing detail flow.
- `DailySummaryModal` provides search, pagination and the table passed by its
  caller. Keep permissions, API operations and data filtering in the feature.

## Conventions

- Prefer `Flex`, `Space`, `Row` and `Col` for responsive layout.
- Read presentation values from `theme.useToken()` rather than introducing new
  colors or spacing constants.
- Use one content container per logical section. Nested cards are appropriate
  for repeated items, not additional wrappers around the same section.
- Reserve translucency and backdrop blur for banner surfaces. Content cards
  remain opaque and light. Blur is disabled for reduced-transparency or
  reduced-motion preferences.
- Keep status colors semantic. Monetary values, descriptions, permissions and
  action handlers belong to the existing feature, not the surface component.
- Keep one banner per page. Dashboard, funds, bank accounts, debts, transactions,
  reconciliation, shifts and user summaries use `bannerContent`. Detail filters,
  tables, charts and data-entry forms remain next to the content they control.
- Preserve a visible keyboard focus indicator on interactive summary cards and
  allow headings/actions to wrap rather than clipping them.
