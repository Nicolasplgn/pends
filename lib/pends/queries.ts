// lib/pends/queries.ts
// Consultas e comandos usados pelo MCP, montados em cima do core (lib/pends/core.ts).
// Sem autenticação aqui: quem chama (rota /api/mcp) já validou o token.

import { MAX_PARCELAS } from "./limits";
import { prisma } from "../prisma";
import {
  cardLimitWhere, completeLinkedCard, spawnDueRecurring, moveCardCore, validarForma, deleteTransactionCore, createCardCore, createTransactionCore, getTodayOverviewCore, monthRange, round2, todayMidday,
  toggleCardCompletionCore, updateCardDetailsCore, type PayMethod, type TxType,
} from "./core";

/** Referência curta e opaca do card (não expõe o id interno inteiro). */
export const shortRef = (id: string) => id.slice(0, 8);

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Resolve a referência curta para o id real; erro se não achar ou se for ambígua. */
export async function resolveCardRef(ref: string) {
  const clean = ref.trim().replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f-]{6,36}$/.test(clean)) throw new Error("Referência de pendência inválida.");
  const found = await prisma.card.findMany({ where: { id: { startsWith: clean } }, select: { id: true }, take: 2 });
  if (found.length === 0) {
    // Pode ter sido concluída e arquivada: avisa em vez de dizer que não existe
    const arch = await prisma.cardArchive.findFirst({ where: { id: { startsWith: clean } }, select: { title: true, archivedAt: true } });
    if (arch) {
      throw new Error(
        `A ficha #${clean.slice(0, 6).toUpperCase()} ("${arch.title.slice(0, 80)}") foi concluída e arquivada em ${arch.archivedAt.toLocaleDateString("pt-BR")}. ` +
          "Para mexer nela, restaure no app: Pipeline > ⋯ > Arquivo de concluídos."
      );
    }
    throw new Error("Pendência não encontrada.");
  }
  if (found.length > 1) throw new Error("Referência ambígua: use mais caracteres do id.");
  return found[0].id;
}

async function moduleIdByName(name?: string | null) {
  if (!name?.trim()) return null;
  const m = await prisma.module.findFirst({ where: { title: { equals: name.trim(), mode: "insensitive" } } });
  if (!m) {
    const all = await prisma.module.findMany({ select: { title: true } });
    throw new Error(`Módulo "${name}" não existe. Use um destes: ${all.map((x) => x.title).join(", ")}.`);
  }
  return m.id;
}

async function projectIdByName(name?: string | null) {
  if (!name?.trim()) return null;
  const p = await prisma.project.findFirst({ where: { title: { equals: name.trim(), mode: "insensitive" } } });
  if (!p) throw new Error(`Projeto "${name}" não existe.`);
  return p.id;
}

function cardView(c: {
  id: string; title: string; priority: string; dueDate: Date | null; completed: boolean; assignee: string | null;
  checklist: unknown; description: string | null;
  column: { title: string }; module: { title: string } | null; project: { title: string } | null;
}, withDescription = false) {
  const list = (c.checklist as { done: boolean }[] | null) ?? [];
  return {
    id: shortRef(c.id),
    titulo: c.title,
    etapa: c.column.title,
    modulo: c.module?.title ?? null,
    projeto: c.project?.title ?? null,
    prioridade: c.priority,
    prazo: iso(c.dueDate),
    com: c.assignee ?? "comigo",
    concluida: c.completed,
    checklist: list.length ? `${list.filter((i) => i.done).length}/${list.length}` : null,
    ...(withDescription && c.description
      ? c.description.length > DESC_MAX
        ? { descricao: c.description.slice(0, DESC_MAX), descricaoCortada: true }
        : { descricao: c.description }
      : {}),
  };
}

/** Até onde a descrição volta inteira para o Claude (o resto avisa com descricaoCortada). */
const DESC_MAX = 6000;
const CURRENT_USER = "Claude";

const cardSelect = {
  id: true, title: true, priority: true, dueDate: true, completed: true, assignee: true, checklist: true, description: true,
  column: { select: { title: true, isDone: true } },
  module: { select: { title: true } },
  project: { select: { title: true } },
} as const;

export async function listCards(f: {
  status: "abertas" | "concluidas" | "todas";
  modulo?: string;
  prazoDe?: string;
  prazoAte?: string;
  texto?: string;
  limite: number;
}) {
  const where: Record<string, unknown> = {};
  if (f.status === "abertas") Object.assign(where, { completed: false, column: { isDone: false } });
  if (f.status === "concluidas") Object.assign(where, { OR: [{ completed: true }, { column: { isDone: true } }] });
  if (f.modulo) where.module = { title: { contains: f.modulo, mode: "insensitive" } };
  if (f.prazoDe || f.prazoAte) {
    where.dueDate = {
      ...(f.prazoDe ? { gte: new Date(`${f.prazoDe}T00:00:00Z`) } : {}),
      ...(f.prazoAte ? { lte: new Date(`${f.prazoAte}T23:59:59Z`) } : {}),
    };
  }
  if (f.texto) {
    const t = { contains: f.texto, mode: "insensitive" };
    // "#707B0B" ou "707b0b": também procura pelo número da ficha
    const ficha = f.texto.trim().replace(/^#/, "").toLowerCase();
    const byRef = /^[0-9a-f]{4,36}$/.test(ficha) ? [{ id: { startsWith: ficha } }] : [];
    where.AND = [{ OR: [{ title: t }, { description: t }, ...byRef] }];
  }
  const [rows, total] = await Promise.all([
    prisma.card.findMany({ where, select: cardSelect, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { order: "asc" }], take: f.limite }),
    prisma.card.count({ where }),
  ]);
  const arquivadas = f.texto && f.status !== "abertas" ? await searchArchive(f, f.limite) : null;
  return {
    total,
    mostrando: rows.length,
    pendencias: rows.map((c) => cardView(c)),
    ...(arquivadas ? { arquivadas } : {}),
  };
}

/** Busca por texto (ou ficha) no Arquivo de concluídos, que o quadro não mostra mais. */
async function searchArchive(f: { texto?: string; modulo?: string; prazoDe?: string; prazoAte?: string }, limite: number) {
  const t = { contains: f.texto!, mode: "insensitive" as const };
  const ficha = f.texto!.trim().replace(/^#/, "").toLowerCase();
  const byRef = /^[0-9a-f]{4,36}$/.test(ficha) ? [{ id: { startsWith: ficha } }] : [];
  const where = {
    OR: [{ title: t }, { notes: t }, ...byRef],
    ...(f.modulo ? { moduleTitle: { contains: f.modulo, mode: "insensitive" as const } } : {}),
    ...(f.prazoDe || f.prazoAte
      ? {
          dueDate: {
            ...(f.prazoDe ? { gte: new Date(`${f.prazoDe}T00:00:00Z`) } : {}),
            ...(f.prazoAte ? { lte: new Date(`${f.prazoAte}T23:59:59Z`) } : {}),
          },
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.cardArchive.findMany({ where, orderBy: { archivedAt: "desc" }, take: limite }),
    prisma.cardArchive.count({ where }),
  ]);
  return {
    total,
    itens: rows.map((a) => ({
      id: shortRef(a.id),
      titulo: a.title,
      modulo: a.moduleTitle,
      projeto: a.projectTitle,
      concluidaEm: iso(a.completedAt),
      arquivadaEm: iso(a.archivedAt),
    })),
  };
}

export async function createCardFromTool(i: {
  titulo: string; descricao?: string; modulo?: string; prioridade?: string; prazo?: string; projeto?: string;
}) {
  const col =
    (await prisma.column.findFirst({ where: { kind: "TODO" }, orderBy: { order: "asc" } })) ??
    (await prisma.column.findFirst({ where: { isDone: false }, orderBy: { order: "asc" } }));
  if (!col) throw new Error("O quadro não tem etapas.");
  const [moduleId, projectId] = await Promise.all([moduleIdByName(i.modulo), projectIdByName(i.projeto)]);
  await createCardCore(col.id, i.titulo, moduleId ?? "", i.prioridade ?? "Normal", i.descricao ?? "", i.prazo ?? "", projectId);
  const card = await prisma.card.findFirst({ where: { columnId: col.id, title: i.titulo }, orderBy: { createdAt: "desc" }, select: cardSelect });
  return card ? cardView(card, true) : null;
}

export async function updateCardFromTool(ref: string, i: {
  titulo?: string; descricao?: string; nota?: string; modulo?: string; prioridade?: string; prazo?: string | null;
}) {
  const id = await resolveCardRef(ref);
  const cur = await prisma.card.findUnique({ where: { id } });
  if (!cur) throw new Error("Pendência não encontrada.");
  if (i.descricao !== undefined && i.nota) throw new Error("Use descricao (substitui o texto) ou nota (acrescenta no fim), não os dois.");
  const moduleId = i.modulo !== undefined ? await moduleIdByName(i.modulo) : cur.moduleId;
  // nota: acrescenta uma linha no fim sem reescrever (evita perder texto que o Claude não viu)
  const base = cur.description ?? "";
  const description = i.nota?.trim()
    ? [base.replace(/\s+$/, ""), i.nota.trim()].filter(Boolean).join("\n")
    : i.descricao ?? base;
  await updateCardDetailsCore(
    id,
    i.titulo ?? cur.title,
    description,
    i.prioridade ?? cur.priority,
    i.prazo === null ? "" : i.prazo ?? iso(cur.dueDate) ?? "",
    moduleId ?? ""
  );
  if (i.nota?.trim() || i.descricao !== undefined) {
    await prisma.history.create({
      data: { cardId: id, action: "Edição", details: i.nota?.trim() ? "Nota adicionada pelo Claude" : "Descrição alterada pelo Claude", user: CURRENT_USER },
    });
  }
  const card = await prisma.card.findUnique({ where: { id }, select: cardSelect });
  return card ? { ...cardView(card, true), descricaoTamanho: card.description?.length ?? 0 } : null;
}

/** Ficha completa: descrição inteira, checklist, dependência e histórico recente. */
export async function cardDetail(ref: string) {
  const id = await resolveCardRef(ref);
  const c = await prisma.card.findUnique({
    where: { id },
    select: {
      ...cardSelect,
      createdAt: true,
      completedAt: true,
      blockedBy: { select: { id: true, title: true } },
      history: { orderBy: { timestamp: "desc" }, take: 8, select: { action: true, details: true, timestamp: true } },
    },
  });
  if (!c) throw new Error("Pendência não encontrada.");
  const items = ((c.checklist as { text: string; done: boolean }[] | null) ?? []).map((x) => ({ item: x.text, feito: x.done }));
  return {
    ...cardView(c, true),
    descricaoTamanho: c.description?.length ?? 0,
    itensChecklist: items,
    esperandoPor: c.blockedBy ? { id: shortRef(c.blockedBy.id), titulo: c.blockedBy.title } : null,
    criadaEm: iso(c.createdAt),
    concluidaEm: iso(c.completedAt),
    historico: c.history.map((h) => ({ quando: h.timestamp.toISOString().slice(0, 16).replace("T", " "), acao: h.action, detalhe: h.details })),
  };
}

/** "📥 Solicitação" → "solicitacao" (sem emoji, acento e caixa) para achar a etapa pelo nome. */
const normStage = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();

export async function listStages() {
  const cols = await prisma.column.findMany({ orderBy: { order: "asc" }, include: { _count: { select: { cards: true } } } });
  return cols.map((c, i) => ({ posicao: i + 1, etapa: c.title, pendencias: c._count.cards, final: c.isDone }));
}

/** Move a pendência para a etapa pelo nome (ou parte dele, sem emoji/acento). */
export async function moveCardFromTool(ref: string, etapa: string) {
  const id = await resolveCardRef(ref);
  const cols = await prisma.column.findMany({ orderBy: { order: "asc" } });
  const q = normStage(etapa);
  if (!q) throw new Error("Informe o nome da etapa.");
  const exact = cols.filter((c) => normStage(c.title) === q);
  const found = exact.length ? exact : cols.filter((c) => normStage(c.title).includes(q));
  const names = cols.map((c) => c.title).join(", ");
  if (found.length === 0) throw new Error(`Etapa "${etapa.slice(0, 40)}" não existe. Etapas: ${names}.`);
  if (found.length > 1) throw new Error(`Mais de uma etapa combina com "${etapa.slice(0, 40)}": ${found.map((c) => c.title).join(", ")}.`);
  const before = await prisma.card.findUnique({ where: { id }, select: { column: { select: { title: true } } } });
  const moved = await moveCardCore(id, found[0].id, CURRENT_USER);
  const card = await prisma.card.findUnique({ where: { id }, select: cardSelect });
  return {
    movida: moved,
    ...(moved ? { de: before?.column.title ?? null } : { aviso: "A pendência já estava nessa etapa." }),
    pendencia: card ? cardView(card) : null,
  };
}

/** Conclui (idempotente): só alterna se ainda estiver aberta. */
export async function completeCard(ref: string) {
  const id = await resolveCardRef(ref);
  const cur = await prisma.card.findUnique({ where: { id }, include: { column: true } });
  if (!cur) throw new Error("Pendência não encontrada.");
  const already = cur.completed || cur.column.isDone;
  if (!already) await toggleCardCompletionCore(id);
  const card = await prisma.card.findUnique({ where: { id }, select: cardSelect });
  return { jaEstavaConcluida: already, pendencia: card ? cardView(card) : null };
}

export async function listModules() {
  const mods = await prisma.module.findMany({ orderBy: { createdAt: "asc" } });
  const counts = await prisma.card.groupBy({
    by: ["moduleId"],
    where: { completed: false, column: { isDone: false } },
    _count: { _all: true },
  });
  return mods.map((m) => ({
    nome: m.title,
    cor: m.color,
    tetoMensal: m.budget,
    pendenciasAbertas: counts.find((c) => c.moduleId === m.id)?._count._all ?? 0,
  }));
}

/** Cartão pelo nome (ou parte dele). Sem nome, só escolhe sozinho se houver um cartão ativo. */
async function pickCreditCard(name?: string) {
  const cards = await prisma.creditCard.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });
  if (cards.length === 0) throw new Error("Nenhum cartão cadastrado no Pends. Cadastre em Finanças > Cartões.");
  const names = cards.map((c) => c.name).join(", ");
  if (!name?.trim()) {
    if (cards.length === 1) return cards[0];
    throw new Error(`Informe o cartão (campo cartao). Cartões: ${names}.`);
  }
  const q = name.trim().toLowerCase();
  const found = cards.filter((c) => c.name.toLowerCase() === q);
  const partial = found.length ? found : cards.filter((c) => c.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  throw new Error(`Cartão "${name.trim().slice(0, 40)}" não encontrado. Cartões: ${names}.`);
}

export async function listCreditCards() {
  await spawnDueRecurring();
  const cards = await prisma.creditCard.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const open = await prisma.transaction.groupBy({
    by: ["creditCardId"],
    where: { creditCardId: { in: cards.map((c) => c.id) }, ...cardLimitWhere(todayMidday()) },
    _sum: { amount: true },
  });
  return cards.map((c) => {
    const usado = round2(open.find((o) => o.creditCardId === c.id)?._sum.amount ?? 0);
    return {
      nome: c.name,
      fechaDia: c.closingDay,
      venceDia: c.dueDay,
      limite: c.limit,
      usado,
      disponivel: c.limit != null ? round2(c.limit - usado) : null,
    };
  });
}

export async function createTransactionFromTool(i: {
  valor: number; tipo: "entrada" | "saida"; categoria: string; data: string; descricao: string;
  forma: "pix" | "boleto" | "debito" | "cartao" | "transferencia" | "dinheiro"; ja_pago?: boolean; cartao?: string;
  parcelas?: number; comeca_na_parcela?: number; modo_valor?: "parcela" | "total"; observacao?: string;
}) {
  const parcelado = (i.parcelas ?? 1) > 1;
  if (parcelado && i.parcelas! > MAX_PARCELAS) throw new Error(`Máximo de ${MAX_PARCELAS} parcelas.`);
  if (parcelado && (i.comeca_na_parcela ?? 1) > i.parcelas!) throw new Error("comeca_na_parcela não pode passar do total de parcelas.");
  const method: PayMethod = { pix: "PIX", boleto: "BOLETO", debito: "DEBIT", cartao: "CREDIT_CARD", transferencia: "TRANSFER", dinheiro: "CASH" }[i.forma] as PayMethod;
  validarForma(i.tipo === "entrada" ? "INCOME" : "EXPENSE", method);
  const card = method === "CREDIT_CARD" ? await pickCreditCard(i.cartao) : null;
  // Mesma regra da tela: data de hoje/passada = pago; futura = a pagar; cartão = a pagar até pagar a fatura
  const today = new Date().toISOString().slice(0, 10);
  const paid = i.ja_pago ?? (method === "CREDIT_CARD" ? false : i.data <= today);
  const res = await createTransactionCore({
    description: i.descricao,
    amount: i.valor,
    type: (i.tipo === "entrada" ? "INCOME" : "EXPENSE") as TxType,
    category: i.categoria,
    paymentMethod: method,
    dueDate: i.data,
    paid,
    creditCardId: card?.id ?? null,
    notes: i.observacao?.trim() || null,
    ...(parcelado
      ? {
          isInstallment: true,
          installmentsCount: i.parcelas,
          startInstallment: i.comeca_na_parcela ?? 1,
          amountMode: (i.modo_valor === "total" ? "TOTAL" : "PARCEL") as "TOTAL" | "PARCEL",
        }
      : {}),
  });
  const total = parcelado ? i.parcelas! : 1;
  const inicio = parcelado ? Math.min(i.comeca_na_parcela ?? 1, total) : 1;
  return {
    registrado: true,
    ...(parcelado ? { parcelado: `${total} parcelas (${total - inicio + 1} lançadas, da ${inicio}/${total} à ${total}/${total})`, valorDaParcela: i.modo_valor === "total" ? round2(Math.floor((i.valor / total) * 100) / 100) : round2(i.valor) } : {}),
    descricao: i.descricao,
    valor: round2(i.valor),
    tipo: i.tipo,
    categoria: i.categoria,
    situacao: paid ? (i.tipo === "entrada" ? "recebido" : "pago") : i.tipo === "entrada" ? "a receber" : "a pagar",
    ...(card ? { cartao: card.name } : {}),
    mesDoVencimento: `${String(res.month + 1).padStart(2, "0")}/${res.year}`,
  };
}

export async function financeSummary(de?: string, ate?: string) {
  const now = new Date();
  const range = monthRange(now.getFullYear(), now.getMonth());
  const start = de ? new Date(`${de}T00:00:00Z`) : range.start;
  const end = ate ? new Date(`${ate}T23:59:59Z`) : range.end;
  if (start > end) throw new Error("A data inicial é depois da final.");
  if (end.getTime() - start.getTime() > 400 * 86400000) throw new Error("Período máximo: 13 meses.");

  const txs = await prisma.transaction.findMany({
    where: { dueDate: { gte: start, lte: end } },
    select: { amount: true, type: true, paid: true, category: true, description: true, dueDate: true },
  });
  let entradas = 0, saidas = 0, recebido = 0, pago = 0;
  const porCategoria = new Map<string, number>();
  for (const t of txs) {
    if (t.type === "INCOME") {
      entradas += t.amount;
      if (t.paid) recebido += t.amount;
    } else {
      saidas += t.amount;
      if (t.paid) pago += t.amount;
      porCategoria.set(t.category, (porCategoria.get(t.category) ?? 0) + t.amount);
    }
  }
  const maiores = txs
    .filter((t) => t.type !== "INCOME")
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)
    .map((t) => ({ descricao: t.description, valor: round2(t.amount), vencimento: iso(t.dueDate), pago: t.paid }));
  return {
    periodo: { de: iso(start), ate: iso(end) },
    entradas: round2(entradas),
    saidas: round2(saidas),
    saldo: round2(entradas - saidas),
    jaRecebido: round2(recebido),
    jaPago: round2(pago),
    aPagar: round2(saidas - pago),
    saidasPorCategoria: [...porCategoria.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([categoria, total]) => ({ categoria, total: round2(total) })),
    maioresSaidas: maiores,
    lancamentos: txs.length,
  };
}

export async function daySummary() {
  await spawnDueRecurring();
  const data = await getTodayOverviewCore();
  const today = todayMidday().getTime();
  const DAY = 86400000;
  const bucket = (d: Date) => {
    const diff = Math.round((new Date(d).getTime() - today) / DAY);
    return diff < 0 ? "atrasadas" : diff === 0 ? "hoje" : diff <= 7 ? "semana" : null;
  };
  const out = {
    data: iso(todayMidday()),
    pendencias: { atrasadas: [] as unknown[], hoje: [] as unknown[], semana: [] as unknown[] },
    contasAPagar: { atrasadas: [] as unknown[], hoje: [] as unknown[], semana: [] as unknown[] },
    aReceber: [] as unknown[],
    mes: {
      referencia: `${String(data.month.month + 1).padStart(2, "0")}/${data.month.year}`,
      entradas: data.month.income,
      jaRecebido: data.month.incomeReceived,
      saidas: data.month.expense,
      jaPago: data.month.expensePaid,
      saldoPrevisto: data.month.balance,
    },
  };
  for (const c of data.cards) {
    const b = c.dueDate ? bucket(c.dueDate) : null;
    if (!b) continue;
    out.pendencias[b].push({
      id: shortRef(c.id), titulo: c.title, prazo: iso(c.dueDate), prioridade: c.priority,
      modulo: c.module?.title ?? null, etapa: c.column.title, com: c.assignee ?? "comigo",
    });
  }
  for (const t of data.bills) {
    const b = bucket(t.dueDate);
    if (!b) continue;
    out.contasAPagar[b].push({ descricao: t.description, valor: round2(t.amount), vencimento: iso(t.dueDate) });
  }
  for (const t of data.incomes) {
    if (bucket(t.dueDate)) out.aReceber.push({ descricao: t.description, valor: round2(t.amount), previsto: iso(t.dueDate) });
  }
  return out;
}

// ---------- LANÇAMENTOS (listar e apagar) ----------

const FORMA_TXT: Record<string, string> = {
  PIX: "pix", BOLETO: "boleto", CREDIT_CARD: "cartao", DEBIT: "debito", TRANSFER: "transferencia", CASH: "dinheiro",
};

type TxVista = {
  id: string; description: string; amount: number; type: string; paymentMethod: string; category: string;
  dueDate: Date; paid: boolean; isInstallment: boolean; installmentCurrent: number | null; installmentTotal: number | null;
  recurringTaskId: string | null; creditCard: { name: string } | null;
};

function txView(t: TxVista) {
  return {
    id: t.id.slice(0, 8),
    descricao: t.description,
    valor: round2(t.amount),
    tipo: t.type === "INCOME" ? "entrada" : "saida",
    forma: FORMA_TXT[t.paymentMethod] ?? t.paymentMethod,
    ...(t.creditCard ? { cartao: t.creditCard.name } : {}),
    categoria: t.category,
    data: iso(t.dueDate),
    situacao: t.paid ? (t.type === "INCOME" ? "recebido" : "pago") : t.type === "INCOME" ? "a receber" : "a pagar",
    ...(t.isInstallment && t.installmentTotal ? { parcela: `${t.installmentCurrent}/${t.installmentTotal}` } : {}),
    ...(t.recurringTaskId ? { contaFixa: true } : {}),
  };
}

const txSelect = {
  id: true, description: true, amount: true, type: true, paymentMethod: true, category: true, dueDate: true, paid: true,
  isInstallment: true, installmentCurrent: true, installmentTotal: true, recurringTaskId: true,
  creditCard: { select: { name: true } },
} as const;

export async function listTransactionsFromTool(f: { de?: string; ate?: string; texto?: string; tipo?: "entrada" | "saida"; valor?: number; limite: number }) {
  const now = new Date();
  const padrao = monthRange(now.getFullYear(), now.getMonth());
  const where: Record<string, unknown> = {
    dueDate: { gte: f.de ? new Date(`${f.de}T00:00:00Z`) : padrao.start, lte: f.ate ? new Date(`${f.ate}T23:59:59Z`) : padrao.end },
  };
  if (f.tipo) where.type = f.tipo === "entrada" ? "INCOME" : "EXPENSE";
  if (f.texto?.trim()) where.description = { contains: f.texto.trim(), mode: "insensitive" };
  if (f.valor) where.amount = { gte: f.valor - 0.005, lte: f.valor + 0.005 };
  const [rows, total] = await Promise.all([
    prisma.transaction.findMany({ where, select: txSelect, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], take: f.limite }),
    prisma.transaction.count({ where }),
  ]);
  return { total, mostrando: rows.length, lancamentos: rows.map(txView) };
}

async function resolveTxRef(ref: string) {
  const clean = ref.trim().replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f-]{6,36}$/.test(clean)) throw new Error("Id de lançamento inválido.");
  const found = await prisma.transaction.findMany({ where: { id: { startsWith: clean } }, select: { id: true }, take: 2 });
  if (found.length === 0) throw new Error("Lançamento não encontrado.");
  if (found.length > 1) throw new Error("Id ambíguo: use mais caracteres.");
  return found[0].id;
}

/** Dá baixa (ou reabre) um lançamento. Pagar uma conta ligada a pendência conclui a pendência, como no app. */
export async function setTransactionPaidFromTool(ref: string, pago: boolean) {
  const id = await resolveTxRef(ref);
  const t = await prisma.transaction.findUnique({ where: { id }, select: { ...txSelect, cardId: true } });
  if (!t) throw new Error("Lançamento não encontrado.");
  if (t.paid !== pago) {
    await prisma.transaction.update({ where: { id }, data: { paid: pago, paidAt: pago ? new Date() : null } });
    if (pago && t.cardId) await completeLinkedCard(t.cardId);
  }
  return {
    lancamento: txView({ ...t, paid: pago }),
    ...(t.paid === pago ? { aviso: `Já estava ${pago ? "pago" : "em aberto"}.` } : {}),
    ...(t.creditCard && pago ? { dica: "É uma compra no cartão: para quitar a fatura inteira use pagar_fatura." } : {}),
  };
}

/** Paga a fatura inteira de um cartão. Sem `mes`, paga a fatura em aberto mais antiga. */
export async function payInvoiceFromTool(cartao: string | undefined, mes?: string) {
  const card = await pickCreditCard(cartao);
  let invoiceMonth = mes;
  if (!invoiceMonth) {
    const oldest = await prisma.transaction.findFirst({
      where: { creditCardId: card.id, paid: false, invoiceMonth: { not: null } },
      orderBy: { dueDate: "asc" },
      select: { invoiceMonth: true },
    });
    if (!oldest?.invoiceMonth) return { cartao: card.name, aviso: "Nenhuma fatura em aberto neste cartão." };
    invoiceMonth = oldest.invoiceMonth;
  }
  const where = { creditCardId: card.id, invoiceMonth, paid: false };
  const abertos = await prisma.transaction.findMany({ where, select: { amount: true, type: true, cardId: true, dueDate: true } });
  if (abertos.length === 0) return { cartao: card.name, fatura: invoiceMonth, aviso: "Essa fatura não tem nada em aberto." };
  await prisma.transaction.updateMany({ where, data: { paid: true, paidAt: new Date() } });
  for (const a of abertos) if (a.cardId) await completeLinkedCard(a.cardId);
  const total = abertos.reduce((s, a) => s + (a.type === "INCOME" ? -a.amount : a.amount), 0);
  return {
    cartao: card.name,
    fatura: invoiceMonth,
    vencimento: iso(abertos[0].dueDate),
    lancamentosPagos: abertos.length,
    totalPago: round2(total),
  };
}

/** Apaga de verdade (sem lixeira). Devolve o que foi apagado, para confirmar ao usuário. */
export async function deleteTransactionFromTool(ref: string, escopo: "este" | "este_e_proximos" | "todas_parcelas") {
  const id = await resolveTxRef(ref);
  const t = await prisma.transaction.findUnique({ where: { id }, select: txSelect });
  if (!t) throw new Error("Lançamento não encontrado.");
  const scope = escopo === "todas_parcelas" ? "all" : escopo === "este_e_proximos" ? "future" : "one";
  const apagados = await deleteTransactionCore(id, scope);
  return {
    apagados,
    lancamento: txView(t),
    ...(t.recurringTaskId ? { aviso: "Era de uma conta fixa: a conta fixa continua ativa e lança de novo nos próximos meses." } : {}),
  };
}
