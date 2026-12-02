// 25/11 (Rúben: «queremos estes serviços e microtarefas na Olyvia, e substituir em todo o lado»). As microtarefas na ficha do serviço
// (Catálogo e custos): a lista de verificação que o técnico marca na obra, igual em todas as obras deste serviço. Propõe as tarefas da
// Mudelar no Infraspeak; o gestor junta, muda o nome e as horas, muda a ordem e tira, e grava (real/microtarefasServico.ts). As obras que
// já existem passam à lista nova pela «Atualizar as microtarefas das obras» (só mudam nomes e juntam as novas).
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowDown, ArrowUp, Check, HardHat, ListChecks, Lock, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { nfmt, type Estado, type Tarefa } from "./motor";
import { aplicarNaObra, gravarObrasDoServico, marcadasNaObra, obrasComServico, type EscolhaObras, type ObraComServico } from "./servicoNasObras";
import { tarefaMudelar, tarefasMudelarDe } from "./microtarefasMudelar";
import { gravarMicrotarefasServico, microtarefasDoServico, ouvirMicrotarefasServicos, versaoMicrotarefasServicos, type MicroServico } from "./real/microtarefasServico";

/** As tarefas do Infraspeak que se propõem a um serviço (pelo nome, pelo ofício e pela primeira fase dele). */
export function propostaDoServico(sid: string, nome: string, oficio: string, fase?: number): MicroServico[] {
  const t: Tarefa = { nome, svcs: [sid], dia: 0, dur: 1, sk: oficio, h: 0, tec: null, ...(fase ? { fase } : {}) };
  return tarefasMudelarDe(t, null).map((x) => ({ nome: x.n, ...(x.h ? { horas: x.h } : {}), quem: x.quem, checklist: [...x.det], ref: x.ref }));
}

const ENTRADA = "h-10 rounded-lg border border-input bg-background px-2 text-[15px]";

/** 2/12: a organização do Catálogo lido e o cliente da base (sem organização, no protótipo, não há obras na base). */
async function base() {
  const { orgDoCatalogoLido } = await import("./real/catalogoLeve");
  const org = orgDoCatalogoLido();
  if (!org) return null;
  const { supabase } = await import("@/integrations/supabase/client");
  return { sb: supabase, org };
}

/** 2/12 (Rúben: «quando ajustar um serviço que esteja associado a uma obra»): as obras por acabar com este serviço. null: ainda a ler,
 *  ou sem base. `reler` volta a ler (depois de gravar). */
export function useObrasComServico(sid: string): { obras: ObraComServico[] | null; reler: () => void } {
  const [obras, setObras] = useState<ObraComServico[] | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const b = await base();
        const L = b ? await obrasComServico(b.sb, b.org, sid) : null;
        if (vivo) setObras(L);
      } catch { if (vivo) setObras(null); }
    })();
    return () => { vivo = false; };
  }, [sid, vez]);
  return { obras, reler: () => setVez((v) => v + 1) };
}

const ordenadas = (L: readonly ObraComServico[]) => [...L].sort((a, b) => a.codigo.localeCompare(b.codigo, "pt", { numeric: true }));
/** Os códigos das obras; com muitas, os primeiros e «e mais N». */
const nomesObras = (L: readonly ObraComServico[], max = 6) => {
  const c = ordenadas(L).map((o) => o.codigo);
  return c.length > max ? `${c.slice(0, max).join(", ")} e mais ${c.length - max}` : c.join(", ");
};

export function MicrotarefasServico({ sid, nome, oficio, fase, pode, S, obras, reler, onPorGravar }: {
  sid: string; nome: string; oficio: string; fase?: number; pode: boolean;
  /** 2/12: o estado do Catálogo (a lista que cada obra mostra, quando vem dos passos do Catálogo) */ S?: Estado | null;
  /** 2/12: as obras por acabar com este serviço (useObrasComServico) */ obras?: ObraComServico[] | null; reler?: () => void;
  /** 2/12: há mudanças por gravar (a ficha não deixa mudar de serviço sem gravar ou cancelar) */ onPorGravar?: (sim: boolean) => void;
}) {
  useSyncExternalStore(ouvirMicrotarefasServicos, versaoMicrotarefasServicos);
  const gravada = microtarefasDoServico(sid) ?? [];
  const [rascunho, setRascunhoCru] = useState<MicroServico[] | null>(null);
  const setRascunho = (r: MicroServico[] | null) => { setRascunhoCru(r); onPorGravar?.(!!r); };
  const [nova, setNova] = useState("");
  const [msg, setMsg] = useState<{ t: string; mau: boolean } | null>(null);
  const [aGravar, setAGravar] = useState(false);
  // 2/12: a pergunta «manter ou atualizar», com as obras lidas no momento de gravar
  const [pergunta, setPergunta] = useState<ObraComServico[] | null>(null);
  const L = rascunho ?? gravada;
  const proposta = propostaDoServico(sid, nome, oficio, fase);
  const mudar = (f: (x: MicroServico[]) => MicroServico[]) => { setMsg(null); setRascunho(f(L.map((m) => ({ ...m, checklist: [...m.checklist] })))); };
  const mover = (k: number, d: number) => mudar((x) => { const [m] = x.splice(k, 1); x.splice(k + d, 0, m); return x; });
  /** Grava a lista do serviço e, se houver obras, faz nelas o que se escolheu. */
  const gravarCom = async (escolha: EscolhaObras | null, lidas: ObraComServico[]) => {
    if (!rascunho) return;
    setAGravar(true);
    try {
      // manter: a lista de cada obra lê-se ANTES de a lista do serviço mudar (é a que a obra mostra hoje)
      const manter = escolha === "manter" ? lidas.filter((o) => aplicarNaObra(o, "manter", nome, S ?? null) > 0) : [];
      const r = await gravarMicrotarefasServico(sid, rascunho.map((m) => ({ ...m, checklist: m.checklist.map((c) => c.trim()).filter(Boolean) })));
      if (!r.ok) { setMsg({ t: "erro" in r ? r.erro : "Não foi possível gravar.", mau: true }); return; }
      let mudadas: ObraComServico[] = manter;
      if (escolha === "atualizar") {
        // relidas depois de gravar o serviço: a lista nova já está em memória
        const b = await base();
        const frescas = b ? await obrasComServico(b.sb, b.org, sid, { frescas: true }) : null;
        mudadas = (frescas ?? lidas).filter((o) => aplicarNaObra(o, "atualizar", nome, S ?? null) > 0);
      }
      const b = mudadas.length ? await base() : null;
      const erros = b ? await gravarObrasDoServico(b.sb, b.org, mudadas) : [];
      setRascunho(null); setPergunta(null); reler?.();
      const nObras = mudadas.length - erros.length;
      const feito = escolha === "manter" ? `${nObras} ${nObras === 1 ? "obra ficou" : "obras ficaram"} como estava${nObras === 1 ? "" : "m"} (${nomesObras(mudadas)}). As obras novas usam a lista nova.`
        : escolha === "atualizar" ? (mudadas.length ? `${nObras} ${nObras === 1 ? "obra passou" : "obras passaram"} à lista nova (${nomesObras(mudadas)}). O que o técnico já marcou ficou.` : "As obras já tinham esta lista.")
          : "As obras novas já as usam.";
      setMsg(erros.length ? { t: `Microtarefas gravadas. Não deu para gravar em: ${erros.join(" · ")}`, mau: true } : { t: `Microtarefas gravadas. ${feito}`, mau: false });
    } catch (e) {
      setMsg({ t: `Não foi possível gravar: ${(e as Error).message}`, mau: true });
    } finally {
      setAGravar(false);
    }
  };
  const gravar = async () => {
    if (!rascunho) return;
    setAGravar(true); setMsg(null);
    // as obras lêem-se agora (não as do início da página): alguém pode ter mexido entretanto
    let lidas: ObraComServico[] | null = null;
    try { const b = await base(); lidas = b ? await obrasComServico(b.sb, b.org, sid, { frescas: true }) : []; } catch { lidas = null; }
    setAGravar(false);
    if (lidas === null) { setMsg({ t: "Não deu para ler as obras com este serviço. Nada foi gravado; tente outra vez.", mau: true }); return; }
    if (lidas.length) { setPergunta(lidas); return; }
    await gravarCom(null, []);
  };
  const horasTotal = L.reduce((a, m) => a + (m.horas ?? 0), 0);
  const horasAntes = gravada.reduce((a, m) => a + (m.horas ?? 0), 0);

  return (
    <section aria-labelledby="micro-servico" className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="micro-servico" className="flex items-center gap-2 text-xl font-semibold tracking-tight"><ListChecks className="h-5 w-5 text-primary" aria-hidden="true" />Microtarefas</h2>
        {L.length > 0 && <span className="text-[16px] font-medium tabular-nums">{L.length} · {nfmt(horasTotal)} h</span>}
      </div>
      <p className="mt-1 text-[15px] text-muted-foreground">O que o técnico marca na obra, por esta ordem. As obras novas com este serviço usam esta lista.</p>
      {!!obras?.length && (
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100" data-testid="obras-do-servico">
          <HardHat className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Em {obras.length} {obras.length === 1 ? "obra por acabar" : "obras por acabar"}: {nomesObras(obras)}. Ao gravar, pergunta se ficam como estão ou passam à lista nova.</span>
        </p>
      )}

      {!L.length && (
        <div className="mt-3 rounded-xl bg-muted/50 p-3 text-[15px]">
          {proposta.length ? <>Ainda sem microtarefas próprias. As obras usam as {proposta.length} tarefas da Mudelar no Infraspeak para este trabalho.</> : "Sem microtarefas: as obras usam as instruções gerais do trabalho."}
        </div>
      )}
      <ol className="mt-3 space-y-1.5">
        {L.map((m, k) => (
          <li key={k} className="rounded-xl bg-muted/50 px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-6 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{k + 1}.</span>
              {pode ? (
                <input aria-label={`Nome da microtarefa ${k + 1}`} value={m.nome} onChange={(e) => mudar((x) => { x[k].nome = e.target.value; return x; })} className={cn(ENTRADA, "min-w-0 flex-[1_1_14rem]")} />
              ) : <span className="min-w-0 flex-[1_1_14rem] text-[15px]">{m.nome}</span>}
              {pode ? (
                <label className="flex items-center gap-1 text-sm text-muted-foreground">
                  <input aria-label={`Horas de ${m.nome}`} type="number" min={0} step={0.25} value={m.horas ?? ""} onChange={(e) => mudar((x) => { const v = e.target.value.trim(); if (v) x[k].horas = Math.max(0, Number(v) || 0); else delete x[k].horas; return x; })}
                    className={cn(ENTRADA, "w-20 tabular-nums")} />h
                </label>
              ) : m.horas != null && <span className="text-sm tabular-nums text-muted-foreground">{nfmt(m.horas)} h</span>}
              {pode && (
                <span className="flex items-center">
                  <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={k === 0} aria-label={`Subir «${m.nome}»`} onClick={() => mover(k, -1)}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={k === L.length - 1} aria-label={`Descer «${m.nome}»`} onClick={() => mover(k, 1)}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive" aria-label={`Tirar «${m.nome}»`} onClick={() => mudar((x) => x.filter((_, j) => j !== k))}><X className="h-4 w-4" /></button>
                </span>
              )}
            </div>
            {pode ? (
              // 2/12: os pontos editam-se aqui (um por linha), para refazer o serviço sem sair da ficha
              <details className="pl-8 text-sm text-muted-foreground">
                <summary className="min-h-8 cursor-pointer select-none py-1">{m.checklist.filter((c) => c.trim()).length ? `${m.checklist.filter((c) => c.trim()).length} ${m.checklist.filter((c) => c.trim()).length === 1 ? "ponto" : "pontos"}` : "Juntar pontos"}</summary>
                <textarea aria-label={`Pontos de ${m.nome}, um por linha`} rows={Math.max(2, m.checklist.length + 1)} value={m.checklist.join("\n")}
                  onChange={(e) => mudar((x) => { x[k].checklist = e.target.value.split("\n"); return x; })}
                  placeholder="Um ponto por linha" className="mb-1 w-full rounded-lg border border-input bg-background px-2 py-1.5 text-[15px] text-foreground" />
              </details>
            ) : m.checklist.length > 0 && (
              <details className="pl-8 text-sm text-muted-foreground">
                <summary className="min-h-8 cursor-pointer select-none py-1">{m.checklist.length} {m.checklist.length === 1 ? "ponto" : "pontos"}</summary>
                <ul className="list-disc space-y-0.5 pb-1 pl-4">{m.checklist.map((c, j) => <li key={j}>{c}</li>)}</ul>
              </details>
            )}
          </li>
        ))}
      </ol>
      {pode && (
        <>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!nova.trim()) return; mudar((x) => [...x, { nome: nova.trim(), checklist: [] }]); setNova(""); }}>
            <input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Ex.: Fotografar antes de fechar" aria-label="Nova microtarefa do serviço" className={cn(ENTRADA, "min-w-0 flex-1")} />
            <Button type="submit" variant="outline" className="min-h-10" disabled={!nova.trim()}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Juntar</Button>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {proposta.length > 0 && (
              <Button type="button" variant="ghost" className="min-h-10" onClick={() => { setMsg(null); setRascunho(proposta.map((m) => ({ ...m, checklist: [...m.checklist] }))); }}>
                <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />{L.length ? "Trocar pelas" : "Usar as"} {proposta.length} tarefas do Infraspeak
              </Button>
            )}
          </div>
          {/* 2/12: com mudanças por gravar, a barra fica à vista no fundo do ecrã (refazer muitos serviços sem perder nada) */}
          {rascunho && (
            <div role="region" aria-label="Microtarefas por gravar" className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-primary/40 bg-card p-3 shadow-lg">
              <span className="min-w-0 flex-1 text-[15px]">
                <b className="font-medium">Por gravar</b>
                <span className="tabular-nums text-muted-foreground"> · {gravada.length !== L.length ? `${gravada.length} → ${L.length} microtarefas` : `${L.length} microtarefas`}{Math.abs(horasAntes - horasTotal) > 0.001 ? ` · ${nfmt(horasAntes)} → ${nfmt(horasTotal)} h` : ""}</span>
              </span>
              <Button type="button" variant="ghost" className="min-h-10" disabled={aGravar} onClick={() => { setRascunho(null); setMsg(null); }}>Cancelar</Button>
              <Button type="button" className="min-h-10" disabled={aGravar} onClick={gravar}><Check className="mr-1.5 h-4 w-4" aria-hidden="true" />{aGravar ? "A gravar…" : "Gravar as microtarefas"}</Button>
            </div>
          )}
        </>
      )}
      {msg && <p role={msg.mau ? "alert" : "status"} className={cn("mt-2 text-[15px]", msg.mau ? "text-destructive" : "text-success")}>{msg.t}</p>}
      <Dialog open={!!pergunta} onOpenChange={(o) => { if (!o && !aGravar) setPergunta(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{pergunta?.length === 1 ? "Este serviço está numa obra por acabar" : `Este serviço está em ${pergunta?.length ?? 0} obras por acabar`}</DialogTitle>
            <DialogDescription>O que fazer às microtarefas {pergunta?.length === 1 ? "dessa obra" : "dessas obras"}? As obras novas usam sempre a lista nova.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <button type="button" disabled={aGravar} onClick={() => { if (pergunta) void gravarCom("manter", pergunta); }}
              className="flex min-h-14 items-start gap-3 rounded-xl border border-input bg-card p-3 text-left hover:border-primary hover:bg-primary/[0.04] disabled:opacity-60">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <span><b className="block font-medium">Manter nas obras como estavam</b><span className="text-sm text-muted-foreground">Cada obra fica com a lista que tem hoje. O Catálogo deixa de a mudar.</span></span>
            </button>
            <button type="button" disabled={aGravar} onClick={() => { if (pergunta) void gravarCom("atualizar", pergunta); }}
              className="flex min-h-14 items-start gap-3 rounded-xl border border-input bg-card p-3 text-left hover:border-primary hover:bg-primary/[0.04] disabled:opacity-60">
              <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <span><b className="block font-medium">Atualizar nas obras</b><span className="text-sm text-muted-foreground">As obras passam à lista nova. O que o técnico já marcou fica.</span></span>
            </button>
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border p-1.5 text-[15px]" aria-label="Obras com este serviço">
            {ordenadas(pergunta ?? []).map((o) => {
              const k = marcadasNaObra(o), fixa = o.tarefas.some((i) => o.obra.plano?.tasks[i]?.microFixa);
              return (
                <li key={o.negocioId} className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-muted/50 px-3 py-1.5">
                  <span className="font-medium">{o.codigo}</span>
                  <span className="text-muted-foreground">{o.tarefas.map((i) => o.obra.plano?.tasks[i]?.nomeObra || o.obra.plano?.tasks[i]?.nome).join(", ")}</span>
                  {k > 0 && <span className="text-sm text-muted-foreground">· o técnico já marcou {k}</span>}
                  {fixa && <span className="text-sm text-muted-foreground">· ficou como estava da última vez</span>}
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end">
            <Button type="button" variant="ghost" className="min-h-10" disabled={aGravar} onClick={() => setPergunta(null)}>{aGravar ? "A gravar…" : "Voltar sem gravar"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** 25/11: ligar de uma vez os serviços do Catálogo às tarefas da Mudelar no Infraspeak. Mostra cada serviço com a proposta, as horas do
 *  Infraspeak e as do Catálogo (por unidade), e grava os escolhidos. Os «MO Modelo» ficam de fora: na obra são uma tarefa por ofício e
 *  cada parte recebe as tarefas do seu trabalho. */
export function LigarMicrotarefas({ itens, horas, fase, pode }: {
  itens: { sid: string; n: string; oficio: string; un?: string }[];
  /** as horas de mão de obra por unidade do serviço no Catálogo */ horas: (sid: string) => number;
  fase: (sid: string, nome: string, oficio: string) => number | undefined;
  pode: boolean;
}) {
  useSyncExternalStore(ouvirMicrotarefasServicos, versaoMicrotarefasServicos);
  const [aberto, setAberto] = useState(false);
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [estado, setEstado] = useState<{ feitos: number; total: number; erro?: string } | null>(null);
  const L = itens.filter((i) => !/^mo modelo/i.test(i.n.trim()))
    .map((i) => {
      const prop = propostaDoServico(i.sid, i.n, i.oficio, fase(i.sid, i.n, i.oficio)), atual = microtarefasDoServico(i.sid);
      // 25/11: «tem» = tem uma lista feita à mão, ou igual à proposta; uma lista posta pela app que já não bate com a proposta corrigida volta a ligar-se
      const auto = !!atual && atual.every((m) => !!m.ref && tarefaMudelar(m.ref)?.n === m.nome);
      const igual = !!atual && atual.length === prop.length && atual.every((m, k) => m.ref === prop[k].ref && m.nome === prop[k].nome);
      return { ...i, prop, tem: !!atual?.length && (igual || !auto), refazer: !!atual?.length && auto && !igual };
    })
    .filter((i) => i.prop.length > 0 || i.refazer); // 25/11: uma lista automática que a proposta corrigida já não tem também se corrige (fica vazia)
  const porLigar = L.filter((i) => !i.tem);
  if (!pode || !L.length) return null;
  const escolhidos = porLigar.filter((i) => !fora.has(i.sid));
  const gravar = async () => {
    setEstado({ feitos: 0, total: escolhidos.length });
    let feitos = 0;
    for (const i of escolhidos) {
      const r = await gravarMicrotarefasServico(i.sid, i.prop);
      if ("erro" in r) { setEstado({ feitos, total: escolhidos.length, erro: `${i.n}: ${r.erro}` }); return; }
      feitos++; setEstado({ feitos, total: escolhidos.length });
    }
  };
  return (
    <section aria-labelledby="ligar-micro" className="mb-4 rounded-2xl border border-primary/30 bg-primary/[0.04] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ligar-micro" className="flex items-center gap-2 text-[17px] font-semibold"><ListChecks className="h-5 w-5 text-primary" aria-hidden="true" />Microtarefas do Infraspeak</h2>
          <p className="text-[15px] text-muted-foreground">{porLigar.length ? `${porLigar.length} ${porLigar.length === 1 ? "serviço pode ficar" : "serviços podem ficar"} com as tarefas reais da Mudelar${porLigar.some((i) => i.refazer) ? ` (${porLigar.filter((i) => i.refazer).length} a corrigir)` : ""}.` : "Todos os serviços com tarefas no Infraspeak já têm microtarefas."} {L.length - porLigar.length > 0 && `${L.length - porLigar.length} já têm.`}</p>
        </div>
        <Button type="button" variant="outline" className="min-h-10" onClick={() => setAberto(!aberto)} aria-expanded={aberto}>{aberto ? "Fechar" : "Rever e ligar"}</Button>
      </div>
      {aberto && (
        <div className="mt-3">
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-[15px]">
              <thead><tr className="border-b border-border text-left text-sm text-muted-foreground">
                <th className="px-3 py-2 font-medium">Ligar</th><th className="px-3 py-2 font-medium">Serviço</th><th className="px-3 py-2 font-medium">Tarefas do Infraspeak</th>
                <th className="px-3 py-2 text-right font-medium">Horas no Infraspeak</th><th className="px-3 py-2 text-right font-medium">Horas no Catálogo</th>
              </tr></thead>
              <tbody>
                {L.map((i) => {
                  const h = i.prop.reduce((a, m) => a + (m.horas ?? 0), 0);
                  return (
                    <tr key={i.sid} className="border-b border-border last:border-b-0 align-top">
                      <td className="px-3 py-2">{i.tem ? <span className="text-sm text-success">Já tem</span> : (
                        <input type="checkbox" aria-label={`Ligar ${i.n}`} checked={!fora.has(i.sid)} onChange={(e) => setFora((s) => { const n = new Set(s); if (e.target.checked) n.delete(i.sid); else n.add(i.sid); return n; })} className="h-5 w-5 accent-[hsl(var(--primary))]" />
                      )}</td>
                      <td className="px-3 py-2"><span className="font-medium">{i.n}</span>{i.refazer && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">a corrigir</span>}<span className="block text-sm text-muted-foreground">{i.oficio}</span></td>
                      <td className="px-3 py-2"><details><summary className="cursor-pointer">{i.prop.length ? `${i.prop.length} tarefas` : "nenhuma (limpa a lista)"}</summary><ol className="mt-1 list-decimal pl-5 text-sm text-muted-foreground">{i.prop.map((m, k) => <li key={k}>{m.nome}</li>)}</ol></details></td>
                      <td className="px-3 py-2 text-right tabular-nums">{nfmt(h)} h <span className="block text-xs text-muted-foreground">por obra</span></td>
                      <td className="px-3 py-2 text-right tabular-nums">{nfmt(horas(i.sid))} h <span className="block text-xs text-muted-foreground">por {i.un ?? "un"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Os preços não mudam: as horas do Catálogo continuam a contar no orçamento. Depois de ligar, cada lista edita-se na ficha do serviço.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" className="min-h-10" disabled={!escolhidos.length || (!!estado && !estado.erro && estado.feitos < estado.total)} onClick={gravar}>
              <Check className="mr-1.5 h-4 w-4" aria-hidden="true" />Ligar {escolhidos.length} {escolhidos.length === 1 ? "serviço" : "serviços"}
            </Button>
            {estado && <p role={estado.erro ? "alert" : "status"} className={cn("text-[15px]", estado.erro ? "text-destructive" : estado.feitos === estado.total ? "text-success" : "text-muted-foreground")}>
              {estado.erro ?? (estado.feitos === estado.total ? `${estado.feitos} ${estado.feitos === 1 ? "serviço ligado" : "serviços ligados"}. As obras que existem mudam em «Atualizar as microtarefas das obras».` : `A gravar ${estado.feitos + 1} de ${estado.total}…`)}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
