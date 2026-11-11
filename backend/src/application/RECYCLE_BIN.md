# Recycle Bin

Reference-data lifecycle for users, branches and bank accounts.

The Users, Bank Accounts and Branch Monitoring pages expose a shared recycle-bin
modal. Deactivation remains the normal removal operation: the original ID and
all related records remain unchanged. Active selectors still exclude inactive
records. Restore only changes status, never balances, ledger or transactions.

## Permissions and APIs

| Resource | Inactive list | Restore | Permanent delete | Roles |
| --- | --- | --- | --- | --- |
| Users | `GET /users?isActive=false` | `PATCH /users/:id` with `isActive: true` | `DELETE /users/:id` | ADMIN |
| Branches | `GET /branches/trash` | `PATCH /branches/:id/restore` | `DELETE /branches/:id` | ADMIN |
| Bank accounts | `GET /bank/accounts/trash` | `PATCH /bank/accounts/:id/restore` | `DELETE /bank/accounts/:id` | ADMIN, MANAGER |

All routes require authentication. Existing roles and deactivation permissions
are unchanged. Trash UI does not expose restore/delete controls to Staff or Auditor.

## Permanent Deletion

- Requires an inactive record and an explicit UI confirmation.
- Bank accounts must have zero current and available balances. Database foreign
  keys reject accounts referenced by transactions, movements, statements, etc.
- Head office cannot be deleted. Branches with login history cannot be deleted.
  Provisioned fund accounts are removed only if unused; existing ledger, count
  or transfer references reject deletion. All work rolls back if a dependency exists.
- Administrator/current-user accounts cannot be deleted. Users with login or
  session history cannot be deleted. User and employee removal is transactional;
  business references prevent deletion. No ledger/history rows are deleted.
- Delete errors caused by references return a conflict instead of a generic 500.
- Deleted unused records cannot be restored. Used records remain inactive and
  recoverable, preserving their identifiers and history.

Restore bank accounts/users only after their owning branch is active. Restoring
a branch does not automatically activate its users or bank accounts.

No database migration or data purge is required. Tests use mocked repositories;
no production records are deleted during verification.
