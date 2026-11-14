ALTER TABLE "reconciliation_items"
  ADD COLUMN "previous_match_run_id" UUID;

ALTER TABLE "reconciliation_items"
  ADD CONSTRAINT "reconciliation_items_previous_match_run_id_fkey"
  FOREIGN KEY ("previous_match_run_id") REFERENCES "reconciliation_runs"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX "idx_reconciliation_items_previous_match_run"
  ON "reconciliation_items"("previous_match_run_id");
