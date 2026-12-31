// Testes do comentário no ClickUp (rode com `npm run test:clickup`). Sem banco e sem rede: o Eu é simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACAO_COMENTARIO, comentarClickup, type ComentarioDeps } from "./clickup-comment";
import { SemOidcError } from "./clickup-sync";
import { textoDaExplicacao } from "./clickup-text";

const LINK = "https://app.clickup.com/t/86abc123";
const NOW = new Date("2026-12-31T15:00:00Z");
const PREVIA = { ok: true, previa: true, tarefa: "Relatório", url: LINK, texto: "feito", ja_existe: false, token_previa: "tok", aviso: "Nada foi publicado." };

function fakeDeps(resposta: { status: number; body: unknown } | Error, descricao: string | null = `ClickUp: ${LINK}`) {
  const posts: Parameters<ComentarioDeps["post"]>[0][] = [];
  const notas: string[] = [];
  const deps: ComentarioDeps = {
    descricao: async () => descricao,
    post: async (body) => {
      posts.push(body);
      if (resposta instanceof Error) throw resposta;
      return resposta;
    },
    addNote: async (_id, line) => {
      notas.push(line);
    },
    now: () => NOW,
  };
  return { deps, posts, notas };
}

const previa = { cardId: "c1", texto: "feito", confirmar: false };
const confirma = { cardId: "c1", texto: "feito", confirmar: true, tokenPrevia: "tok" };

test("prévia manda o link da ficha, sem confirmar, e não grava nota", async () => {
  const { deps, posts, notas } = fakeDeps({ status: 200, body: PREVIA });
  const r = await comentarClickup(previa, deps);
  assert.equal(r.kind, "previa");
  assert.equal(r.kind === "previa" && r.tokenPrevia, "tok");
  assert.deepEqual(posts, [{ tarefa: LINK, texto: "feito", confirmar: false, token_previa: "" }]);
  assert.equal(notas.length, 0);
});

test("ja_existe na prévia vem sem token; sem token e sem ja_existe é erro", async () => {
  const semToken = { ...PREVIA, token_previa: undefined };
  const ja = await comentarClickup(previa, fakeDeps({ status: 200, body: { ...semToken, ja_existe: true } }).deps);
  assert.equal(ja.kind === "previa" && ja.jaExiste && ja.tokenPrevia === null, true);
  assert.equal((await comentarClickup(previa, fakeDeps({ status: 200, body: semToken }).deps)).kind, "erro");
});

test("comentado=true grava a nota com a data do dia", async () => {
  const { deps, posts, notas } = fakeDeps({ status: 200, body: { ok: true, previa: false, comentado: true, ja_existe: false } });
  const r = await comentarClickup(confirma, deps);
  assert.equal(r.kind, "publicado");
  assert.equal(posts[0].token_previa, "tok");
  assert.deepEqual(notas, ["31/12: explicação comentada no ClickUp"]);
});

test("a nota não usa as ações que a detecção de reaberta lê", () => {
  assert.equal(["ClickUp", "Movimento"].includes(ACAO_COMENTARIO), false);
});

test("comentado=false (já existia) não grava nota", async () => {
  const { deps, notas } = fakeDeps({ status: 200, body: { ok: true, previa: false, comentado: false, ja_existe: true } });
  const r = await comentarClickup(confirma, deps);
  assert.equal(r.kind === "publicado" && !r.comentado && r.jaExiste, true);
  assert.equal(notas.length, 0);
});

test("409 mostra o erro como veio, inteiro", async () => {
  const erro = `A tarefa "${"x".repeat(200)}" não tem "Resp. Wave" exatamente = Nicolas; não comentei.`;
  const { deps, notas } = fakeDeps({ status: 409, body: { erro } });
  assert.deepEqual(await comentarClickup(confirma, deps), { kind: "erro", erro });
  assert.equal(notas.length, 0);
});

test("tempo estourado, 502 ou resposta estranha ao confirmar ficam incertos, sem nota e sem repetir", async () => {
  const tempo = Object.assign(new Error("x"), { name: "TimeoutError" });
  for (const resposta of [tempo, { status: 502, body: { erro: "ClickUp fora" } }, { status: 200, body: {} }]) {
    const { deps, posts, notas } = fakeDeps(resposta);
    assert.equal((await comentarClickup(confirma, deps)).kind, "incerto");
    assert.equal(posts.length, 1);
    assert.equal(notas.length, 0);
  }
});

test("403 (preview ou PC: só a produção escreve) mostra o erro do Eu, sem incerto nem nota", async () => {
  const erro = "Só a versão de produção pode escrever no ClickUp.";
  for (const i of [previa, confirma]) {
    const { deps, notas } = fakeDeps({ status: 403, body: { erro } });
    assert.deepEqual(await comentarClickup(i, deps), { kind: "erro", erro });
    assert.equal(notas.length, 0);
  }
});

test("sem OIDC é erro claro, não incerto", async () => {
  const r = await comentarClickup(confirma, fakeDeps(new SemOidcError("sem VERCEL_OIDC_TOKEN neste ambiente")).deps);
  assert.deepEqual(r, { kind: "erro", erro: "sem VERCEL_OIDC_TOKEN neste ambiente" });
});

test("sem link, sem token, vazio ou longo demais nem chama o Eu", async () => {
  const semLink = fakeDeps({ status: 200, body: PREVIA }, "sem link");
  assert.equal((await comentarClickup(previa, semLink.deps)).kind, "erro");
  const ok = fakeDeps({ status: 200, body: PREVIA });
  assert.equal((await comentarClickup({ ...confirma, tokenPrevia: "" }, ok.deps)).kind, "erro");
  assert.equal((await comentarClickup({ ...previa, texto: "  " }, ok.deps)).kind, "erro");
  assert.equal((await comentarClickup({ ...previa, texto: "a".repeat(4001) }, ok.deps)).kind, "erro");
  assert.equal(semLink.posts.length + ok.posts.length, 0);
});

test("nota que falha depois de publicar não vira erro de publicação", async () => {
  const { deps } = fakeDeps({ status: 200, body: { previa: false, comentado: true, ja_existe: false } });
  deps.addNote = async () => {
    throw new Error("banco fora");
  };
  const r = await comentarClickup(confirma, deps);
  assert.equal(r.kind === "publicado" && r.notaFalhou, true);
});

test("texto com cara de senha, token ou chave nem chega ao Eu", async () => {
  const { deps, posts } = fakeDeps({ status: 200, body: PREVIA });
  for (const texto of ["senha: abc123", "Token=xyz", "chave sk-abcdefghij1234567890", "eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0"]) {
    assert.equal((await comentarClickup({ ...previa, texto }, deps)).kind, "erro", texto);
  }
  assert.equal(posts.length, 0);
  assert.equal((await comentarClickup({ ...previa, texto: "o campo senha ficou obrigatório" }, deps)).kind, "previa");
});

test("sugestão só com as linhas datadas de explicação", () => {
  const descricao = [
    "Cliente: Walcle",
    `ClickUp: ${LINK}`,
    "30/12: tarefa esclarecida no ClickUp: tirar do rodapé os quadros de saldo.",
    "30/12: conferido na tela, deu certo. Falta enviar ao Sirlovani.",
    "30/12: Financ_Chq_EmitidoList.php enviado ao Sirlovani.",
    "30/12: PessoaList.php e gerar_esboco.py enviados ao Sirlovani.",
    "30/12: ClickUp → 3 git",
    "30/12: ClickUp já estava em 3 git",
    "29/12: ClickUp não mudou (ClickUp respondeu 429)",
    "31/12: explicação comentada no ClickUp",
    "31/12: senha: abc123",
  ].join("\r\n");
  assert.equal(
    textoDaExplicacao(descricao),
    "30/12: tarefa esclarecida no ClickUp: tirar do rodapé os quadros de saldo.\n30/12: conferido na tela, deu certo. Falta enviar ao Sirlovani."
  );
  assert.equal(textoDaExplicacao(null), "");
});
