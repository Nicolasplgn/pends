-- AlterTable
ALTER TABLE "RecurringTask" ADD COLUMN     "autoLaunch" BOOLEAN NOT NULL DEFAULT false;

-- As contas fixas no cartão já entravam sozinhas no dia: continuam automáticas
UPDATE "RecurringTask" SET "autoLaunch" = true
WHERE "kind" = 'FINANCE' AND "paymentMethod" = 'CREDIT_CARD' AND "creditCardId" IS NOT NULL;
