// Texto puro (sem servidor): pode ser usado no navegador.

/** Limite do comentário no ClickUp (o mesmo do conector Eu). */
export const MAX_COMENTARIO = 4000;

/** Primeiro link de tarefa do ClickUp na descrição (https://app.clickup.com/t/<id> ou /t/<time>/<id>). */
export function clickupLinkFrom(description: string | null | undefined) {
  const m = description?.match(/https?:\/\/app\.clickup\.com\/t\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)?/);
  return m?.[0] ?? null;
}

const DATADA = /^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?):\s*(.*)$/;
// Linhas datadas que são registro do sistema, não explicação
const REGISTRO = [
  /^ClickUp\s*(→|já estava|não mudou|não atualizado)/i,
  /^tarefa rejeitada no ClickUp/i,
  /^explicação comentada no ClickUp/i,
  /\benviados? ao Sirlovani\.?$/i,
  /(senha|token)\s*[:=]/i,
];

/** Sugestão de comentário: só as linhas datadas de explicação da descrição. */
export function textoDaExplicacao(description: string | null | undefined) {
  return (description ?? "")
    .split(/\r?\n/)
    .flatMap((linha) => {
      const m = linha.trim().match(DATADA);
      if (!m) return [];
      const resto = m[2].replace(/https?:\/\/app\.clickup\.com\/\S+/g, "").trim();
      return resto && !REGISTRO.some((r) => r.test(resto)) ? [`${m[1]}: ${resto}`] : [];
    })
    .join("\n");
}
