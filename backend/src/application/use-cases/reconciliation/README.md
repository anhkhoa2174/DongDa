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

### Cancel And Reconcile Again

`POST /reconciliation/branch-runs/:id/cancel` accepts `{ "reason": "..." }`
(trimmed, required, at most 500 characters). STAFF can cancel only within their
own branch; ADMIN/MANAGER can cancel within their company; AUDITOR is read-only.
Only WU/MG BRANCH sheets without a Final consumer or financial posting qualify.
Legacy pending-upload records (`PEND-*`) are not branch reconciliation sheets.

Cancellation sets `CANCELLED`, `cancelled_at`, `cancelled_by_user_id`, and
`cancellation_reason`, retaining all rows, submission dates and original results.
It atomically appends an audit record and notifies the branch and GĐ/KTTH. It
never modifies transactions, ledger, fund balances or debt states. A repeated
cancellation returns the original result without replacing metadata or sending
another notification. Consumed/posted sheets return HTTP 409, even if Final had
unmatched rows. They remain immutable; another cycle uses a new branch sheet.

Cancellation, branch submission and Final consumption acquire the same
provider/currency advisory lock. Cancellation then locks and rechecks the sheet;
Final rechecks source eligibility under its lock before writing. Cancelled
sheets cannot be submitted, block overlapping replacement periods, or be used
by a stale Final selection. Failed operations propagate out of the transaction.

On the WU/MG page, open a branch sheet's details and choose **Hủy và đối chiếu
lại**, then enter a reason. STAFF get the original uploaded Journal rows, date
range and currency loaded into their form for review and resubmission (including
empty or duplicate rows; system-only/carried matches are never synthesized).
GĐ/KTTH cancellation frees the queue and notifies the branch to submit again;
it does not grant them the STAFF-only branch-run workflow. Cancelled sheets
remain visible in branch history. API summaries expose `canCancel` and the
cancellation metadata so consumed sheets have no cancellation action.

Apply migration `20261130120000_cancel_branch_reconciliation` and regenerate
Prisma Client before starting the updated backend. It adds an enum value,
nullable cancellation metadata and constraints; no existing rows or financial
states are rewritten. Deploy the matching frontend to expose the action.

### Monetary Checks

WU/MG money comparisons and totals use exact two-decimal minor units (`BigInt`)
internally; the public numeric success response is unchanged. Invalid precision,
nonfinite amounts and amounts/totals that cannot round-trip safely through the
numeric API return `400 RECONCILIATION_INVALID_AMOUNT`, never silent rounding.
A one-cent difference is always `AMOUNT_VARIANCE`, not a concurrency error.

Before posting, Final separately validates the MATCHED result invariant and
compares the locked transaction against the system snapshot. Real changes return
HTTP 409 with `code: RECONCILIATION_TRANSACTION_CHANGED`, `message`, and
`conflicts: [{ transactionId, reference, changes: [{ field, before, current }] }]`.
Fields are status, provider, reference, paidCurrency and amount. Monetary values
in conflicts are decimal strings (or the invalid stored value); absent fields
are null. Inconsistent MATCHED results return `RECONCILIATION_RESULT_INVALID`.
Neither failure posts debts or consumes Journal sources: the existing Prisma
transaction rolls back. The frontend displays structured conflicts in a paginated
modal and retains selected runs; older error responses retain their message fallback.
There is no automatic mutation retry. No migration or backfill is needed for
these money/error changes.

Apply migration `20261114100000_company_final_reconciliation_history` before
running the updated backend, then regenerate Prisma Client/build as usual.
The migration adds provenance only; it does not reconcile, settle, backfill or
otherwise change existing debt states or historical run results. Verify with a
new branch run/Final after deployment; previous results remain immutable.
