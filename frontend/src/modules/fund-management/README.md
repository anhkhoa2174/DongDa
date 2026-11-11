# Fund Movement History

Both central and branch funds reuse `FundMovementHistory`.

- The overview shows one clickable card per task, with currency-specific inflow
  and outflow totals, voucher numbers, time and statuses.
- Selecting a card opens a read-only modal containing only that task's rows.
- Search and source filters select whole tasks; they never discard one side of
  a task when calculating its displayed totals. Lists and tables are paginated.
- Amounts retain their original currency and are not converted or netted.
  Statuses remain visible, including pending and cancelled documents; displayed
  amounts describe the documents, not a replacement for the posted fund balance.

`GET /fund/movement-history` supplies `taskNo` alongside existing row fields.
The backend groups known voucher formats (multi-currency receipts/payments,
FX conversions, internal bank transfers, debt batches and fund transfers).
Advance refunds use their original advance references and stored batch result
IDs. Older refunds without a persisted batch result remain separate refunds.
Branch authorization continues to apply to returned rows; references used for
grouping do not expose other branches' amounts.

The existing recent-history limits still apply (200 records from each source,
then 300 combined rows). This view is not a full ledger export or an exhaustive
statement, and tasks at the history cutoff may not contain all older rows.
No balance, posting, settlement or permission mutation is performed by this UI.
