// Leitura dos status do ClickUp ("1 abert0", "2 desenvolvimento", "3 git", "4 testes com cliente",
// "rejeitado", "completo", "finalizado"). Sem dependências, para clickup.ts e clickup-sync.ts usarem.

/** Encerrada no ClickUp (inclui rejeitada e finalizada). */
export function clickupDone(status: string) {
  return /complet|conclu|closed|fechad|done|rejeit|finaliz/i.test(status);
}

/** "rejeitado" ou "completo (rejeitado)" (como o Eu manda por enquanto). */
export function clickupRejected(status: string) {
  return /rejeit/i.test(status);
}

/** "3 git" (feita, aguardando subir/confirmar): combina tanto com pendência aberta quanto concluída. */
export function clickupWaiting(status: string) {
  return /\bgit\b|aguard|review|revis/i.test(status);
}

/** Texto mostrado: rejeitada aparece como "rejeitada", não como "completo (rejeitado)". */
export function clickupStatusLabel(status: string) {
  return clickupRejected(status) ? "rejeitada" : status;
}
