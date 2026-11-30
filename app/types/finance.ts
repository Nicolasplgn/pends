import type { getFinanceOverview, getFinanceSnapshot, getRecurringTasks, getTodayOverview } from "../actions";

export type RecurringTaskData = Awaited<ReturnType<typeof getRecurringTasks>>[number];

export type FinanceOverview = Awaited<ReturnType<typeof getFinanceOverview>>;
export type FinanceTx = FinanceOverview["transactions"][number];
export type FinanceRecurring = FinanceOverview["recurring"][number];
export type FinanceInstallmentGroup = FinanceOverview["installments"][number];
export type FinanceModuleSlice = FinanceOverview["byModule"][number];
export type FinanceProjectionMonth = FinanceOverview["projection"][number];
export type FinanceSummary = FinanceOverview["summary"];
export type FinanceSnapshot = Awaited<ReturnType<typeof getFinanceSnapshot>>;
export type TodayOverview = Awaited<ReturnType<typeof getTodayOverview>>;

export type TxType = "INCOME" | "EXPENSE";
export type PayMethod = "PIX" | "BOLETO" | "CREDIT_CARD" | "DEBIT" | "TRANSFER" | "CASH";

export const PAY_METHOD_LABEL: Record<string, string> = {
  PIX: "Pix",
  BOLETO: "Boleto",
  CREDIT_CARD: "Cartão",
  DEBIT: "Débito",
  TRANSFER: "Transferência",
  CASH: "Dinheiro",
};

/** Como o dinheiro sai (saída) e como ele entra (entrada). Cartão e débito só existem na saída. */
export const METODOS_SAIDA: PayMethod[] = ["PIX", "BOLETO", "CREDIT_CARD", "DEBIT", "TRANSFER", "CASH"];
export const METODOS_ENTRADA: PayMethod[] = ["PIX", "TRANSFER", "CASH", "BOLETO"];
export const metodosDoTipo = (type: TxType) => (type === "INCOME" ? METODOS_ENTRADA : METODOS_SAIDA);
