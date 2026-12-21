import test from "node:test";
import assert from "node:assert/strict";
import { parseLocalDateToMidday, safeYearMonth } from "./core";

test("data depois de 2035 não é trocada por 2026 (parcelamento longo)", () => {
  assert.equal(parseLocalDateToMidday("2036-01-22").toISOString(), "2036-01-22T12:00:00.000Z");
  assert.equal(parseLocalDateToMidday("22/12/2061").toISOString(), "2061-12-22T12:00:00.000Z");
});

test("ano absurdo continua caindo em 2026", () => {
  assert.equal(parseLocalDateToMidday("2150-05-10").getUTCFullYear(), 2026);
  assert.equal(parseLocalDateToMidday("1999-05-10").getUTCFullYear(), 2026);
});

test("o painel financeiro aceita navegar para anos depois de 2035", () => {
  assert.equal(safeYearMonth(2040, 3).year, 2040);
  assert.equal(safeYearMonth(2200, 3).year, new Date().getFullYear());
});
