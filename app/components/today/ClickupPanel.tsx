"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ExternalLink, Plus, CheckCircle2, AlertTriangle, Loader2, Briefcase } from "lucide-react";
import { concludeClickupCards, createClickupMissing, getClickupPanel, returnClickupCards } from "../../actions";

export type ClickupPanelData = Awaited<ReturnType<typeof getClickupPanel>>;
type Panel = ClickupPanelData;
type Task = Panel["faltaNoPends"][number];

/** "às 14:32" se foi hoje; senão "07/12 às 14:32". É a hora em que o Eu leu o ClickUp. */
function quando(iso: string | null) {
  if (!iso) return "nunca";
  const d = new Date(iso);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return `às ${hora}`;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hora}`;
}

/** ClickUp × Pends: tarefas da Wave atribuídas a mim que faltam ou divergem no Pends. */
export function ClickupPanel({ onChanged, onData }: { onChanged: () => void; onData?: (p: Panel) => void }) {
  const [data, setData] = useState<Panel | null>(null);
  const [busy, setBusy] = useState<"load" | "refresh" | "create" | null>("load");
  const [msg, setMsg] = useState("");

  // onChanged muda a cada render de quem chama: guardado em ref para não recarregar em laço
  const changedRef = useRef(onChanged);
  useEffect(() => {
    changedRef.current = onChanged;
  }, [onChanged]);

  const load = useCallback(async (refresh: boolean) => {
    setBusy(refresh ? "refresh" : "load");
    try {
      const res = await getClickupPanel(refresh);
      setData(res);
      onData?.(res);
      if (res.reabertas) changedRef.current();
      if (res.atualizacao && res.atualizacao.estado !== "ok") setMsg(res.atualizacao.motivo);
      else if (res.atualizacao) {
        const voltou = res.reabertas ? ` · ${res.reabertas} reaberta(s) voltaram para Solicitação` : "";
        setMsg(`${res.atualizacao.tarefas} tarefa(s) do ClickUp atualizadas${voltou}`);
      }
    } catch {
      setMsg("Não deu para carregar o ClickUp.");
    } finally {
      setBusy(null);
    }
  }, [onData]);

  useEffect(() => {
    void load(false);
  }, [load]);

  async function create(ids: string[]) {
    setBusy("create");
    try {
      const { created } = await createClickupMissing(ids);
      setMsg(created ? `${created} pendência(s) criada(s) no Pends` : "Nada novo para criar");
      onChanged();
      await load(false);
    } finally {
      setBusy(null);
    }
  }

  async function act(run: () => Promise<string>) {
    setBusy("create");
    try {
      const text = await run();
      await load(false);
      setMsg(text);
      onChanged();
    } catch {
      setMsg("Não deu para salvar no Pends.");
    } finally {
      setBusy(null);
    }
  }
  const conclude = (ids: string[]) => act(async () => `${(await concludeClickupCards(ids)).done} pendência(s) concluída(s)`);
  const back = (ids: string[]) => act(async () => `${(await returnClickupCards(ids)).moved} pendência(s) de volta para Solicitação`);

  if (!data && busy === "load") return null;
  if (!data) return null;

  const divergencias =
    data.concluidaNoPendsAbertaNoClickup.length + data.concluidaNoClickupAbertaNoPends.length +
    data.rejeitadaNoClickupAbertaNoPends.length + data.reabertaNoClickup.length;
  const tudoCerto = data.total > 0 && data.faltaNoPends.length === 0 && divergencias === 0;

  return (
    <section className="rounded-2xl border border-slate-800 bg-[#0a0f1d] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider font-mono text-slate-300">
            <Briefcase size={13} className="text-violet-400" /> ClickUp × Pends · Wave
          </p>
          <p className="text-[10px] font-mono text-slate-500 mt-0.5">
            {data.total} no ClickUp · {data.emDia} em dia · atualizado {quando(data.syncedAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={busy !== null}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-bold text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-50 cursor-pointer"
        >
          {busy === "refresh" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Atualizar
        </button>
      </div>

      {msg && <p className="px-4 pt-2 text-[11px] font-mono text-slate-400">{msg}</p>}

      <div className="px-4 py-3 space-y-3">
        {data.total === 0 && (
          <p className="text-xs text-slate-500">
            Ainda sem tarefas do ClickUp. Clique em Atualizar: o Pends pede ao conector Eu as tarefas atribuídas a você.
          </p>
        )}
        {tudoCerto && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-400">
            <CheckCircle2 size={13} /> Tudo do ClickUp está no Pends.
          </p>
        )}

        {data.faltaNoPends.length > 0 && (
          <Group
            title={`Falta no Pends · ${data.faltaNoPends.length}`}
            tone="text-amber-300"
            action={
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void create(data.faltaNoPends.map((t) => t.id))}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/15 border border-sky-500/40 text-[10px] font-bold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
              >
                <Plus size={11} /> Criar todas
              </button>
            }
          >
            {data.faltaNoPends.map((t) => (
              <Row key={t.id} task={t}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void create([t.id])}
                  className="text-[10px] font-mono text-sky-400 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  criar →
                </button>
              </Row>
            ))}
          </Group>
        )}

        {data.concluidaNoPendsAbertaNoClickup.length > 0 && (
          <Group title={`Concluída no Pends, aberta no ClickUp · ${data.concluidaNoPendsAbertaNoClickup.length}`} tone="text-violet-300">
            {data.concluidaNoPendsAbertaNoClickup.map(({ task, pendencia }) => (
              <Row key={task.id} task={task} note={pendencia.arquivada ? "arquivada no Pends" : undefined} />
            ))}
          </Group>
        )}

        {data.concluidaNoClickupAbertaNoPends.length > 0 && (
          <Group
            title={`Concluída no ClickUp, aberta no Pends · ${data.concluidaNoClickupAbertaNoPends.length}`}
            tone="text-emerald-300"
            action={
              <ActionButton
                disabled={busy !== null}
                onClick={() => void conclude(data.concluidaNoClickupAbertaNoPends.map((p) => p.pendencia.cardId))}
              >
                <CheckCircle2 size={11} /> Concluir todas
              </ActionButton>
            }
          >
            {data.concluidaNoClickupAbertaNoPends.map(({ task, pendencia }) => (
              <Row key={task.id} task={task} note={`#${pendencia.id.toUpperCase()}`}>
                <ActionButton disabled={busy !== null} onClick={() => void conclude([pendencia.cardId])}>
                  Concluir
                </ActionButton>
              </Row>
            ))}
          </Group>
        )}

        {data.rejeitadaNoClickupAbertaNoPends.length > 0 && (
          <Group title={`Rejeitada no ClickUp, aberta no Pends · ${data.rejeitadaNoClickupAbertaNoPends.length}`} tone="text-rose-300">
            {data.rejeitadaNoClickupAbertaNoPends.map(({ task, pendencia }) => (
              <Row key={task.id} task={task} note={`#${pendencia.id.toUpperCase()}`}>
                <ActionButton disabled={busy !== null} onClick={() => void conclude([pendencia.cardId])}>
                  Concluir
                </ActionButton>
              </Row>
            ))}
          </Group>
        )}

        {data.reabertaNoClickup.length > 0 && (
          <Group title={`Aberta no ClickUp, aguardando no Pends · ${data.reabertaNoClickup.length}`} tone="text-amber-300">
            {data.reabertaNoClickup.map(({ task, pendencia }) => (
              <Row key={task.id} task={task} note={`#${pendencia.id.toUpperCase()}`}>
                <ActionButton disabled={busy !== null} onClick={() => void back([pendencia.cardId])}>
                  Voltar p/ Solicitação
                </ActionButton>
              </Row>
            ))}
          </Group>
        )}
      </div>
    </section>
  );
}

function ActionButton({ disabled, onClick, children }: { disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
    >
      {children}
    </button>
  );
}

function Group({ title, tone, action, children }: { title: string; tone: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className={`flex items-center justify-between mb-1 text-[10px] font-bold uppercase tracking-wider font-mono ${tone}`}>
        <span className="flex items-center gap-1"><AlertTriangle size={11} /> {title}</span>
        {action}
      </div>
      <div className="divide-y divide-slate-800/80">{children}</div>
    </div>
  );
}

function Row({ task, note, children }: { task: Task; note?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1.5">
      <div className="flex-1 min-w-0">
        <p className="text-[12px] text-slate-100 truncate" title={task.name}>{task.name}</p>
        <p className="text-[10px] font-mono text-slate-500">
          {task.list} ·{" "}
          {task.rejeitada ? (
            <span className="px-1 rounded border border-rose-500/40 text-rose-300 bg-rose-500/10">rejeitada</span>
          ) : (
            task.status
          )}
          {note ? ` · ${note}` : ""}
        </p>
      </div>
      <a href={task.url} target="_blank" rel="noreferrer" className="text-slate-500 hover:text-sky-300 shrink-0" title="Abrir no ClickUp">
        <ExternalLink size={12} />
      </a>
      {children}
    </div>
  );
}
