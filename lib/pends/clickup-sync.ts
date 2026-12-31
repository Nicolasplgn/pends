// lib/pends/clickup-sync.ts
// Pends → ClickUp (pelo conector Eu): quando uma pendência do Trabalho ENTRA em "Aguardando confirmação"
// (mandei ao Sirlovani), o Pends pede ao Eu para mover a tarefa do ClickUp para "3 git".
// - A mudança no Pends já foi gravada antes; isto roda depois (after) e nunca desfaz nem lança erro.
// - Só pendências do módulo Trabalho com link do ClickUp na descrição. Sem link, não faz nada.
// - O resultado vira uma nota na pendência ("08/12: ClickUp → 3 git").
// SEM autenticação de usuário: quem chama (actions, MCP) já checou o acesso.

import { getVercelOidcToken } from "@vercel/oidc";
import { prisma } from "../prisma";
import { clickupRejected } from "./clickup-status";
import { clickupLinkFrom } from "./clickup-text";

export { clickupLinkFrom };

const EU_STATUS_URL = "https://eu-mcp.vercel.app/api/clickup/status";
const TIMEOUT_MS = 15000;
const DEDUP_MS = 2 * 60 * 1000;
export const STATUS_AGUARDANDO = "3 git";
const MODULO_TRABALHO = "Trabalho";

/** "⏳ Aguardando confirmação" (com ou sem emoji/acento). */
export function isAguardandoConfirmacao(stageTitle: string) {
  const t = stageTitle.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /aguardando\s+confirma/.test(t);
}

/** Resposta do Eu, já normalizada. */
export type EuStatusResult =
  | { kind: "ok"; jaEstava: boolean; para: string }
  | { kind: "recusado"; erro: string }
  | { kind: "falha"; erro: string };

export type SyncInput = {
  cardId: string;
  moduleTitle: string | null | undefined;
  description: string | null | undefined;
  fromStage: string | null | undefined;
  toStage: string;
};

export type SyncDeps = {
  /** Status atual da tarefa no ClickUp (null = desconhecido). */
  taskStatus: (link: string) => Promise<string | null>;
  callEu: (tarefa: string, status: string) => Promise<EuStatusResult>;
  addNote: (cardId: string, line: string) => Promise<void>;
  now: () => Date;
};

export type SyncOutcome =
  | { feito: false; motivo: "nao_entrou_na_etapa" | "nao_e_trabalho" | "sem_link" | "repetido" }
  | { feito: false; motivo: "rejeitada"; nota: string }
  | { feito: true; resultado: EuStatusResult; nota: string };

/** Id da tarefa: último trecho do link (/t/<id> ou /t/<time>/<id>). */
export function clickupTaskId(link: string) {
  return link.split("/").pop() ?? "";
}

const dayLabel = (now: Date) => now.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/** Uma linha só, curta: textos que vêm de fora não viram parágrafos na pendência. */
const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 160) || "erro desconhecido";

export function noteFor(r: EuStatusResult, now: Date) {
  const dia = dayLabel(now);
  if (r.kind === "ok") return r.jaEstava ? `${dia}: ClickUp já estava em ${r.para}` : `${dia}: ClickUp → ${r.para}`;
  if (r.kind === "recusado") return `${dia}: ClickUp não mudou (${clean(r.erro)})`;
  return `${dia}: ClickUp não atualizado: ${clean(r.erro)}`;
}

// Mesma entrada na etapa (duplo clique, retry) dentro de 2 min: chama o Eu uma vez só.
const recent = new Map<string, number>();
export function _resetDedup() {
  recent.clear();
}

/**
 * Regra pura (testável): decide se chama o Eu e grava a nota. Nunca lança erro.
 * Chame DEPOIS de gravar a nova etapa.
 */
export async function syncClickupOnStageEntry(i: SyncInput, deps: SyncDeps): Promise<SyncOutcome> {
  if (!isAguardandoConfirmacao(i.toStage) || (i.fromStage && isAguardandoConfirmacao(i.fromStage))) {
    return { feito: false, motivo: "nao_entrou_na_etapa" };
  }
  if ((i.moduleTitle ?? "").trim().toLowerCase() !== MODULO_TRABALHO.toLowerCase()) return { feito: false, motivo: "nao_e_trabalho" };
  const link = clickupLinkFrom(i.description);
  if (!link) return { feito: false, motivo: "sem_link" };

  const key = `${i.cardId}|${link}`;
  const t = deps.now().getTime();
  for (const [k, at] of recent) if (t - at > DEDUP_MS) recent.delete(k);
  if (recent.has(key)) return { feito: false, motivo: "repetido" };
  recent.set(key, t);

  // Rejeitada no ClickUp: não vai para "3 git", só fica a anotação.
  const current = await deps.taskStatus(link).catch(() => null);
  if (current && clickupRejected(current)) {
    const aviso = `${dayLabel(deps.now())}: tarefa rejeitada no ClickUp, não movida para ${STATUS_AGUARDANDO}`;
    try {
      await deps.addNote(i.cardId, aviso);
    } catch (e) {
      console.error("ClickUp: não deu para gravar a nota na pendência", e);
    }
    return { feito: false, motivo: "rejeitada", nota: aviso };
  }

  let resultado: EuStatusResult;
  try {
    resultado = await deps.callEu(link, STATUS_AGUARDANDO);
  } catch (e) {
    resultado = { kind: "falha", erro: e instanceof Error ? e.message : String(e) };
  }
  const nota = noteFor(resultado, deps.now());
  try {
    await deps.addNote(i.cardId, nota);
  } catch (e) {
    console.error("ClickUp: não deu para gravar a nota na pendência", e);
  }
  return { feito: true, resultado, nota };
}

/** Neste ambiente não há token OIDC: o Eu nem chega a ser chamado. */
export class SemOidcError extends Error {}

/** POST no Eu com o token OIDC da Vercel (igual a /api/clickup). Lança em falta de token, rede ou tempo. */
export async function postEu(url: string, corpo: unknown, timeoutMs: number): Promise<{ status: number; body: unknown }> {
  if (process.env.VERCEL !== "1" && !process.env.VERCEL_OIDC_TOKEN) throw new SemOidcError("sem VERCEL_OIDC_TOKEN neste ambiente");
  let token: string;
  try {
    token = await getVercelOidcToken();
  } catch (e) {
    throw new SemOidcError(e instanceof Error ? e.message : "sem token OIDC");
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** Pede ao Eu para mudar o status da tarefa. */
export async function callEuClickupStatus(tarefa: string, status: string): Promise<EuStatusResult> {
  try {
    const res = await postEu(EU_STATUS_URL, { tarefa, status }, TIMEOUT_MS);
    const body = res.body as { erro?: unknown; ja_estava?: unknown; para?: unknown };
    const erro = typeof body.erro === "string" ? body.erro : `o Eu respondeu ${res.status}`;
    if (res.status === 200) return { kind: "ok", jaEstava: body.ja_estava === true, para: typeof body.para === "string" ? clean(body.para) : status };
    if (res.status === 409) return { kind: "recusado", erro };
    return { kind: "falha", erro };
  } catch (e) {
    const erro =
      e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "o Eu demorou mais de 15 s" : e instanceof Error ? e.message : "erro de rede";
    return { kind: "falha", erro };
  }
}

/** Acrescenta a linha no fim da descrição (como a `nota` do MCP) e registra no histórico. */
export async function appendNote(cardId: string, line: string, action = "ClickUp") {
  const cur = await prisma.card.findUnique({ where: { id: cardId }, select: { description: true } });
  if (!cur) return;
  const description = [(cur.description ?? "").replace(/\s+$/, ""), line].filter(Boolean).join("\n");
  await prisma.card.update({
    where: { id: cardId },
    data: { description, history: { create: { action, details: line, user: "Pends" } } },
  });
}

/** Status na hora: pede ao Eu sem cache e lê a foto; se o Eu falhar, vale a última foto. */
async function currentTaskStatus(link: string) {
  const { refreshClickupFromEu } = await import("./clickup"); // import tardio: clickup → queries → core → este arquivo
  await refreshClickupFromEu({ fresh: true });
  const task = await prisma.clickupTask.findUnique({ where: { id: clickupTaskId(link) }, select: { status: true } });
  return task?.status ?? null;
}

/** Chama o Eu e, se deu certo, já põe o novo status na foto (o selo do card mostra na hora). */
async function callEuAndRemember(tarefa: string, status: string) {
  const r = await callEuClickupStatus(tarefa, status);
  if (r.kind === "ok") {
    await prisma.clickupTask.updateMany({ where: { id: clickupTaskId(tarefa) }, data: { status: r.para } }).catch(() => {});
  }
  return r;
}

const defaultDeps: SyncDeps = { taskStatus: currentTaskStatus, callEu: callEuAndRemember, addNote: appendNote, now: () => new Date() };

/**
 * Chame depois de gravar a troca de etapa (quadro, mover_pendencia...). Roda após a resposta
 * (next/server `after`), então não trava a tela; fora de uma requisição roda em segundo plano.
 */
export async function afterStageChange(cardId: string, fromStage: string | null | undefined, toStage: string) {
  if (!isAguardandoConfirmacao(toStage)) return;
  const run = async () => {
    try {
      const card = await prisma.card.findUnique({
        where: { id: cardId },
        select: { description: true, module: { select: { title: true } } },
      });
      if (!card) return;
      await syncClickupOnStageEntry(
        { cardId, moduleTitle: card.module?.title, description: card.description, fromStage, toStage },
        defaultDeps
      );
    } catch (e) {
      console.error("ClickUp: falha ao sincronizar a etapa", e);
    }
  };
  try {
    const { after } = await import("next/server");
    after(run);
  } catch {
    void run();
  }
}
