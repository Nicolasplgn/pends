// Testes da sincronização Pends → ClickUp (rode com `npm run test:clickup`). Sem banco e sem rede: o Eu é simulado.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  clickupLinkFrom,
  isAguardandoConfirmacao,
  noteFor,
  syncClickupOnStageEntry,
  _resetDedup,
  type EuStatusResult,
  type SyncDeps,
} from "./clickup-sync";
import { clickupPairState, clickupSyncSchema, euClickupUrl, readAtFrom } from "./clickup";

const AGUARDANDO = "⏳ Aguardando confirmação";
const LINK = "https://app.clickup.com/t/86abc123";
const NOW = new Date("2026-12-08T15:00:00Z");

function fakeDeps(result: EuStatusResult | Error) {
  const calls: { tarefa: string; status: string }[] = [];
  const notes: { cardId: string; line: string }[] = [];
  const deps: SyncDeps = {
    callEu: async (tarefa, status) => {
      calls.push({ tarefa, status });
      if (result instanceof Error) throw result;
      return result;
    },
    addNote: async (cardId, line) => {
      notes.push({ cardId, line });
    },
    now: () => NOW,
  };
  return { deps, calls, notes };
}

const base = { cardId: "card-1", moduleTitle: "Trabalho", description: `Cliente: Vector.\nClickUp: ${LINK}`, fromStage: "📥 Solicitação", toStage: AGUARDANDO };

beforeEach(() => _resetDedup());

test("reconhece a etapa e o link", () => {
  assert.equal(isAguardandoConfirmacao("⏳ Aguardando confirmação"), true);
  assert.equal(isAguardandoConfirmacao("aguardando confirmacao"), true);
  assert.equal(isAguardandoConfirmacao("🧪 Em teste"), false);
  assert.equal(clickupLinkFrom(`ver ${LINK} ok`), LINK);
  assert.equal(clickupLinkFrom("https://app.clickup.com/t/9011/86x1"), "https://app.clickup.com/t/9011/86x1");
  assert.equal(clickupLinkFrom("sem link"), null);
});

test("ao entrar em Aguardando confirmação chama o Eu com o link e 3 git e grava a nota", async () => {
  const { deps, calls, notes } = fakeDeps({ kind: "ok", jaEstava: false, para: "3 git" });
  const r = await syncClickupOnStageEntry(base, deps);
  assert.equal(r.feito, true);
  assert.deepEqual(calls, [{ tarefa: LINK, status: "3 git" }]);
  assert.deepEqual(notes, [{ cardId: "card-1", line: "08/12: ClickUp → 3 git" }]);
});

test("já estava em 3 git vira nota própria", async () => {
  const { deps, notes } = fakeDeps({ kind: "ok", jaEstava: true, para: "3 git" });
  await syncClickupOnStageEntry(base, deps);
  assert.equal(notes[0].line, "08/12: ClickUp já estava em 3 git");
});

test("não dispara fora da entrada na etapa", async () => {
  const { deps, calls } = fakeDeps({ kind: "ok", jaEstava: false, para: "3 git" });
  assert.deepEqual(await syncClickupOnStageEntry({ ...base, toStage: "🧪 Em teste" }, deps), { feito: false, motivo: "nao_entrou_na_etapa" });
  assert.deepEqual(await syncClickupOnStageEntry({ ...base, fromStage: AGUARDANDO }, deps), { feito: false, motivo: "nao_entrou_na_etapa" });
  assert.equal(calls.length, 0);
});

test("só módulo Trabalho com link do ClickUp", async () => {
  const { deps, calls, notes } = fakeDeps({ kind: "ok", jaEstava: false, para: "3 git" });
  assert.deepEqual(await syncClickupOnStageEntry({ ...base, moduleTitle: "Faculdade" }, deps), { feito: false, motivo: "nao_e_trabalho" });
  assert.deepEqual(await syncClickupOnStageEntry({ ...base, moduleTitle: null }, deps), { feito: false, motivo: "nao_e_trabalho" });
  assert.deepEqual(await syncClickupOnStageEntry({ ...base, description: "sem link" }, deps), { feito: false, motivo: "sem_link" });
  assert.equal(calls.length, 0);
  assert.equal(notes.length, 0);
});

test("duplo clique / retry na mesma entrada chama o Eu uma vez só", async () => {
  const { deps, calls } = fakeDeps({ kind: "ok", jaEstava: false, para: "3 git" });
  await syncClickupOnStageEntry(base, deps);
  const again = await syncClickupOnStageEntry(base, deps);
  assert.deepEqual(again, { feito: false, motivo: "repetido" });
  assert.equal(calls.length, 1);
});

test("409 do Eu (trava) vira nota com o motivo, sem lançar erro", async () => {
  const { deps, notes } = fakeDeps({ kind: "recusado", erro: "a tarefa não é do Nicolas" });
  const r = await syncClickupOnStageEntry(base, deps);
  assert.equal(r.feito, true);
  assert.equal(notes[0].line, "08/12: ClickUp não mudou (a tarefa não é do Nicolas)");
});

test("401/502/falha de rede vira nota de não atualizado, sem lançar erro", async () => {
  const falha = fakeDeps({ kind: "falha", erro: "o Eu respondeu 502" });
  await syncClickupOnStageEntry(base, falha.deps);
  assert.equal(falha.notes[0].line, "08/12: ClickUp não atualizado: o Eu respondeu 502");

  _resetDedup();
  const rede = fakeDeps(new Error("fetch failed"));
  const r = await syncClickupOnStageEntry(base, rede.deps);
  assert.equal(r.feito, true);
  assert.equal(rede.notes[0].line, "08/12: ClickUp não atualizado: fetch failed");
});

test("nota não quebra se gravar a nota falhar", async () => {
  const { deps } = fakeDeps({ kind: "ok", jaEstava: false, para: "3 git" });
  deps.addNote = async () => {
    throw new Error("banco fora");
  };
  const r = await syncClickupOnStageEntry(base, deps);
  assert.equal(r.feito, true);
});

test("texto de erro vindo de fora vira uma linha curta", () => {
  const n = noteFor({ kind: "recusado", erro: "linha 1\n\nlinha 2 " + "x".repeat(400) }, NOW);
  assert.equal(n.includes("\n"), false);
  assert.ok(n.length < 220);
});

test("painel: Aguardando confirmação/concluída ↔ 3 git é alinhado", () => {
  assert.equal(clickupPairState(false, "3 git"), "emDia");
  assert.equal(clickupPairState(true, "3 git"), "emDia");
  assert.equal(clickupPairState(true, "1 abert0"), "concluidaNoPends");
  assert.equal(clickupPairState(false, "completo"), "concluidaNoClickup");
  assert.equal(clickupPairState(false, "1 abert0"), "emDia");
});

test("Atualizar: com fresh a URL do Eu leva ?fresh=1; sem fresh, não", () => {
  assert.equal(euClickupUrl(true), "https://eu-mcp.vercel.app/api/clickup?fresh=1");
  assert.equal(euClickupUrl(false), "https://eu-mcp.vercel.app/api/clickup");
  assert.equal(euClickupUrl(), "https://eu-mcp.vercel.app/api/clickup");
});

test("resposta do Eu: lido_em é opcional e vira a hora do painel (nunca no futuro)", () => {
  assert.equal(clickupSyncSchema.safeParse({ tasks: [] }).success, true);
  assert.equal(clickupSyncSchema.safeParse({ tasks: [], lido_em: "2026-12-10T14:32:00.000Z" }).success, true);
  assert.equal(clickupSyncSchema.safeParse({ tasks: [], lido_em: "ontem" }).success, false);
  const now = new Date("2026-12-10T15:00:00Z");
  assert.equal(readAtFrom("2026-12-10T14:32:00.000Z", now).toISOString(), "2026-12-10T14:32:00.000Z");
  assert.equal(readAtFrom(undefined, now), now);
  assert.equal(readAtFrom("2030-01-01T00:00:00.000Z", now), now);
});
