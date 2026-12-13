-- Espelho da ficha do MealControl no preparo
ALTER TABLE "PreparoAlimento"
  ADD COLUMN IF NOT EXISTS "mcCategoria" TEXT,
  ADD COLUMN IF NOT EXISTS "mcCustoKg"   DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "mcFichaOk"   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mcSyncAt"    TIMESTAMP(3);

-- Ligação do cliente com a ficha do CRM
ALTER TABLE "Cliente"
  ADD COLUMN IF NOT EXISTS "crmLeadId"    TEXT,
  ADD COLUMN IF NOT EXISTS "crmLeadUrl"   TEXT,
  ADD COLUMN IF NOT EXISTS "crmVia"       TEXT,
  ADD COLUMN IF NOT EXISTS "crmCheckedAt" TIMESTAMP(3);
