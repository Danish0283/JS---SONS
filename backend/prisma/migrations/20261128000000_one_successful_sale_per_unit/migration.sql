-- Prevent concurrent or subsequent successful SELL scans for the same unit.
CREATE UNIQUE INDEX "ScanLog_unique_successful_sale_per_unit"
ON "ScanLog"("unitId")
WHERE "action" = 'SELL' AND "success" = true;
