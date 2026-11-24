# Company-Wide Final Reconciliation

Fund reconciliation (`GET /reconciliation/fund`) also returns the recorded
`denominations` (denomination, quantity, amount) for USD/VND cash-count lines.
The sheet popup expands those currencies to show positive bill counts and
recorded subtotals. Legacy sheets without denomination records are explicitly
marked as unavailable; no quantities are inferred from fund balances. Other
currencies remain aggregate quantities. This is read-only historical count data.

Final WU/MG uses the selected branch runs as Journal sources only. It compares
their rows against all COMPLETED transactions in the operator's company for
the same date range, provider and Paid Currency. This includes head office and
branches without a selected/uploaded branch run, including inactive branches'
historical transactions. Unselected branch runs remain in the submission queue.
Each selected branch run is still consumed once; re-running requires new runs.

Journal uploaded at BH can match a transaction created at DN even when only
BH's run is selected. Transaction debt remains owned by DN. Transactions absent
from the selected Journal sources remain visible as MISSING_IN_JOURNAL; missing
branch submissions do not block Final.

## Previously Confirmed Transactions

- An ACTIVE RECONCILED/SETTLED debt must point to a posted COMPANY/FINAL run with
  MATCHED evidence for the same transaction, reference, Paid Currency and amount.
- If the current upload omits that reference, Final keeps it MATCHED and stores
  `previous_match_run_id`. The UI labels it as previously matched and shows its
  original branch and current debt status.
- Reuploading a matching reference counts once. Reuploading wrong amounts,
  currencies or duplicate references still produces the corresponding warnings.
- Confirmed historical amounts contribute to Final's `journalTotal` (uploaded
  Journal plus previously confirmed amounts). They do NOT create journal_rows
  or increase the new journal batch's uploaded amount/count.
- Final revalidates transaction data under transaction/debt locks before posting.
  Only matching PENDING debts become RECONCILED. RECONCILED/SETTLED debts are
  never reopened, counted as new debts, re-posted or moved to another Final.

Branch-stage reconciliation remains branch-scoped and never inherits matches.
Both branch and Final results explain when a missing reference exists in the
same scope under a different Paid Currency. These rows remain unmatched; the
diagnostic does not change the transaction, debt currency or Journal input.
Selecting Journal sources and reading company transactions are both restricted
to the authenticated operator's company. No system-wide fallback is used if the
operator's company cannot be determined.

## Deployment

Apply migration `20261114100000_company_final_reconciliation_history` before
running the updated backend, then regenerate Prisma Client/build as usual.
The migration adds provenance only; it does not reconcile, settle, backfill or
otherwise change existing debt states or historical run results. Verify with a
new branch run/Final after deployment; previous results remain immutable.
