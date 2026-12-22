// lib/pends/clickup.ts
// ClickUp × Pends. Quem fala com o ClickUp é o conector Eu (ele guarda o token):
// o Pends pede ao Eu (GET https://eu-mcp.vercel.app/api/clickup, token OIDC da Vercel, igual a lib/eu.ts),
// guarda a foto das tarefas atribuídas a mim e compara com as pendências do módulo Trabalho.
// SEM autenticação de usuário: quem chama (actions, MCP, cron) checa o acesso.

import { z } from "zod";
import { getVercelOidcToken } from "@vercel/oidc";
import { prisma } from "../prisma";
import { completeCard, createCardFromTool } from "./queries";
import { moveCardCore } from "./core";
import { isAguardandoConfirmacao } from "./clickup-sync";
import { clickupDone, clickupOpen, clickupReadAfter, clickupRejected, clickupReopened, clickupStatusLabel, clickupWaiting } from "./clickup-status";

export { clickupDone, clickupOpen, clickupReadAfter, clickupRejected, clickupReopened, clickupStatusLabel, clickupWaiting };

const EU_CLICKUP_URL = "https://eu-mcp.vercel.app/api/clickup";
const TIMEOUT_MS = 15000;

export const clickupTaskSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(500),
  status: z.string().max(80),
  list: z.string().max(200),
  url: z.url().max(300),
  dueDate: z.iso.datetime({ offset: true }).nullable().optional(),
  tags: z.array(z.string().max(80)).max(30).optional(),
  priority: z.string().max(40).nullable().optional(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const clickupSyncSchema = z.object({
  tasks: z.array(clickupTaskSchema).max(2000),
  /** Quando o Eu leu o ClickUp (ISO). Opcional: Eu antigo não manda. */
  lido_em: z.iso.datetime({ offset: true }).optional(),
});

/** URL do Eu: com `fresh` o Eu ignora o cache de 15 s dele e lê o ClickUp na hora. */
export function euClickupUrl(fresh = false) {
  return fresh ? `${EU_CLICKUP_URL}?fresh=1` : EU_CLICKUP_URL;
}

/** Hora da leitura que vale: a do Eu (sem passar de agora); sem ela, agora. */
export function readAtFrom(lidoEm: string | undefined, now = new Date()) {
  const d = lidoEm ? new Date(lidoEm) : null;
  return d && !Number.isNaN(d.getTime()) && d.getTime() <= now.getTime() ? d : now;
}

export type ClickupRefresh =
  | { estado: "ok"; tarefas: number }
  | { estado: "dev" | "indisponivel"; motivo: string };

/** Pede ao Eu as tarefas do ClickUp atribuídas a mim e guarda a foto. Nunca lança erro. `fresh`: sem cache do Eu. */
export async function refreshClickupFromEu(opts: { fresh?: boolean } = {}): Promise<ClickupRefresh> {
  const naVercel = process.env.VERCEL === "1";
  if (!naVercel && !process.env.VERCEL_OIDC_TOKEN) {
    return { estado: "dev", motivo: "Sem VERCEL_OIDC_TOKEN neste ambiente (rode `vercel env pull`). Mostrando a última foto." };
  }
  try {
    const token = await getVercelOidcToken();
    const res = await fetch(euClickupUrl(opts.fresh), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`o Eu respondeu ${res.status}`);
    const parsed = clickupSyncSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error("o Eu mandou as tarefas num formato inesperado");
    await saveClickupSnapshot(parsed.data.tasks, readAtFrom(parsed.data.lido_em));
    return { estado: "ok", tarefas: parsed.data.tasks.length };
  } catch (e) {
    const motivo =
      e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
        ? "o Eu demorou mais de 15 s"
        : e instanceof Error
          ? e.message.slice(0, 160)
          : "erro desconhecido";
    console.error("ClickUp via Eu indisponível:", e);
    return { estado: "indisponivel", motivo };
  }
}
export type ClickupTaskInput = z.infer<typeof clickupTaskSchema>;

export const TRABALHO = "Trabalho";
export const PROJETO_WAVE = "Wave";

/**
 * Como uma pendência casada com uma tarefa do ClickUp está. "Aguardando confirmação" no Pends ↔ "3 git" no ClickUp
 * é alinhado (o Pends manda o ClickUp para "3 git" ao entrar nessa etapa); "3 git" também casa com concluída.
 * Rejeitada: com a pendência concluída está em dia; aberta, fica no grupo próprio (quem decide fechar é o Nícolas).
 * Aberta lá ("1 abert0") com a pendência em "Aguardando confirmação" = foi reaberta no ClickUp.
 */
export function clickupPairState(
  cardCompleted: boolean,
  status: string,
  aguardando = false
): "emDia" | "concluidaNoPends" | "concluidaNoClickup" | "rejeitadaNoClickup" | "reabertaNoClickup" {
  if (clickupRejected(status)) return cardCompleted ? "emDia" : "rejeitadaNoClickup";
  if (clickupWaiting(status)) return "emDia";
  const done = clickupDone(status);
  if (cardCompleted && !done) return "concluidaNoPends";
  if (!cardCompleted && done) return "concluidaNoClickup";
  if (!cardCompleted && aguardando && clickupOpen(status)) return "reabertaNoClickup";
  return "emDia";
}

/** Troca a foto guardada pela atual: o que saiu do ClickUp (ou deixou de ser meu) sai daqui. */
export async function saveClickupSnapshot(tasks: ClickupTaskInput[], readAt: Date = new Date()) {
  const now = readAt;
  await prisma.$transaction([
    prisma.clickupTask.deleteMany({ where: { id: { notIn: tasks.map((t) => t.id) } } }),
    ...tasks.map((t) => {
      const data = {
        name: t.name.trim(),
        status: t.status,
        list: t.list,
        url: t.url,
        dueDate: t.dueDate ? new Date(t.dueDate) : null,
        tags: t.tags ?? [],
        priority: t.priority ?? null,
        updatedAt: new Date(t.updatedAt),
        syncedAt: now,
      };
      return prisma.clickupTask.upsert({ where: { id: t.id }, create: { id: t.id, ...data }, update: data });
    }),
  ]);
  return now;
}

// ---------- comparação ----------

const STOP = new Set(
  "a o e de da do das dos em no na nos nas com se para por um uma que ao aos as os nao sim mais ter ser esta estiver".split(" ")
);

/** Palavras principais de um título: sem acento, minúsculas, sem palavrinhas, singular grosseiro. */
function words(s: string) {
  return new Set(
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w))
  );
}

/** Quanto do título menor aparece no outro (0..1). */
function similarity(a: Set<string>, b: Set<string>) {
  if (a.size < 2 || b.size < 2) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / Math.min(a.size, b.size);
}

const MIN_SIMILARITY = 0.6;

type CardLite = {
  id: string; title: string; description: string | null; completed: boolean; archived?: boolean;
  column?: { title: string };
  history?: { action: string; details: string | null; timestamp: Date }[];
};
export type ClickupTaskView = {
  id: string; name: string; status: string; list: string; url: string;
  dueDate: string | null; tags: string[]; priority: string | null; updatedAt: string; rejeitada: boolean;
};
type Pair = { task: ClickupTaskView; pendencia: { id: string; cardId: string; titulo: string; arquivada: boolean } };

function view(t: { id: string; name: string; status: string; list: string; url: string; dueDate: Date | null; tags: string[]; priority: string | null; updatedAt: Date }): ClickupTaskView {
  return {
    ...t,
    status: clickupStatusLabel(t.status),
    rejeitada: clickupRejected(t.status),
    dueDate: t.dueDate?.toISOString() ?? null,
    updatedAt: t.updatedAt.toISOString(),
  };
}

/**
 * Casa cada tarefa do ClickUp com uma pendência: 1º pelo link `/t/<id>` na descrição; 2º pelo título mais parecido
 * (cada pendência casa uma vez). Pendência ARQUIVADA só casa pelo link: título parecido não prova que é a mesma coisa
 * (já casou "Dashboards > clicar no gráfico filtra..." com "Dashboard: ajustes de cartões" e escondeu a tarefa).
 */
export function matchTasksToCards<C extends { id: string; title: string; description: string | null; archived?: boolean }>(
  tasks: { id: string; name: string; list: string }[],
  cards: C[]
): Map<string, C> {
  const cardWords = new Map(cards.map((c) => [c.id, words(c.title)]));
  const used = new Set<string>();

  const match = new Map<string, C>();
  for (const t of tasks) {
    const c = cards.find((c) => c.description?.includes(`/t/${t.id}`));
    if (c) { match.set(t.id, c); used.add(c.id); }
  }
  const scored: { t: string; c: C; s: number }[] = [];
  for (const t of tasks) {
    if (match.has(t.id)) continue;
    const tw = words(t.name);
    // Cliente = lista do ClickUp (Vector, Ceovet...). Pendência que cita o cliente e divide 2+ palavras também casa.
    const client = t.list && t.list !== PROJETO_WAVE ? [...words(t.list)][0] : undefined;
    for (const c of cards) {
      if (used.has(c.id) || c.archived) continue;
      const cw = cardWords.get(c.id)!;
      let s = similarity(tw, cw);
      if (s < MIN_SIMILARITY && client && cw.has(client)) {
        let common = 0;
        for (const w of tw) if (w !== client && cw.has(w)) common++;
        if (common >= 2) s = MIN_SIMILARITY;
      }
      if (s >= MIN_SIMILARITY) scored.push({ t: t.id, c, s });
    }
  }
  for (const { t, c } of scored.sort((a, b) => b.s - a.s)) {
    if (match.has(t) || used.has(c.id)) continue;
    match.set(t, c);
    used.add(c.id);
  }
  return match;
}

/** Compara a última foto do ClickUp com as pendências do módulo Trabalho. */
export async function compareClickup() {
  const [tasks, live, archived, last] = await Promise.all([
    prisma.clickupTask.findMany({ orderBy: [{ list: "asc" }, { name: "asc" }] }),
    prisma.card.findMany({
      where: { module: { title: TRABALHO } },
      select: {
        id: true, title: true, description: true, completed: true,
        column: { select: { title: true } },
        history: {
          where: { action: { in: ["ClickUp", "Movimento"] } },
          orderBy: { timestamp: "desc" },
          take: 1,
          select: { action: true, details: true, timestamp: true },
        },
      },
    }),
    // Concluídas que já foram para o Arquivo de concluídos: contam como feitas, não como faltando.
    prisma.cardArchive.findMany({
      where: { moduleTitle: TRABALHO },
      select: { id: true, title: true, notes: true },
    }),
    prisma.clickupTask.findFirst({ orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);
  const cards: CardLite[] = [
    ...live,
    ...archived.map((a) => ({ id: a.id, title: a.title, description: a.notes, completed: true, archived: true })),
  ];

  const match = matchTasksToCards(tasks, cards);

  const faltaNoPends: ClickupTaskView[] = [];
  const concluidaNoPendsAbertaNoClickup: Pair[] = [];
  const concluidaNoClickupAbertaNoPends: Pair[] = [];
  const rejeitadaNoClickupAbertaNoPends: Pair[] = [];
  const reabertaNoClickup: (Pair & { automatica: boolean })[] = [];
  let emDia = 0;
  // Só informativo (não é aviso): encerradas no ClickUp que nunca tiveram pendência. Contam em `emDia`.
  const fechadasSemPendencia: { id: string; nome: string; status: string; lista: string }[] = [];
  const vinculos: { cardId: string; taskId: string; status: string; url: string; list: string; done: boolean; waiting: boolean }[] = [];
  for (const t of tasks) {
    const c = match.get(t.id);
    const done = clickupDone(t.status);
    const waiting = clickupWaiting(t.status);
    if (c && !c.archived) vinculos.push({ cardId: c.id, taskId: t.id, status: clickupStatusLabel(t.status), url: t.url, list: t.list, done, waiting });
    if (!c) {
      if (!done && !clickupRejected(t.status)) faltaNoPends.push(view(t));
      else {
        emDia++;
        fechadasSemPendencia.push({ id: t.id, nome: t.name, status: clickupStatusLabel(t.status), lista: t.list });
      }
      continue;
    }
    const pair = { task: view(t), pendencia: { id: c.id.slice(0, 8), cardId: c.id, titulo: c.title, arquivada: !!c.archived } };
    const state = clickupPairState(c.completed, t.status, !!c.column && isAguardandoConfirmacao(c.column.title));
    if (state === "concluidaNoPends") concluidaNoPendsAbertaNoClickup.push(pair);
    else if (state === "concluidaNoClickup") concluidaNoClickupAbertaNoPends.push(pair);
    else if (state === "rejeitadaNoClickup") rejeitadaNoClickupAbertaNoPends.push(pair);
    else if (state === "reabertaNoClickup" && clickupReadAfter(c.history?.[0], last?.syncedAt ?? null)) {
      reabertaNoClickup.push({ ...pair, automatica: clickupReopened(t.status, c.history?.[0], last?.syncedAt ?? null) });
    }
    else emDia++;
  }

  return {
    syncedAt: last?.syncedAt.toISOString() ?? null,
    total: tasks.length,
    faltaNoPends,
    concluidaNoPendsAbertaNoClickup,
    concluidaNoClickupAbertaNoPends,
    rejeitadaNoClickupAbertaNoPends,
    reabertaNoClickup,
    emDia,
    fechadasSemPendencia,
    vinculos,
  };
}
export type ClickupComparison = Awaited<ReturnType<typeof compareClickup>>;

/** Cria no Pends (Trabalho / Wave) as tarefas do ClickUp indicadas que ainda faltam. */
export async function createMissingFromClickup(ids: string[]) {
  const { faltaNoPends } = await compareClickup();
  const todo = faltaNoPends.filter((t) => ids.includes(t.id) && !t.rejeitada); // rejeitada nunca vira pendência
  for (const t of todo) {
    const cliente = t.list && t.list !== PROJETO_WAVE ? `Cliente: ${t.list}${t.tags.length ? ` (${t.tags.join(", ")})` : ""}.\n` : "";
    await createCardFromTool({
      titulo: t.name.slice(0, 200),
      descricao: `${cliente}ClickUp: ${t.url}`,
      modulo: TRABALHO,
      projeto: PROJETO_WAVE,
      prazo: t.dueDate ? t.dueDate.slice(0, 10) : undefined,
    });
  }
  return todo.length;
}

/** Devolve para "Solicitação" pendências cuja tarefa está aberta no ClickUp. Só as da lista de reabertas. */
export async function returnReopenedToQueue(cardIds: string[] | "automaticas") {
  const { reabertaNoClickup } = await compareClickup();
  const todo = reabertaNoClickup.filter((r) => (cardIds === "automaticas" ? r.automatica : cardIds.includes(r.pendencia.cardId)));
  if (!todo.length) return 0;
  const cols = await prisma.column.findMany({ where: { isDone: false }, orderBy: { order: "asc" } });
  const queue = cols.find((c) => /solicita/i.test(c.title)) ?? cols[0];
  if (!queue) return 0;
  let moved = 0;
  for (const r of todo) if (await moveCardCore(r.pendencia.cardId, queue.id)) moved++;
  return moved;
}

/** Conclui no Pends (clique do Nícolas) o que o ClickUp já encerrou ou rejeitou. Não mexe em outras pendências. */
export async function concludeFromClickup(cardIds: string[]) {
  const c = await compareClickup();
  const allowed = [...c.concluidaNoClickupAbertaNoPends, ...c.rejeitadaNoClickupAbertaNoPends]
    .map((p) => p.pendencia)
    .filter((p) => !p.arquivada && cardIds.includes(p.cardId));
  for (const p of allowed) await completeCard(p.cardId);
  return allowed.length;
}
