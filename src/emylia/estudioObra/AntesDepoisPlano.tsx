// 25/11 (Rúben: «queremos ter um gestor de obra a validar realmente este plano, e depois registar o histórico do antes e depois para
// aprendermos»). O que o gestor mudou ao plano que o motor gerou do orçamento: ao vivo, enquanto valida (o plano por aprovar), e os registos
// de cada validação, guardados no negócio (planoAntesDepois.ts).
import { useState } from "react";
import { ChevronDown, GraduationCap, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { TECS, type Negocio } from "../motor";
import { ROTULO_ALTERACAO, rotuloAcao, type Alteracao } from "../historicoPlano";
import { useAprendizagemObra, useHistoricoObra } from "../real/historicoObraReal";
import { ROTULO_DIFERENCA, diferencasPlano, geradoDe, resumoDiferencas, retratoTarefas, type Diferenca, type RegistoPlano } from "../planoAntesDepois";
import { SecaoTarefa } from "../estudioPlano/SecaoTarefa";
import { nomeCurtoTarefa } from "./planoVivo";
import { porTarefa, resumoCurto } from "./antesDepoisVista";

const nomeTec = (id: string | null) => TECS.find((x) => x.id === id)?.n ?? "por atribuir";

/** 14/12 (Rúben: a tabela saía do ecrã à direita): as mudanças juntas por tarefa, com o nome curto do plano; uma linha por mudança,
 *  sem rolar para o lado (no telemóvel e no desktop). */
function Mudancas({ l, dentro = false }: { l: Diferenca[]; dentro?: boolean }) {
  const [todas, setTodas] = useState(false);
  if (!l.length) return <p className="text-[15px] text-muted-foreground">Sem mudanças: o plano gerado ficou como estava.</p>;
  const G = porTarefa(l), MAX = 8, ver = todas ? G : G.slice(0, MAX);
  return (
    <div className="space-y-2">
      <ul aria-label="As mudanças por tarefa" className="grid gap-2 lg:grid-cols-2">
        {ver.map((g) => (
          <li key={g.nome} className={cn("min-w-0 rounded-2xl p-3", dentro ? "bg-card" : "bg-muted/40")}>
            <p className="flex items-baseline gap-2">
              <span title={g.nome} className="min-w-0 flex-1 break-words text-[15px] font-medium">{g.curto}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{g.mudancas.length} {g.mudancas.length === 1 ? "mudança" : "mudanças"}</span>
            </p>
            {g.repetido && <p title={g.nome} className="truncate text-xs text-muted-foreground">{g.nome}</p>}
            <dl className="mt-1.5 space-y-1 text-[14px]">
              {g.mudancas.map((x, k) => (
                <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                  <dt className="text-muted-foreground">{ROTULO_DIFERENCA[x.tipo]}</dt>
                  <dd className="min-w-0 break-words">
                    {x.depois == null
                      ? <span className="text-muted-foreground line-through">{x.antes ?? "—"}</span>
                      : <>{x.antes != null && <><span className="text-muted-foreground">{x.antes}</span><span aria-hidden="true"> → </span><span className="sr-only"> passa a </span></>}<span className="font-medium">{x.depois}</span></>}
                  </dd>
                </div>
              ))}
            </dl>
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
          <span className="block text-[15px] font-medium">{r.motivo === "aprovado" ? "Validado" : "Recomeçado (teste)"} · {resumoDiferencas(r.diferencas)}</span>
          <span className="block text-sm text-muted-foreground">{r.q}{r.quem ? ` · ${r.quem}` : ""} · {r.gerado.length} tarefas geradas, {r.final.length} no fim</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
      </button>
      {aberto && <div className="px-3 pb-3"><Mudancas l={r.diferencas} dentro /></div>}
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
                    {m.detalhe ? <>: <span className="text-foreground">{m.detalhe}</span></> : (m.antes || m.depois) ? <>: {m.antes ?? "—"} → <span className="text-foreground">{m.depois ?? "—"}</span></> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {l.length > quantas && (
            <li><button type="button" onClick={() => setQuantas((n) => n + 50)} className="min-h-9 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/10">Ver mais {Math.min(50, l.length - quantas)}</button></li>
          )}
        </ol>
      )}
    </div>
  );
}

/** As mudanças face ao plano gerado (ao vivo, com o plano por aprovar) e os registos das validações. */
export function AntesDepoisPlano({ d, aoVivo = true }: { d: Negocio; aoVivo?: boolean }) {
  const p = d.obra.plano, alts = d.obra.mudancasPlano ?? [];
  // 11/12 (20270138500000): na obra leve da lista vem só o último «aprovado»: os registos todos leem-se da base
  const regs = useAprendizagemObra(d.id, !!d.obra._leve, d.obra.aprendizagem ?? []);
  const gerado = p ? geradoDe(p) : null;
  // 25/11: também com a obra aprovada ou em curso (o supervisor valida o plano já na gestão da obra)
  const vivo = aoVivo && p && p.estado !== "concluída" && gerado ? diferencasPlano(gerado, retratoTarefas(p), nomeTec) : null;
  if (!vivo && !regs.length && !alts.length) return null;
  const ultimo = regs.at(-1);
  const resumo = vivo ? resumoCurto(vivo) : ultimo ? `${ultimo.motivo === "aprovado" ? "validado" : "recomeçado"} · ${resumoCurto(ultimo.diferencas)}`
    : `${alts.length} ${alts.length === 1 ? "alteração" : "alterações"} ao plano`;
  return (
    // 14/12 (Rúben: «também numa dropdown, tal como a Aprendizagem»): fechada por omissão, lembrada por conta; o resumo curto no título
    <SecaoTarefa id="plano-gerado" grande preguicosa titulo="O plano gerado e o validado" icone={<GraduationCap />} resumo={resumo}
      className="rounded-3xl cartao px-4 sm:px-5">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">O que o gestor de obra muda ao plano que o motor gerou do orçamento. Cada alteração fica guardada no histórico da obra, para aprender.</p>
        {vivo && (
          <div className="space-y-2">
            <p className="text-[15px]"><b>Até agora:</b> {vivo.length ? resumoDiferencas(vivo) : "ainda sem mudanças ao plano gerado"}.</p>
            {vivo.length > 0 && <Mudancas l={vivo} />}
          </div>
        )}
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
