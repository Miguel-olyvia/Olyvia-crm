// 25/11 (Rúben: «queremos ter um gestor de obra a validar realmente este plano, e depois registar o histórico do antes e depois para
// aprendermos»). O que o gestor mudou ao plano que o motor gerou do orçamento: ao vivo, enquanto valida (o plano por aprovar), e os registos
// de cada validação, guardados no negócio (planoAntesDepois.ts).
import { useMemo, useState } from "react";
import { ChevronDown, GraduationCap, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { TECS, type Estado, type Negocio, type Plano } from "../motor";
import { ROTULO_ALTERACAO, rotuloAcao, type Alteracao } from "../historicoPlano";
import { useAprendizagemObra, useHistoricoObra } from "../real/historicoObraReal";
import { ROTULO_DIFERENCA, diferencasPlano, geradoDe, resumoDiferencas, retratoTarefas, type Diferenca, type RegistoPlano } from "../planoAntesDepois";
import { SecaoTarefa } from "../estudioPlano/SecaoTarefa";
import { dataDoDia, nomeCurtoTarefa } from "./planoVivo";
import { dataCurta } from "../planoObra";
import { listaDoCatalogo } from "../aprendizagemPlano";
import { difMicro, linhaDe, microVazia, numerosDe, porTarefa, ptNum, resumoCurto, resumoMicro, type DifMicro } from "./antesDepoisVista";

const nomeTec = (id: string | null) => TECS.find((x) => x.id === id)?.n ?? "por atribuir";
/** O dia do plano (0 = o primeiro) por extenso: «qui, 10 dez». Sem o início do plano, fica «dia N». */
const dataPor = (p: Plano) => (k: number): string | null => { const t = dataDoDia(p, k); return t ? dataCurta(t) : null; };

/** 14/12: os números no topo, em cartões pequenos (como na Aprendizagem). */
function Numeros({ l }: { l: Diferenca[] }) {
  return (
    <ul aria-label="As mudanças em números" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {numerosDe(l).map((n) => (
        <li key={n.rot} className="rounded-2xl bg-muted/40 p-3">
          <span className="block text-2xl font-semibold tabular-nums">{n.v}</span>
          <span className="block text-xs text-muted-foreground">{n.rot}</span>
        </li>
      ))}
    </ul>
  );
}

/** Uma mudança: a etiqueta do tipo, o gerado → o validado e a diferença à vista. Nas microtarefas, quantas se acrescentaram, tiraram ou
 *  mudaram, e o detalhe ao abrir. */
function Linha({ x, data, micro }: { x: Diferenca; data?: (k: number) => string | null; micro?: DifMicro | null }) {
  const L = linhaDe(x, data);
  const etiqueta = <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{ROTULO_DIFERENCA[x.tipo]}</span>;
  if (x.tipo === "microtarefas" && micro) {
    return (
      <li className="min-w-0">
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 py-1">
            {etiqueta}
            <span className="min-w-0 flex-1 font-medium">{resumoMicro(micro)}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <ul className="space-y-0.5 pb-1 pl-1 text-[14px]">
            {micro.juntadas.map((n, k) => <li key={`j${k}`} className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 font-semibold text-success">+</span><span className="sr-only">Acrescentada: </span><span className="min-w-0 break-words">{n}</span></li>)}
            {micro.tiradas.map((n, k) => <li key={`t${k}`} className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 font-semibold text-destructive">−</span><span className="sr-only">Tirada: </span><span className="min-w-0 break-words text-muted-foreground line-through">{n}</span></li>)}
            {micro.mudadas.map((n, k) => <li key={`m${k}`} className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 font-semibold text-primary">~</span><span className="sr-only">Mudada: </span><span className="min-w-0 break-words">{n}</span></li>)}
          </ul>
        </details>
      </li>
    );
  }
  const catalogo = x.tipo === "microtarefas" && L.antes === "as do Catálogo";
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1">
      {etiqueta}
      <span className="min-w-0 break-words">
        {L.depois == null
          ? <span className="text-muted-foreground line-through">{L.antes ?? "—"}</span>
          : <>{L.antes != null && <><span className="text-muted-foreground">{catalogo ? "as do Catálogo" : L.antes}</span><span aria-hidden="true"> → </span><span className="sr-only"> passa a </span></>}
            <span className="font-medium">{catalogo ? `${L.depois} próprias da obra` : L.depois}</span></>}
      </span>
      {L.dif && <span className={cn("rounded-md px-1.5 text-xs font-medium tabular-nums", L.tom === "sobe" ? "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200" : "bg-success/10 text-success")}>{L.dif}</span>}
    </li>
  );
}

/** 14/12 (Rúben: a tabela saía do ecrã à direita): as mudanças juntas por tarefa, com o nome curto do plano; uma linha por mudança,
 *  sem rolar para o lado (no telemóvel e no desktop). */
function Mudancas({ l, dentro = false, data, micro }: { l: Diferenca[]; dentro?: boolean; data?: (k: number) => string | null; micro?: (tarefa: string) => DifMicro | null }) {
  const [todas, setTodas] = useState(false);
  if (!l.length) return <p className="text-[15px] text-muted-foreground">Sem mudanças: o plano gerado ficou como estava.</p>;
  const G = porTarefa(l), MAX = 8, ver = todas ? G : G.slice(0, MAX);
  return (
    <div className="space-y-2">
      <ul aria-label="As mudanças por tarefa" className="grid gap-2 lg:grid-cols-2">
        {ver.map((g) => (
          <li key={g.nome} className={cn("min-w-0 rounded-2xl p-3", dentro ? "bg-card" : "bg-muted/40")}>
            <p className="flex items-baseline gap-2">
              <span title={g.nome} className="min-w-0 flex-1 break-words text-[15px] font-semibold">{g.curto}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{g.mudancas.length} {g.mudancas.length === 1 ? "mudança" : "mudanças"}</span>
            </p>
            {g.repetido && <p title={g.nome} className="truncate text-xs text-muted-foreground">{g.nome}</p>}
            <ul className="mt-1 text-[14px]">
              {g.mudancas.map((x, k) => <Linha key={k} x={x} data={data} micro={x.tipo === "microtarefas" ? micro?.(x.tarefa) : null} />)}
            </ul>
          </li>
        ))}
      </ul>
      {G.length > MAX && (
        <button type="button" onClick={() => setTodas((x) => !x)} className="min-h-11 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/10">
          {todas ? "Ver menos" : `Ver as outras ${G.length - MAX} tarefas`}
        </button>
      )}
    </div>
  );
}

function Registo({ r, aberto: a0 = false }: { r: RegistoPlano; aberto?: boolean }) {
  const [aberto, setAberto] = useState(a0);
  return (
    <li className="rounded-xl cartao">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}
        className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium">{r.motivo === "aprovado" ? "Validado" : "Recomeçado (teste)"} · {r.diferencas.length ? resumoDiferencas(r.diferencas) : "sem mudanças ao plano gerado"}</span>
          <span className="block text-sm text-muted-foreground">{r.q}{r.quem ? ` · ${r.quem}` : ""} · {r.gerado.length} tarefas geradas, {r.final.length} no fim</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
      </button>
      {aberto && <div className="px-3 pb-3"><Mudancas l={r.diferencas} dentro data={r.inicio ? dataPor({ inicio: r.inicio } as Plano) : undefined} /></div>}
    </li>
  );
}

const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const quando = (iso: string) => { const t = new Date(iso); return isNaN(t.getTime()) ? iso : `${t.getDate()} ${MES[t.getMonth()]} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; };

/** 25/11 (Rúben: «qualquer alteração deve ir para um histórico»): todas as mudanças ao plano, da mais recente para a mais antiga. */
function Alteracoes({ numero, recentes: doEcra }: { numero: number; recentes: Alteracao[] }) {
  // 04/12: no estado da obra ficam só as mais recentes; o histórico inteiro vem da base (ops_obra_historico)
  const { lista: l, aLer } = useHistoricoObra(numero, doEcra);
  const [aberto, setAberto] = useState(false);
  const [quantas, setQuantas] = useState(20);
  const total = l.reduce((n, a) => n + a.mudancas.length, 0);
  const recentes = [...l].reverse().slice(0, quantas);
  return (
    <div className="rounded-xl cartao">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((x) => !x)} className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left">
        <History className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium">Todas as alterações ao plano</span>
          <span className="block text-sm text-muted-foreground">{aLer ? "A ler o histórico… · " : ""}{l.length} {l.length === 1 ? "alteração" : "alterações"}, {total} {total === 1 ? "mudança" : "mudanças"} · a última a {quando(l[l.length - 1].q)}{l[l.length - 1].quem ? `, por ${l[l.length - 1].quem}` : ""}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
      </button>
      {aberto && (
        <ol className="space-y-3 px-3 pb-3" aria-label="Alterações ao plano, da mais recente">
          {recentes.map((a, k) => (
            <li key={l.length - k} className="text-[14px]">
              <p><b className="font-medium">{rotuloAcao(a.acao)}</b> <span className="text-muted-foreground">· {quando(a.q)}{a.quem ? ` · ${a.quem}` : ""} · plano {a.estado}</span></p>
              <ul className="mt-1 space-y-0.5 pl-3">
                {a.mudancas.map((m, j) => (
                  <li key={j} className="text-muted-foreground">
                    <span title={m.tarefa} className="text-foreground">{nomeCurtoTarefa(m.tarefa)}</span> · {ROTULO_ALTERACAO[m.tipo]}
                    {m.detalhe ? <>: <span className="text-foreground">{ptNum(m.detalhe)}</span></> : (m.antes || m.depois) ? <>: {ptNum(m.antes ?? "—")} → <span className="text-foreground">{ptNum(m.depois ?? "—")}</span></> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {l.length > quantas && (
            <li><button type="button" onClick={() => setQuantas((n) => n + 50)} className="min-h-11 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/10">Ver mais {Math.min(50, l.length - quantas)}</button></li>
          )}
        </ol>
      )}
    </div>
  );
}

/** As mudanças face ao plano gerado (ao vivo, com o plano por aprovar) e os registos das validações. `S` (o Catálogo) para dizer o que
 *  mudou nas microtarefas: sem ele, só quantas eram e quantas são. */
export function AntesDepoisPlano({ d, S, aoVivo = true }: { d: Negocio; S?: Estado | null; aoVivo?: boolean }) {
  const p = d.obra.plano, alts = d.obra.mudancasPlano ?? [];
  // 11/12 (20270138500000): na obra leve da lista vem só o último «aprovado»: os registos todos leem-se da base
  const regs = useAprendizagemObra(d.id, !!d.obra._leve, d.obra.aprendizagem ?? []);
  // 14/12 (Rúben: «as do C… não diz nada»): nas tarefas que tinham as microtarefas do Catálogo, o que o gestor acrescentou, tirou ou mudou.
  // A lista só fixada na obra (sem nada mudado) não é uma mudança ao plano gerado.
  // a chave do que conta (o plano muda no lugar: a referência não chega)
  const chave = p ? `${p.estado}|${p.inicio ?? ""}|` + p.tasks.map((t) => `${t.nome}|${t.tec}|${t.dia}|${t.dur}|${t.h}|${t.fase}|${t.ordem}|${t.corrige}|`
    + (t.micro ? t.micro.map((m) => `${m.id}:${m.n}:${m.h}:${m.hBase}:${m.dias}:${m.det?.join("/")}`).join(",") : "-")).join(";") : "";
  const { vivo, micro } = useMemo(() => {
    const gerado = p ? geradoDe(p) : null;
    // 25/11: também com a obra aprovada ou em curso (o supervisor valida o plano já na gestão da obra)
    const todas = aoVivo && p && p.estado !== "concluída" && gerado ? diferencasPlano(gerado, retratoTarefas(p), nomeTec) : null;
    const M = new Map<string, DifMicro>();
    if (todas && p && S) {
      for (const x of todas) {
        if (x.tipo !== "microtarefas" || x.antes !== "as do Catálogo" || M.has(x.tarefa)) continue;
        const t = p.tasks.find((y) => y.nome === x.tarefa && y.corrige == null && y.micro);
        if (!t?.micro) continue;
        try { M.set(x.tarefa, difMicro(listaDoCatalogo(t, S, p), t.micro)); } catch { /* sem o Catálogo desta tarefa: fica o número */ }
      }
    }
    return { vivo: todas?.filter((x) => !(x.tipo === "microtarefas" && M.has(x.tarefa) && microVazia(M.get(x.tarefa)!))) ?? null, micro: M };
  }, [chave, S, aoVivo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vivo && !regs.length && !alts.length) return null;
  const ultimo = regs.at(-1);
  const resumo = vivo ? resumoCurto(vivo) : ultimo ? `${ultimo.motivo === "aprovado" ? "validado" : "recomeçado"} · ${resumoCurto(ultimo.diferencas)}`
    : `${alts.length} ${alts.length === 1 ? "alteração" : "alterações"} ao plano`;
  return (
    // 14/12 (Rúben: «também numa dropdown, tal como a Aprendizagem»): fechada por omissão, lembrada por conta; o resumo curto no título
    <SecaoTarefa id="plano-gerado" grande preguicosa titulo="O plano gerado e o validado" icone={<GraduationCap />} resumo={resumo}
      className="rounded-3xl cartao px-4 sm:px-5">
      <div className="space-y-4">
        {vivo && vivo.length > 0 && <Numeros l={vivo} />}
        <p className="text-sm text-muted-foreground">
          {vivo && !vivo.length ? "Ainda sem mudanças ao plano gerado. " : ""}O que o gestor de obra muda ao plano que o motor gerou do orçamento. Cada alteração fica guardada no histórico da obra, para aprender.
        </p>
        {vivo && vivo.length > 0 && <Mudancas l={vivo} data={p ? dataPor(p) : undefined} micro={(n) => micro.get(n) ?? null} />}
        {alts.length > 0 && <Alteracoes numero={d.id} recentes={alts} />}
        {regs.length > 0 && (
          <ul className="space-y-2">
            {[...regs].reverse().map((r, k) => <Registo key={regs.length - k} r={r} aberto={k === 0 && !vivo} />)}
          </ul>
        )}
      </div>
    </SecaoTarefa>
  );
}
