-- Cancellation preserves the original sheet, Journal rows and Final evidence.
ALTER TYPE reconciliation_status ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE reconciliation_runs
  ADD COLUMN cancelled_at TIMESTAMPTZ(6),
  ADD COLUMN cancelled_by_user_id UUID,
  ADD COLUMN cancellation_reason VARCHAR(500),
  ADD CONSTRAINT reconciliation_runs_cancelled_by_fkey
    FOREIGN KEY (cancelled_by_user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  ADD CONSTRAINT reconciliation_runs_cancellation_metadata CHECK (
    (status::text <> 'CANCELLED' AND cancelled_at IS NULL AND cancelled_by_user_id IS NULL AND cancellation_reason IS NULL)
    OR (status::text = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_by_user_id IS NOT NULL
        AND cancellation_reason IS NOT NULL AND LENGTH(BTRIM(cancellation_reason)) > 0
        AND stage = 'BRANCH' AND scope = 'BRANCH' AND posted_at IS NULL)
  );
