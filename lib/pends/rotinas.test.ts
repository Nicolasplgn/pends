import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../prisma";
import { routineOccurrence, spawnDueRoutines } from "./core";

// Banco de mentira: nenhuma consulta sai daqui.
const rotina = {
  id: "rotina-1", title: "Sincronizar", kind: "TASK", active: true, frequency: "WEEKLY",
  weekday: 1, dueDay: null, moduleId: null, priority: "Normal", createdAt: new Date("2020-01-01T12:00:00Z"),
};
type Linha = { id: string; title: string; dueDate: Date };
type Filtro = { OR?: Filtro[]; id?: string; title?: string; dueDate?: { gte: Date; lte: Date } };

function banco(arquivo: Linha[]) {
  const criados: { id?: string }[] = [];
  const bate = (l: Linha, w: Filtro): boolean =>
    w.OR ? w.OR.some((o) => bate(l, o))
      : (!w.id || l.id === w.id) && (!w.title || l.title === w.title) &&
        (!w.dueDate || (l.dueDate >= w.dueDate.gte && l.dueDate <= w.dueDate.lte));
  const fake = {
    recurringTask: { findMany: async () => [rotina] },
    column: { findFirst: async () => ({ id: "col-1" }) },
    card: {
      findFirst: async () => null, // o quadro não tem o card (foi arquivado)
      count: async () => 0,
      create: async ({ data }: { data: { id?: string } }) => { criados.push(data); return data; },
    },
    cardArchive: { findFirst: async ({ where }: { where: Filtro }) => arquivo.find((l) => bate(l, where)) ?? null },
  };
  for (const [nome, valor] of Object.entries(fake)) Object.defineProperty(prisma, nome, { value: valor, configurable: true });
  return criados;
}

test("rotina concluída e arquivada não volta no mesmo período", async () => {
  const { date } = routineOccurrence(rotina, new Date());
  const criados = banco([{ id: "qualquer", title: "Sincronizar", dueDate: date }]);
  assert.equal(await spawnDueRoutines(), 0);
  assert.equal(criados.length, 0);
});

test("arquivo de um período anterior não impede a ocorrência nova", async () => {
  const antigo = new Date(routineOccurrence(rotina, new Date()).date.getTime() - 7 * 86400000);
  const criados = banco([{ id: "qualquer", title: "Sincronizar", dueDate: antigo }]);
  assert.equal(await spawnDueRoutines(), 1);
  assert.equal(criados.length, 1);
});

test("o card da rotina é reconhecido no arquivo mesmo renomeado", async () => {
  const primeiro = banco([]);
  await spawnDueRoutines();
  const id = primeiro[0].id!;
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

  const criados = banco([{ id, title: "Outro nome", dueDate: new Date("2020-01-01T12:00:00Z") }]);
  assert.equal(await spawnDueRoutines(), 0);
  assert.equal(criados.length, 0);
});

test("duas cargas ao mesmo tempo: id repetido não vira erro", async () => {
  banco([]);
  Object.defineProperty(prisma, "card", {
    configurable: true,
    value: {
      findFirst: async () => null,
      count: async () => 0,
      create: async () => { throw Object.assign(new Error("duplicado"), { code: "P2002" }); },
    },
  });
  assert.equal(await spawnDueRoutines(), 0);
});
