"use client";

// Blocos "Sites" e "Entregas Wave" do resumo do Eu (só leitura).
// Site fora do ar já vem nos avisos (area "site"): aqui não há alerta extra.

import { useState } from "react";
import type { EuEntrega, EuSites } from "../../types";

const dataHora = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

function Bloco({ titulo, detalhe, children }: { titulo: string; detalhe?: string; children: React.ReactNode }) {
  return (
    <div className="bg-[#161618] border border-slate-800 rounded-xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h4 className="text-sm font-medium text-slate-200">{titulo}</h4>
        {detalhe && <span className="text-[11px] text-slate-500">{detalhe}</span>}
      </div>
      {children}
    </div>
  );
}

export function Sites({ dados }: { dados: EuSites | null }) {
  return (
    <Bloco titulo="Sites" detalhe={dados && dataHora(dados.verificado_em) ? `verificado em ${dataHora(dados.verificado_em)}` : undefined}>
      {!dados || dados.sites.length === 0 ? (
        <p className="text-xs text-slate-500">Sem dados de sites ainda.</p>
      ) : (
        <ul className="divide-y divide-slate-800/60">
          {dados.sites.map((s) => (
            <li key={s.url ?? s.nome} className="flex items-center gap-3 py-2 text-xs">
              <a href={/^https?:\/\//i.test(s.url ?? "") ? s.url : undefined} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 truncate text-slate-100 hover:underline">
                {s.nome}
              </a>
              <span className={dados.sem_internet ? "text-slate-500" : s.no_ar ? "text-emerald-400" : "text-rose-400"} title={s.erro ?? (s.status ? `HTTP ${s.status}` : undefined)}>
                {dados.sem_internet ? "não deu pra verificar" : s.no_ar ? "no ar" : "fora do ar"}
              </span>
              <span className="w-16 text-right text-slate-500">{!dados.sem_internet && typeof s.ms === "number" ? `${Math.round(s.ms)} ms` : "—"}</span>
              <span className={`w-24 text-right ${typeof s.certificado_dias === "number" && s.certificado_dias <= 14 ? "text-amber-300" : "text-slate-500"}`} title="Dias até o certificado vencer">
                {typeof s.certificado_dias === "number" ? `cert. ${s.certificado_dias} d` : "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Bloco>
  );
}

export function EntregasWave({ entregas }: { entregas: EuEntrega[] }) {
  const [aberta, setAberta] = useState<string | null>(null);
  return (
    <Bloco titulo="Entregas Wave">
      {entregas.length === 0 ? (
        <p className="text-xs text-slate-500">Nenhuma entrega registrada.</p>
      ) : (
        <ul className="divide-y divide-slate-800/60">
          {entregas.map((e) => (
            <li key={e.id} className="py-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="w-20 shrink-0 text-slate-500">{dataHora(e.quando)}</span>
                <span className="flex-1 min-w-0 truncate text-slate-100" title={e.nota ?? undefined}>
                  {e.ficha ? `#${e.ficha.replace(/^#/, "").toUpperCase()}` : "sem ficha"}
                  {e.nota && <span className="text-slate-500"> · {e.nota}</span>}
                </span>
                <span className="shrink-0 text-slate-500">{e.arquivos} arquivo(s)</span>
                {e.a_conferir.length > 0 && (
                  <button type="button" onClick={() => setAberta(aberta === e.id ? null : e.id)} aria-expanded={aberta === e.id} className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 cursor-pointer">
                    conferir
                  </button>
                )}
              </div>
              {aberta === e.id && (
                <div className="mt-1.5 pl-23 text-slate-400">
                  <p className="text-slate-500">Mudaram depois da entrega (pode ter sido de propósito):</p>
                  {e.a_conferir.map((a) => <p key={a} className="font-mono break-all">{a}</p>)}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Bloco>
  );
}
