// "Comentar no ClickUp": texto editável, prévia e só então publicar.
// Usar com key={cardId}: trocar de ficha zera a caixa.

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { previaComentarioClickup, publicarComentarioClickup } from "../../actions";
import { MAX_COMENTARIO, textoDaExplicacao } from "../../../lib/pends/clickup-text";
import type { ComentarioResult } from "../../../lib/pends/clickup-comment";

type Previa = Extract<ComentarioResult, { kind: "previa" }>;

export function ClickupComment({ cardId, descricao, onPublished }: { cardId: string; descricao: string; onPublished: (nota: string | null) => void }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  // guarda o texto enviado: se o campo mudar, a prévia deixa de valer
  const [previa, setPrevia] = useState<{ enviado: string; r: Previa } | null>(null);
  const [ocupado, setOcupado] = useState<"previa" | "publicar" | null>(null);
  const [msg, setMsg] = useState<{ tom: "erro" | "ok"; texto: string } | null>(null);

  const valida = previa && previa.enviado === texto ? previa.r : null;
  const podePublicar = !!valida?.tokenPrevia && !valida.jaExiste && !ocupado;

  async function verPrevia(enviado: string, manterMensagem = false) {
    setOcupado("previa");
    if (!manterMensagem) setMsg(null);
    setPrevia(null);
    try {
      const r = await previaComentarioClickup(cardId, enviado);
      if (r.kind === "previa") setPrevia({ enviado, r });
      else if (r.kind === "erro" || r.kind === "incerto") setMsg({ tom: "erro", texto: r.erro });
    } catch {
      setMsg({ tom: "erro", texto: "Não consegui falar com o servidor. Recarregue a página e tente de novo." });
    } finally {
      setOcupado(null);
    }
  }

  async function publicar() {
    if (!podePublicar) return;
    const enviado = texto;
    const token = valida!.tokenPrevia!;
    setOcupado("publicar");
    setMsg(null);
    let incerto = "";
    try {
      const r = await publicarComentarioClickup(cardId, enviado, token);
      if (r.kind === "publicado") {
        setPrevia(null);
        if (r.comentado) {
          setMsg({ tom: "ok", texto: r.notaFalhou ? "Publicado no ClickUp, mas não consegui anotar na ficha." : "Publicado no ClickUp." });
          onPublished(r.nota);
        } else {
          setMsg({ tom: "ok", texto: "Esse comentário já está no ClickUp." });
        }
      } else if (r.kind === "incerto") incerto = r.erro;
      else if (r.kind === "erro") setMsg({ tom: "erro", texto: r.erro });
    } catch {
      incerto = "Sem resposta do servidor. O comentário pode ter entrado.";
    }
    setOcupado(null);
    if (incerto) {
      // Nunca repete a publicação: só refaz a prévia para ver se já está lá
      setMsg({ tom: "erro", texto: incerto });
      await verPrevia(enviado, true);
    }
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => { setTexto(textoDaExplicacao(descricao)); setPrevia(null); setMsg(null); setAberto(true); }}
        className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
      >
        <MessageSquare size={13} /> Comentar no ClickUp
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-[#161618] p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-200">Comentar no ClickUp</span>
        <button type="button" onClick={() => setAberto(false)} disabled={ocupado === "publicar"} className="text-xs text-slate-500 hover:text-white cursor-pointer disabled:opacity-40">Fechar</button>
      </div>
      <textarea
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setMsg(null); }}
        rows={6}
        disabled={ocupado === "publicar"}
        aria-label="Texto do comentário"
        className="w-full bg-[#0e0e10] border border-slate-800 rounded-lg p-3 text-xs text-slate-100 outline-none focus:border-slate-600"
      />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={`text-[11px] ${texto.length > MAX_COMENTARIO ? "text-rose-400" : "text-slate-500"}`}>{texto.length}/{MAX_COMENTARIO}</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => void verPrevia(texto)} disabled={!!ocupado || !texto.trim() || texto.length > MAX_COMENTARIO} className="text-xs px-3 py-1.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer disabled:opacity-40 disabled:cursor-default">
            {ocupado === "previa" ? "Conferindo…" : "Ver prévia"}
          </button>
          <button type="button" onClick={() => void publicar()} disabled={!podePublicar} className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-500 cursor-pointer disabled:opacity-40 disabled:cursor-default">
            {ocupado === "publicar" ? "Publicando…" : "Publicar"}
          </button>
        </div>
      </div>
      {valida && (
        <div className="rounded-lg border border-slate-800 p-3 text-xs space-y-1">
          <a href={valida.url} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">{valida.tarefa || "Abrir a tarefa"}</a>
          <p className="whitespace-pre-wrap text-slate-300">{valida.texto}</p>
          {valida.jaExiste && <p className="text-amber-300">Esse comentário já está no ClickUp.</p>}
        </div>
      )}
      {msg && <p role="status" className={`text-xs ${msg.tom === "erro" ? "text-rose-400" : "text-emerald-400"}`}>{msg.texto}</p>}
    </div>
  );
}
