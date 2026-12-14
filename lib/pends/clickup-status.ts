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

/** Parada lá esperando ser feita ("1 abert0", "to do"). */
export function clickupOpen(status: string) {
  return /abert|to ?do/i.test(status) && !clickupDone(status);
}

/** A leitura do ClickUp é mais nova que o último evento da pendência? Foto anterior à mudança não diz nada sobre ela. */
export function clickupReadAfter(lastEvent: { timestamp: Date } | null | undefined, readAt: Date | null) {
  return !!readAt && (!lastEvent || readAt > lastEvent.timestamp);
}

/**
 * A tarefa voltou para aberta depois que o Pends a mandou para "3 git"? (só então o Atualizar devolve sozinho)
 * Exige: o último evento da pendência (entre "ClickUp" e "Movimento") é a nota do "3 git" e o ClickUp foi lido depois dela.
 */
export function clickupReopened(
  status: string,
  lastEvent: { action: string; details: string | null; timestamp: Date } | null | undefined,
  readAt: Date | null
) {
  if (!clickupOpen(status) || !lastEvent || !readAt || lastEvent.action !== "ClickUp") return false;
  return /ClickUp (→|já estava em) 3 git/.test(lastEvent.details ?? "") && readAt > lastEvent.timestamp;
}

/** Texto mostrado: rejeitada aparece como "rejeitada", não como "completo (rejeitado)". */
export function clickupStatusLabel(status: string) {
  return clickupRejected(status) ? "rejeitada" : status;
}
