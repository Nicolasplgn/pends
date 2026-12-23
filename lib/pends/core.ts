// lib/pends/core.ts
// Camada de dados do Pends, SEM autenticação e SEM "use server".
// Quem chama é responsável por checar o acesso:
//  - app/actions.ts → requireAuth() (cookie de sessão)
//  - app/api/mcp    → token OAuth (lib/oauth.ts)
// Nunca transforme este arquivo em "use server": exportaria tudo sem login.

import { createHash, randomUUID } from "crypto";
import { prisma } from "../prisma";
import { invoiceDueDate, invoiceFor, parseMonthKey, shiftMonthKey } from "../invoice";
import { afterStageChange } from "./clickup-sync";
import { MAX_PARCELAS } from "./limits";

export const CURRENT_USER = "Nicolas";

// Datas do app: aceita AAAA-MM-DD ou DD/MM/AAAA. Anos fora de ANO_MIN..ANO_MAX são lixo e caem em 2026.
// (ANO_MAX cobre parcelamentos longos: financiamento de 35 anos termina depois de 2060.)
export const ANO_MIN = 2020;
export const ANO_MAX = 2100;

export function parseLocalDateToMidday(dateStr?: string | null): Date {
  if (!dateStr || !dateStr.trim()) return new Date();
  const clean = dateStr.trim();
  let year: number, month: number, day: number;

  if (clean.includes("-")) {
    const parts = clean.split("-").map(Number);
    if (parts[0] > 1000) {
      [year, month, day] = parts;
    } else {
      [day, month, year] = parts;
    }
  } else if (clean.includes("/")) {
    const parts = clean.split("/").map(Number);
    if (parts[0] > 1000) {
      [year, month, day] = parts;
    } else {
      [day, month, year] = parts;
    }
  } else {
    const d = new Date(clean);
    d.setUTCHours(12, 0, 0, 0);
    return d;
  }

  if (year > ANO_MAX || year < ANO_MIN) {
    year = 2026;
  }

  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

/** Igual ao parseLocalDateToMidday, mas vazio vira null (pendência "sem prazo"). */
export function parseOptionalDate(dateStr?: string | null): Date | null {
  if (!dateStr || !dateStr.trim()) return null;
  return parseLocalDateToMidday(dateStr);
}

export type TxType = "INCOME" | "EXPENSE";

export type PayMethod = "PIX" | "BOLETO" | "CREDIT_CARD" | "DEBIT" | "TRANSFER" | "CASH";

const FORMAS_ENTRADA = ["PIX", "TRANSFER", "CASH", "BOLETO"];
const FORMAS_SAIDA = ["PIX", "BOLETO", "CREDIT_CARD", "DEBIT", "TRANSFER", "CASH"];

/** Entrada não entra no cartão nem no débito; valida a forma conforme o tipo. */
export function validarForma(type: string, paymentMethod: string) {
  const ok = type === "INCOME" ? FORMAS_ENTRADA : FORMAS_SAIDA;
  if (!ok.includes(paymentMethod)) {
    throw new Error(
      type === "INCOME"
        ? "Entrada é recebida por Pix, transferência, dinheiro ou boleto (cartão e débito são só para saídas)."
        : "Forma de pagamento inválida."
    );
  }
}

export type TxScope = "one" | "future" | "all";

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function safeYearMonth(year?: number, month?: number) {
  const now = new Date();
  const y = year && year >= ANO_MIN && year <= ANO_MAX ? year : now.getFullYear();
  const m = month !== undefined && !isNaN(month) && month >= 0 && month <= 11 ? month : now.getMonth();
  return { year: y, month: m };
}

export function monthRange(year: number, month: number) {
  return {
    start: new Date(Date.UTC(year, month, 1, 0, 0, 0)),
    end: new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999)),
  };
}

/** Hoje (data local do servidor) cravado ao meio-dia UTC, igual às datas gravadas. */
export function todayMidday() {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), 12, 0, 0));
}

export function stripInstallmentSuffix(desc: string) {
  return desc.replace(/\s*\(\d+\/\d+\)\s*$/, "").trim();
}

export const txInclude = {
  card: {
    select: {
      id: true,
      title: true,
      completed: true,
      column: { select: { title: true, isDone: true } },
    },
  },
  recurringTask: { select: { id: true, title: true } },
} as const;

/** Ocorrência da rotina no período atual (mês ou semana) e o intervalo desse período. */
export function routineOccurrence(r: { frequency: string; dueDay: number | null; weekday: number | null }, today: Date) {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  if (r.frequency === "WEEKLY") {
    const weekStart = new Date(Date.UTC(y, m, today.getUTCDate() - today.getUTCDay(), 0, 0, 0));
    const date = new Date(weekStart.getTime() + (r.weekday ?? 1) * 86400000 + 12 * 3600000);
    return { date, start: weekStart, end: new Date(weekStart.getTime() + 7 * 86400000 - 1) };
  }
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const date = new Date(Date.UTC(y, m, Math.min(r.dueDay || 1, lastDay), 12));
  return { date, start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999)) };
}

/** Id fixo por rotina + período: o Arquivo não guarda `recurringTaskId`, só o id do card. */
export function routineCardId(routineId: string, periodStart: Date) {
  const h = createHash("sha256").update(`${routineId}:${periodStart.toISOString().slice(0, 10)}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Cria (uma vez por período) o card de cada rotina ativa. Idempotente. */
export async function spawnDueRoutines() {
  const routines = await prisma.recurringTask.findMany({ where: { kind: "TASK", active: true } });
  if (routines.length === 0) return 0;

  const today = todayMidday();
  const firstCol = await prisma.column.findFirst({ where: { isDone: false }, orderBy: { order: "asc" } });
  if (!firstCol) return 0;

  let created = 0;
  for (const r of routines) {
    const occ = routineOccurrence(r, today);
    // Não cria ocorrência que venceu antes de a rotina existir
    const createdDay = Date.UTC(r.createdAt.getUTCFullYear(), r.createdAt.getUTCMonth(), r.createdAt.getUTCDate(), 12);
    if (occ.date.getTime() < createdDay) continue;

    const id = routineCardId(r.id, occ.start);
    const period = { gte: occ.start, lte: occ.end };
    const exists =
      (await prisma.card.findFirst({
        where: { OR: [{ id }, { recurringTaskId: r.id, dueDate: period }] },
        select: { id: true },
      })) ??
      // Concluído e arquivado sai do quadro, mas conta como feito (por título: cards antigos têm id aleatório)
      (await prisma.cardArchive.findFirst({
        where: { OR: [{ id }, { title: r.title, dueDate: period }] },
        select: { id: true },
      }));
    if (exists) continue;

    const count = await prisma.card.count({ where: { columnId: firstCol.id } });
    try {
      await prisma.card.create({
        data: {
          id,
          title: r.title,
          columnId: firstCol.id,
          moduleId: r.moduleId,
          priority: r.priority || "Normal",
          dueDate: occ.date,
          order: count,
          recurringTaskId: r.id,
          description: `Rotina ${r.frequency === "WEEKLY" ? "semanal" : "mensal"} gerada automaticamente.`,
          history: { create: { action: "Sistema", details: "Gerada pela rotina recorrente", user: CURRENT_USER } },
        },
      });
    } catch (e) {
      // Duas cargas ao mesmo tempo: a outra já criou o card deste período
      if ((e as { code?: string }).code === "P2002") continue;
      throw e;
    }
    created++;
  }
  return created;
}

export interface TransactionInput {
  description: string;
  amount: number;
  type: TxType;
  category: string;
  paymentMethod: PayMethod;
  dueDate: string;
  notes?: string | null;
  paid?: boolean;
  cardId?: string | null;
  /** Cartão de crédito: com ele, `dueDate` é a DATA DA COMPRA e o vencimento sai da fatura */
  creditCardId?: string | null;
  /** Fatura escolhida à mão ("2026-12"). Vazio = calcula pela data da compra */
  invoiceMonth?: string | null;
}

export type CardCycleRow = { id: string; closingDay: number; dueDay: number };

/** Fatura de uma parcela: a escolhida à mão (andando `k` meses) ou a calculada pela data. */
export function placeOnInvoice(card: CardCycleRow, purchase: Date, k: number, chosen?: string | null) {
  if (chosen && /^\d{4}-\d{2}$/.test(chosen)) {
    const key = shiftMonthKey(chosen, k);
    return { invoiceMonth: key, dueDate: invoiceDueDate(card, key) };
  }
  return invoiceFor(card, purchase, k);
}

/** Cartão da compra (só se a forma for cartão e o cartão existir). */
export async function cardFor(data: { paymentMethod: string; creditCardId?: string | null }) {
  if (data.paymentMethod !== "CREDIT_CARD" || !data.creditCardId) return null;
  return prisma.creditCard.findUnique({ where: { id: data.creditCardId } });
}

/** Pagou a conta → conclui o card ligado (move para a etapa final). */
export async function completeLinkedCard(cardId: string) {
  const card = await prisma.card.findUnique({ where: { id: cardId }, include: { column: true } });
  if (!card || card.completed) return;
  const doneCol = await prisma.column.findFirst({ where: { isDone: true }, orderBy: { order: "asc" } });
  await prisma.card.update({
    where: { id: cardId },
    data: {
      completed: true,
      completedAt: new Date(),
      ...(doneCol ? { columnId: doneCol.id } : {}),
      history: { create: { action: "Conclusão", details: "Concluída automaticamente: lançamento pago no financeiro", user: CURRENT_USER } },
    },
  });
}

/** Concluiu o card → marca como pagos os lançamentos ligados a ele. */
export async function payLinkedTransactions(cardId: string) {
  await prisma.transaction.updateMany({
    where: { cardId, paid: false },
    data: { paid: true, paidAt: new Date() },
  });
}

export async function getModulesCore() {
  let modules = await prisma.module.findMany({ orderBy: { createdAt: "asc" } });

  if (modules.length === 0) {
    const defaultModules = [
      { title: "Trabalho", color: "#3B82F6" },
      { title: "Contas de Casa", color: "#10B981" },
      { title: "Faculdade", color: "#8B5CF6" },
      { title: "Geral / Pessoal", color: "#F59E0B" }
    ];

    for (const mod of defaultModules) {
      await prisma.module.create({ data: mod });
    }
    modules = await prisma.module.findMany({ orderBy: { createdAt: "asc" } });
  }

  return modules;
}

export async function createCardCore(
  columnId: string, 
  title: string, 
  moduleId: string, 
  priority: string, 
  description: string,
  dueDate?: string,
  projectId?: string | null
) {
  const count = await prisma.card.count({ where: { columnId } });
  const col = await prisma.column.findUnique({ where: { id: columnId } });
  const isCompleted = col?.isDone ?? false;

  await prisma.card.create({
    data: {
      title,
      columnId,
      priority,
      moduleId: moduleId ? moduleId : null,
      description,
      dueDate: parseOptionalDate(dueDate),
      projectId: projectId || null,
      order: count,
      completed: isCompleted,
      completedAt: isCompleted ? new Date() : null,
      history: {
        create: {
          action: "Criação",
          details: `Pendência cadastrada`,
          user: CURRENT_USER
        }
      }
    }
  });
}

export async function toggleCardCompletionCore(cardId: string) {
  const card = await prisma.card.findUnique({ where: { id: cardId }, include: { column: true } });
  if (!card) return;

  const nextState = !card.completed;
  let targetColumnId = card.columnId;

  if (nextState) {
    const doneCol = await prisma.column.findFirst({ where: { isDone: true }, orderBy: { order: "asc" } });
    if (doneCol) targetColumnId = doneCol.id;
  } else {
    if (card.column.isDone) {
      const firstCol = await prisma.column.findFirst({ orderBy: { order: "asc" } });
      if (firstCol) targetColumnId = firstCol.id;
    }
  }

  await prisma.card.update({
    where: { id: cardId },
    data: {
      completed: nextState,
      completedAt: nextState ? new Date() : null,
      columnId: targetColumnId,
      history: {
        create: {
          action: nextState ? "Conclusão" : "Reabertura",
          details: nextState ? "Marcou como concluída" : "Reabriu a pendência",
          user: CURRENT_USER
        }
      }
    }
  });
  if (nextState) await payLinkedTransactions(cardId);
}

export async function updateCardDetailsCore(
  id: string, 
  title: string, 
  description: string, 
  priority: string,
  dueDate: string,
  moduleId: string
) {
  await prisma.card.update({
    where: { id },
    data: {
      title,
      description,
      priority,
      dueDate: parseOptionalDate(dueDate),
      moduleId: moduleId ? moduleId : null
    }
  });
}

export async function createTransactionCore(
  data: TransactionInput & {
    isInstallment?: boolean;
    installmentsCount?: number;
    startInstallment?: number;
    /** "PARCEL": valor digitado é de cada parcela · "TOTAL": valor total dividido */
    amountMode?: "PARCEL" | "TOTAL";
  }
) {
  const description = data.description.trim();
  if (!description) throw new Error("Descrição obrigatória.");
  validarForma(data.type, data.paymentMethod);
  if (!(data.amount > 0)) throw new Error("Valor precisa ser maior que zero.");

  const parsedDate = parseLocalDateToMidday(data.dueDate);
  const total = Math.floor(data.installmentsCount || 1);
  if (data.isInstallment && total > MAX_PARCELAS) throw new Error(`Máximo de ${MAX_PARCELAS} parcelas.`);
  const card = await cardFor(data);
  // Com cartão: a data digitada é a da compra; o vencimento é o da fatura em que cai
  const cardFields = (k: number) => {
    if (!card) return {};
    const inv = placeOnInvoice(card, parsedDate, k, data.invoiceMonth);
    return { creditCardId: card.id, purchaseDate: parsedDate, invoiceMonth: inv.invoiceMonth, dueDate: inv.dueDate };
  };
  const firstDue = card ? placeOnInvoice(card, parsedDate, 0, data.invoiceMonth).dueDate : parsedDate;

  if (data.isInstallment && total > 1) {
    const installmentId = randomUUID();
    const current = Math.min(Math.max(Math.floor(data.startInstallment || 1), 1), total);

    // Valor de cada parcela (centavos de ajuste vão para a última)
    let parcel = round2(data.amount);
    let lastParcel = parcel;
    if (data.amountMode === "TOTAL") {
      parcel = Math.floor((data.amount / total) * 100) / 100;
      lastParcel = round2(data.amount - parcel * (total - 1));
    }

    const records = [];
    for (let i = current; i <= total; i++) {
      const d = new Date(parsedDate);
      const targetMonth = d.getUTCMonth() + (i - current);
      const day = d.getUTCDate();
      const lastDayOfTarget = new Date(Date.UTC(d.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
      const due = new Date(Date.UTC(d.getUTCFullYear(), targetMonth, Math.min(day, lastDayOfTarget), 12));

      records.push({
        description: `${description} (${i}/${total})`,
        amount: i === total ? lastParcel : parcel,
        type: data.type,
        category: data.category,
        paymentMethod: data.paymentMethod,
        dueDate: due,
        notes: data.notes || null,
        paid: i === current ? Boolean(data.paid) : false,
        paidAt: i === current && data.paid ? new Date() : null,
        isInstallment: true,
        installmentCurrent: i,
        installmentTotal: total,
        installmentId,
        ...cardFields(i - current),
      });
    }
    await prisma.transaction.createMany({ data: records });
  } else {
    await prisma.transaction.create({
      data: {
        description,
        amount: round2(data.amount),
        type: data.type,
        category: data.category,
        paymentMethod: data.paymentMethod,
        dueDate: parsedDate,
        notes: data.notes || null,
        paid: Boolean(data.paid),
        paidAt: data.paid ? new Date() : null,
        cardId: data.cardId || null,
        ...cardFields(0),
      },
    });
  }
  return { success: true, year: firstDue.getUTCFullYear(), month: firstDue.getUTCMonth() };
}

/**
 * Tudo que pede atenção, num lugar só: contas a pagar, entradas a receber e
 * pendências com prazo — atrasadas, de hoje e dos próximos dias — e o resumo do mês.
 */
export async function getTodayOverviewCore() {
  await spawnDueRoutines();

  const today = todayMidday();
  const in30 = new Date(today.getTime() + 30 * 86400000);
  const in14 = new Date(today.getTime() + 14 * 86400000);
  const { start, end } = monthRange(today.getUTCFullYear(), today.getUTCMonth());

  const [bills, incomes, cards, monthTxs] = await Promise.all([
    prisma.transaction.findMany({
      where: { type: { not: "INCOME" }, paid: false, dueDate: { lte: in30 } },
      include: txInclude,
      orderBy: { dueDate: "asc" },
      take: 200,
    }),
    prisma.transaction.findMany({
      where: { type: "INCOME", paid: false, dueDate: { lte: in30 } },
      include: txInclude,
      orderBy: { dueDate: "asc" },
      take: 100,
    }),
    prisma.card.findMany({
      where: { completed: false, column: { isDone: false }, dueDate: { not: null, lte: in14 } },
      include: { module: true, project: true, column: { select: { title: true } } },
      orderBy: [{ dueDate: "asc" }, { order: "asc" }],
      take: 200,
    }),
    prisma.transaction.findMany({
      where: { dueDate: { gte: start, lte: end } },
      select: { amount: true, type: true, paid: true },
    }),
  ]);

  let income = 0, incomeReceived = 0, expense = 0, expensePaid = 0;
  for (const t of monthTxs) {
    if (t.type === "INCOME") {
      income += t.amount;
      if (t.paid) incomeReceived += t.amount;
    } else {
      expense += t.amount;
      if (t.paid) expensePaid += t.amount;
    }
  }

  return {
    today,
    bills,
    incomes,
    cards,
    month: {
      year: today.getUTCFullYear(),
      month: today.getUTCMonth(),
      income: round2(income),
      incomeReceived: round2(incomeReceived),
      expense: round2(expense),
      expensePaid: round2(expensePaid),
      balance: round2(income - expense),
    },
  };
}

/**
 * O que ocupa o limite do cartão: tudo em aberto, menos cobranças de contas fixas
 * (assinaturas) que ainda não caíram — essas só entram no limite no dia da cobrança.
 */
export function cardLimitWhere(today: Date) {
  return {
    paid: false,
    OR: [{ recurringTaskId: null }, { purchaseDate: null }, { purchaseDate: { lte: today } }],
  };
}

// ---------- CONTAS FIXAS DO FINANCEIRO ----------
// O "mês" de uma conta fixa é quando o dinheiro sai: nas comuns, o vencimento;
// no cartão, a FATURA (a cobrança acontece antes, no ciclo anterior).

type CardCycleWithId = { id: string; closingDay: number; dueDay: number };

type RecurringForLaunch = {
  id: string;
  title: string;
  amount: number | null;
  dueDay: number | null;
  type: string;
  paymentMethod: string;
  creditCardId: string | null;
  creditCard: CardCycleWithId | null;
  module: { title: string } | null;
};

type TxForMatch = { recurringTaskId: string | null; description: string; dueDate: Date; purchaseDate: Date | null };

const monthIdx = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** Dia da conta fixa num mês (meio-dia UTC), respeitando meses curtos. */
export function recurringDateIn(dueDay: number | null, year: number, month: number) {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(dueDay || 10, last), 12));
}

/** Dia da cobrança no cartão que cai na fatura de (year, month). */
export function chargeDateForInvoice(card: { closingDay: number; dueDay: number }, dueDay: number | null, year: number, month: number) {
  const target = year * 12 + month;
  let idx = target - 1; // em geral a cobrança é no mês anterior ao da fatura
  for (let i = 0; i < 4; i++) {
    const date = recurringDateIn(dueDay, Math.floor(idx / 12), idx % 12);
    const inv = parseMonthKey(invoiceFor(card, date).invoiceMonth);
    const diff = inv.year * 12 + inv.month - target;
    if (diff === 0) return date;
    idx -= diff;
  }
  return recurringDateIn(dueDay, Math.floor((target - 1) / 12), (target - 1) % 12);
}

/** Data em que a conta fixa "acontece" para o mês: cobrança no cartão ou vencimento. */
export function recurringEventDate(r: { dueDay: number | null; creditCardId: string | null; creditCard: { closingDay: number; dueDay: number } | null }, year: number, month: number) {
  return r.creditCardId && r.creditCard
    ? chargeDateForInvoice(r.creditCard, r.dueDay, year, month)
    : recurringDateIn(r.dueDay, year, month);
}

/**
 * O lançamento de uma conta fixa num mês (ou null).
 * Cartão: a cobrança que está na fatura que vence no mês.
 * Demais: vencimento no mês, ou um lançamento avulso com o mesmo nome.
 */
export function findRecurringLaunch<T extends TxForMatch>(
  r: { id: string; title: string; creditCardId: string | null },
  txs: T[],
  year: number,
  month: number
): T | null {
  const { start, end } = monthRange(year, month);
  const inMonth = (d: Date) => d >= start && d <= end;
  const own = txs.find((t) => t.recurringTaskId === r.id && inMonth(t.dueDate));
  if (own || r.creditCardId) return own ?? null;
  const name = r.title.trim().toLowerCase();
  return txs.find((t) => !t.recurringTaskId && inMonth(t.dueDate) && t.description.trim().toLowerCase() === name) ?? null;
}

/** Lançamentos que podem ser de contas fixas num mês (para usar com findRecurringLaunch). */
export function recurringLaunchesIn(year: number, month: number, ids?: string[]) {
  const { start, end } = monthRange(year, month);
  return prisma.transaction.findMany({
    where: {
      dueDate: { gte: start, lte: end },
      OR: [{ recurringTaskId: ids ? { in: ids } : { not: null } }, { recurringTaskId: null }],
    },
    select: { id: true, paid: true, amount: true, recurringTaskId: true, description: true, dueDate: true, purchaseDate: true },
  });
}

/**
 * Cria o lançamento de cada conta fixa na data indicada (cobrança no cartão ou vencimento),
 * a menos que já exista. No cartão não repete a cobrança do mesmo mês nem a da mesma fatura.
 */
async function launchRecurringIn(items: { r: RecurringForLaunch; date: Date }[]) {
  const todo = items.filter((i) => i.r.amount);
  if (todo.length === 0) return 0;
  const times = todo.map((i) => i.date.getTime());
  const existing = await prisma.transaction.findMany({
    where: {
      OR: [
        { recurringTaskId: { in: todo.map((i) => i.r.id) } },
        { recurringTaskId: null, dueDate: { gte: new Date(Math.min(...times) - 40 * 86400000), lte: new Date(Math.max(...times) + 40 * 86400000) } },
      ],
    },
    select: { recurringTaskId: true, description: true, dueDate: true, purchaseDate: true },
  });

  const data = [];
  for (const { r, date } of todo) {
    const base = {
      description: r.title,
      amount: round2(r.amount || 0),
      type: r.type === "INCOME" ? "INCOME" : "EXPENSE",
      category: r.module?.title || "Geral",
      paid: false,
      recurringTaskId: r.id,
    };
    if (r.creditCardId && r.creditCard) {
      const { invoiceMonth, dueDate } = invoiceFor(r.creditCard, date);
      const dup = existing.some(
        (t) =>
          t.recurringTaskId === r.id &&
          ((t.purchaseDate && monthIdx(t.purchaseDate) === monthIdx(date)) || monthIdx(t.dueDate) === monthIdx(dueDate))
      );
      if (dup) continue;
      data.push({ ...base, paymentMethod: "CREDIT_CARD", dueDate, creditCardId: r.creditCard.id, purchaseDate: date, invoiceMonth });
    } else {
      if (findRecurringLaunch(r, existing, date.getUTCFullYear(), date.getUTCMonth())) continue;
      data.push({ ...base, paymentMethod: r.paymentMethod || "BOLETO", dueDate: date });
    }
  }
  if (data.length) await prisma.transaction.createMany({ data });
  return data.length;
}

const recurringLaunchInclude = { creditCard: true, module: { select: { title: true } } } as const;

/**
 * Lança as contas fixas no mês escolhido (todas as ativas ou só as indicadas). Idempotente.
 * No cartão, "mês" = fatura: lança a cobrança que cai na fatura desse mês.
 */
export async function launchRecurringForMonthCore(year: number, month: number, onlyIds?: string[]) {
  const recs = await prisma.recurringTask.findMany({
    where: {
      kind: "FINANCE",
      amount: { gt: 0 },
      ...(onlyIds && onlyIds.length ? { id: { in: onlyIds } } : { active: true }),
    },
    include: recurringLaunchInclude,
  });
  return launchRecurringIn(recs.map((r) => ({ r, date: recurringEventDate(r, year, month) })));
}

/**
 * Contas fixas automáticas: quando chega o dia, lança sozinha
 * (no cartão, a cobrança do dia, na fatura em que ela cai). Idempotente.
 * Roda ao abrir o app e no cron diário.
 */
export async function spawnDueRecurring(today: Date = todayMidday()) {
  const recs = await prisma.recurringTask.findMany({
    where: { kind: "FINANCE", active: true, autoLaunch: true, amount: { gt: 0 } },
    include: recurringLaunchInclude,
  });
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const due = recs
    .map((r) => ({ r, date: recurringDateIn(r.dueDay, y, m) }))
    .filter(({ r, date }) => {
      if (date.getTime() > today.getTime()) return false; // ainda não chegou o dia
      // Não lança um dia anterior à conta existir
      const createdDay = Date.UTC(r.createdAt.getUTCFullYear(), r.createdAt.getUTCMonth(), r.createdAt.getUTCDate(), 12);
      return date.getTime() >= createdDay;
    });
  return launchRecurringIn(due);
}

/**
 * Move a pendência para outra etapa (mesma regra do quadro): vai para o fim da etapa,
 * conclui ao entrar na etapa final (e quita lançamentos ligados), reabre ao sair dela.
 * Retorna false se já estava nessa etapa.
 */
export async function moveCardCore(cardId: string, newColumnId: string, user: string = CURRENT_USER) {
  const card = await prisma.card.findUnique({ where: { id: cardId }, include: { column: { select: { title: true } } } });
  const newCol = await prisma.column.findUnique({ where: { id: newColumnId } });
  if (!card || !newCol) throw new Error("Pendência ou etapa não encontrada.");
  if (card.columnId === newColumnId) return false;
  const isNowCompleted = newCol.isDone;
  const order = await prisma.card.count({ where: { columnId: newColumnId } });
  await prisma.card.update({
    where: { id: cardId },
    data: {
      columnId: newColumnId,
      order,
      completed: isNowCompleted,
      completedAt: isNowCompleted ? (card.completedAt ?? new Date()) : null,
      history: {
        create: {
          action: isNowCompleted ? "Conclusão" : "Movimento",
          details: `Moveu para "${newCol.title}" ${isNowCompleted ? "(Finalizado)" : ""}`.trim(),
          user,
        },
      },
    },
  });
  if (isNowCompleted && !card.completed) await payLinkedTransactions(cardId);
  // Entrou em "Aguardando confirmação": o ClickUp vai para "3 git" (depois da resposta, sem travar)
  await afterStageChange(cardId, card.column?.title, newCol.title);
  return true;
}

/**
 * Apaga um lançamento (ou parcelas do mesmo parcelamento). Mesma regra do app.
 * scope: "one" só este · "future" este e os seguintes · "all" todas as parcelas.
 * Devolve quantos foram apagados.
 */
export async function deleteTransactionCore(id: string, scope: "one" | "future" | "all" = "one") {
  const item = await prisma.transaction.findUnique({
    where: { id },
    select: { installmentId: true, isInstallment: true, installmentCurrent: true },
  });
  if (!item) return 0;
  if (scope !== "one" && item.isInstallment && item.installmentId) {
    const r = await prisma.transaction.deleteMany({
      where: {
        installmentId: item.installmentId,
        ...(scope === "future" ? { installmentCurrent: { gte: item.installmentCurrent ?? 0 } } : {}),
      },
    });
    return r.count;
  }
  await prisma.transaction.delete({ where: { id } });
  return 1;
}
