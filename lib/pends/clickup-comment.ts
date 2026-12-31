// Pends → ClickUp (pelo conector Eu): comentar a explicação de uma ficha na tarefa dela.
// - Só publica a pedido: prévia primeiro (confirmar=false), depois o mesmo texto com o token_previa.
// - Só a confirmação com comentado=true grava a nota na ficha.
// SEM autenticação de usuário: quem chama (actions, MCP) já checou o acesso.

import { z } from "zod";
import { prisma } from "../prisma";
import { appendNote, postEu, SemOidcError } from "./clickup-sync";
import { clickupLinkFrom, MAX_COMENTARIO } from "./clickup-text";

const EU_COMENTARIO_URL = "https://eu-mcp.vercel.app/api/clickup/comentario";
const TIMEOUT_MS = 25000;
/** Ação no histórico. Não pode ser "ClickUp" nem "Movimento": a detecção de "reaberta" lê a última dessas. */
export const ACAO_COMENTARIO = "Comentário";

// Cara de senha, token ou chave: não vai para um comentário que a equipe vê (não pega toda senha)
const SEGREDO = [
  /(senha|password|passwd|token|secret|api[_-]?key)\s*[:=]\s*\S/i,
  /\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/,
  /\b(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
];

const previaSchema = z.object({
  previa: z.literal(true),
  tarefa: z.string(),
  url: z.string(),
  texto: z.string(),
  ja_existe: z.boolean(),
  token_previa: z.string().optional(),
  aviso: z.string().optional(),
});
const confirmacaoSchema = z.object({
  previa: z.literal(false),
  comentado: z.boolean(),
  ja_existe: z.boolean(),
});

export type ComentarioResult =
  | { kind: "previa"; tarefa: string; url: string; texto: string; jaExiste: boolean; tokenPrevia: string | null; aviso: string }
  | { kind: "publicado"; comentado: boolean; jaExiste: boolean; nota: string | null; notaFalhou?: boolean }
  | { kind: "erro"; erro: string }
  /** A confirmação não teve resposta confiável: o comentário pode ter entrado. */
  | { kind: "incerto"; erro: string };

export type ComentarioInput = { cardId: string; texto: string; confirmar: boolean; tokenPrevia?: string | null };

export type ComentarioDeps = {
  descricao: (cardId: string) => Promise<string | null>;
  post: (body: { tarefa: string; texto: string; confirmar: boolean; token_previa: string }) => Promise<{ status: number; body: unknown }>;
  addNote: (cardId: string, line: string) => Promise<void>;
  now: () => Date;
};

const defaultDeps: ComentarioDeps = {
  descricao: async (cardId) => (await prisma.card.findUnique({ where: { id: cardId }, select: { description: true } }))?.description ?? null,
  post: (body) => postEu(EU_COMENTARIO_URL, body, TIMEOUT_MS),
  addNote: (cardId, line) => appendNote(cardId, line, ACAO_COMENTARIO),
  now: () => new Date(),
};

export async function comentarClickup(i: ComentarioInput, deps: ComentarioDeps = defaultDeps): Promise<ComentarioResult> {
  const texto = i.texto.replace(/\r\n/g, "\n").trim();
  if (!texto) return { kind: "erro", erro: "Escreva o texto do comentário." };
  if (texto.length > MAX_COMENTARIO) return { kind: "erro", erro: `Comentário longo demais (máximo ${MAX_COMENTARIO} caracteres).` };
  if (SEGREDO.some((r) => r.test(texto))) return { kind: "erro", erro: "O texto parece ter senha, token ou chave: tire antes de comentar no ClickUp." };
  if (i.confirmar && !i.tokenPrevia) return { kind: "erro", erro: "Faça a prévia antes de publicar (falta o token_previa)." };

  // O link vem sempre da ficha gravada, nunca de quem chama
  const tarefa = clickupLinkFrom(await deps.descricao(i.cardId));
  if (!tarefa) return { kind: "erro", erro: "Esta ficha não tem link do ClickUp na descrição." };

  const semResposta = (erro: string): ComentarioResult =>
    i.confirmar ? { kind: "incerto", erro: `${erro}. O comentário pode ter entrado: faça a prévia de novo antes de repetir.` } : { kind: "erro", erro };

  let res: { status: number; body: unknown };
  try {
    res = await deps.post({ tarefa, texto, confirmar: i.confirmar, token_previa: i.confirmar ? i.tokenPrevia! : "" });
  } catch (e) {
    if (e instanceof SemOidcError) return { kind: "erro", erro: e.message };
    const demorou = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return semResposta(demorou ? "O Eu demorou demais para responder" : "Falha de rede ao chamar o Eu");
  }

  if (res.status !== 200) {
    const corpo = res.body as { erro?: unknown } | null;
    const erro = typeof corpo?.erro === "string" ? corpo.erro : `o Eu respondeu ${res.status}`;
    return res.status >= 500 ? semResposta(erro) : { kind: "erro", erro };
  }

  if (!i.confirmar) {
    const p = previaSchema.safeParse(res.body);
    if (!p.success || (!p.data.ja_existe && !p.data.token_previa)) return { kind: "erro", erro: "Resposta inesperada do Eu na prévia." };
    const d = p.data;
    return { kind: "previa", tarefa: d.tarefa, url: d.url, texto: d.texto, jaExiste: d.ja_existe, tokenPrevia: d.ja_existe ? null : d.token_previa!, aviso: d.aviso ?? "" };
  }

  const c = confirmacaoSchema.safeParse(res.body);
  if (!c.success) return semResposta("Resposta inesperada do Eu");
  if (!c.data.comentado) return { kind: "publicado", comentado: false, jaExiste: c.data.ja_existe, nota: null };

  const dia = deps.now().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
  const nota = `${dia}: explicação comentada no ClickUp`;
  try {
    await deps.addNote(i.cardId, nota);
  } catch (e) {
    console.error("ClickUp: comentário publicado, mas a nota não foi gravada", e);
    return { kind: "publicado", comentado: true, jaExiste: false, nota: null, notaFalhou: true };
  }
  return { kind: "publicado", comentado: true, jaExiste: false, nota };
}
