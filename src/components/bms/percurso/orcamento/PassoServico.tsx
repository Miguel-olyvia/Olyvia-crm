// Um passo por serviço, cada um com o que lhe é próprio: as áreas e os m² na limpeza, os equipamentos na manutenção, os postos e as horas no
// front desk. Em cima, a rotina e as contas de todas as linhas; em baixo, linha a linha.
import { useState } from "react";
import { Check, Plus, Ruler } from "lucide-react";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoSecundario, CARTAO, TOM } from "../../pecas";
import { metros } from "../regrasLevantamento";
import { dinheiro } from "../regrasPercurso";
import { ACRESCIMO_FERIADO, areaNova, doServico, incluidos, linhaLivre, mudarMargem, mudarRotinaComum, postoNovo, resumir, rotinaComum, type ItemOrc, type Orcamento } from "./contas";
import { BarraMargem, EditorRotina, LinhaServico, Numero, type Mexer } from "./pecasOrcamento";
import { useVeCustos } from "./veCustos";

const DITO: Record<Servico, { titulo: string; hora: string; nova: string }> = {
  limpeza: { titulo: "O que se limpa?", hora: "Uma hora de limpeza custa", nova: "Área" },
  manutencao: { titulo: "De que equipamentos cuidamos?", hora: "Uma hora de técnico custa", nova: "Equipamento" },
  concierge: { titulo: "Quem recebe, e a que horas?", hora: "Uma hora de receção custa", nova: "Posto" },
};
const LIMITE_FECHADO = 14;

export function PassoServico({ s, o, mexer, margem, guardarPrecos, rever, item, valores }: {
  s: Servico; o: Orcamento; mexer: Mexer; margem: number; /** Ficar com estes custos para os próximos orçamentos; falta quando já estão guardados. */ guardarPrecos?: () => void; rever?: () => void; /** A linha onde falta alguma coisa. */ item?: string | null; /** Faltam os valores da casa para a portaria; só a gerência os escreve. */ valores?: () => void;
}) {
  const ve = useVeCustos(), [aberta, setAberta] = useState<string | null>(item ?? null), [visto, setVisto] = useState(item);
  if (visto !== item) { setVisto(item); if (item) setAberta(item); }
  const todas = doServico(o, s), meus = incluidos(o, s), r = resumir(o, meus), m2Todos = meus.reduce((t, i) => t + (i.m2 ?? 0), 0), { Icone, tom } = ASPETO_SERVICO[s], d = DITO[s];
  const comum = s === "limpeza" ? rotinaComum(meus.some((i) => i.tipo === "area") ? meus.filter((i) => i.tipo === "area") : meus.filter((i) => i.rotina)) : undefined;
  const grupos: { piso: string | null; l: ItemOrc[] }[] = [];
  for (const i of todas) { const p = s === "limpeza" ? i.piso : null, g = grupos.find((x) => x.piso === p); if (g) g.l.push(i); else grupos.push({ piso: p, l: [i] }); }
  function juntar(i: ItemOrc) { mexer((x) => ({ ...x, itens: [...x.itens, i] })); setAberta(i.id); }
  const [contas, setContas] = useState(false), semTaxa = !o.taxas[s];
  const nova = () => juntar(s === "limpeza" ? areaNova(margem, comum ?? null) : s === "concierge" ? postoNovo(margem, "") : { ...linhaLivre(s, margem), tipo: "ativo", rotina: { freq: "trimestral", dias: [], hora: "09:00" }, min: 60 });
  const linha = (i: ItemOrc) => <LinhaServico key={i.id} o={o} i={i} mexer={mexer} comum={comum} aberta={aberta === i.id} abrir={(v) => setAberta(v ? i.id : null)} marcada={item === i.id} tirar={i.refs.length ? undefined : () => mexer((x) => ({ ...x, itens: x.itens.filter((y) => y.id !== i.id) }))} />;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0"><h3 className="text-2xl font-bold leading-tight">{d.titulo}</h3><p className="text-sm text-muted-foreground">{SERVICOS.find((x) => x.id === s)?.nome}. Toca numa linha para a acertar.</p></div>
      </div>
      {valores ? <div className={cn("flex flex-wrap items-center gap-3 rounded-3xl py-2 pl-5 pr-2", TOM.azul)}><p className="min-w-0 flex-1 basis-56 text-sm font-semibold">Faltam os valores da casa. Com eles, o preço da portaria faz-se sozinho.</p><BotaoSecundario type="button" onClick={valores}>Preencher</BotaoSecundario></div> : null}
      {!ve && !(s === "limpeza" && todas.length) ? null : <section aria-label="As contas deste serviço" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
        {s === "limpeza" && todas.length ? <EditorRotina titulo="Quando se limpa" rotulo="Quando se limpa" valor={comum ?? null} aoMudar={(x) => mexer((y) => mudarRotinaComum(y, s, x))} /> : null}
        {ve ? <><div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-[15px]">{semTaxa ? <span className="font-bold">Quanto vos custa uma hora?</span> : <><span className="font-bold">{dinheiro(o.taxas[s]!)}</span> <span className="text-muted-foreground">por hora</span>{r.margem != null ? <> <span className="text-muted-foreground">e margem de</span> <span className="font-bold">{Math.round(r.margem)}%</span></> : null}</>}</p>
          {semTaxa ? null : <BotaoLigeiro type="button" aria-expanded={contas} onClick={() => setContas((v) => !v)} className="shrink-0 text-primary">{contas ? "Fechar" : "Acertar"}</BotaoLigeiro>}
        </div>
        {contas || semTaxa ? <div className="bms-entra space-y-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex min-w-0 flex-1 basis-64 items-center justify-between gap-3 text-sm font-semibold"><span>{d.hora}</span><Numero rotulo={d.hora} sufixo="€" max={1000} valor={o.taxas[s] ?? null} aoMudar={(n) => mexer((x) => ({ ...x, taxas: { ...x.taxas, [s]: n ?? undefined } }))} className={cn(!o.taxas[s] && "rounded-2xl ring-[3px] ring-primary")} /></label>
          {s === "limpeza" ? <label className="flex min-w-0 flex-1 basis-64 items-center justify-between gap-3 text-sm font-semibold"><span>Numa hora limpam-se</span><Numero rotulo="Metros quadrados por hora" sufixo="m²" casas={0} min={1} max={10_000} valor={o.ritmo} aoMudar={(n) => n && mexer((x) => ({ ...x, ritmo: n }))} /></label> : null}
          {s === "concierge" ? <label className="flex min-w-0 flex-1 basis-64 items-center justify-between gap-3 text-sm font-semibold"><span>Num feriado, a hora custa mais</span><Numero rotulo="Num feriado, a hora custa mais" sufixo="%" casas={0} max={300} valor={o.acrescimoFeriado ?? ACRESCIMO_FERIADO} aoMudar={(n) => mexer((x) => ({ ...x, acrescimoFeriado: n ?? undefined }))} /></label> : null}
        </div>
        {!o.taxas[s] ? <p className={cn("rounded-2xl px-4 py-3 text-sm font-semibold", TOM.aviso)}>Escreve quanto vos custa uma hora, com encargos. As contas fazem-se sozinhas a partir daí.</p> : null}
        <BarraMargem rotulo="Margem de todas" valor={r.margem} disabled={r.semCusto === r.n} aoMudar={(m) => mexer((x) => mudarMargem(x, new Set(meus.map((i) => i.id)), m))} />
        {s === "limpeza" && m2Todos > 0 && r.preco ? <p className="text-sm text-muted-foreground">Dá {dinheiro(r.preco / m2Todos)} por m² em cada mês, e custa {dinheiro(r.custo / m2Todos)}.</p> : null}
        {guardarPrecos ? <BotaoLigeiro type="button" onClick={guardarPrecos} className="-ml-2"><Check className="h-4 w-4" aria-hidden="true" />Usar estes custos nos próximos</BotaoLigeiro> : null}
        </div> : null}</> : null}
      </section>}
      {!ve && semTaxa ? <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.azul)}>Escreve o preço de cada linha.</p> : null}
      {grupos.map((g, k) => {
        const dentro = g.l.filter((i) => i.incluido), m2 = dentro.reduce((t, i) => t + (i.m2 ?? 0), 0), tudo = dentro.length === g.l.length;
        const cabeca = s === "limpeza" ? (
          <div className="flex items-center justify-between gap-3 px-1">
            <p className="min-w-0 break-words text-[15px] font-bold">{g.piso ?? "Áreas"}{m2 ? <span className="font-medium text-muted-foreground"> · {metros(m2)}</span> : null}</p>
            {g.l.length > 1 ? <BotaoLigeiro type="button" onClick={() => mexer((x) => ({ ...x, itens: x.itens.map((i) => (g.l.some((y) => y.id === i.id) ? { ...i, incluido: !tudo } : i)) }))}>{tudo ? "Tirar todas" : "Pôr todas"}</BotaoLigeiro> : null}
          </div>
        ) : null;
        const lista = <ul className="space-y-3">{g.l.map((i) => <li key={i.id}>{linha(i)}</li>)}</ul>;
        return (
          <section key={g.piso ?? "tudo"} aria-label={g.piso ?? SERVICOS.find((x) => x.id === s)?.nome} className="space-y-3">
            {cabeca}
            {todas.length > LIMITE_FECHADO && grupos.length > 1 && !g.l.some((i) => i.id === aberta) ? <details open={k === 0} className="group"><summary className="bms-mola flex min-h-12 cursor-pointer list-none items-center justify-between rounded-3xl bg-card px-4 text-sm font-bold shadow-cartao [&::-webkit-details-marker]:hidden">{dentro.length} de {g.l.length} áreas<span className="text-primary group-open:hidden">Ver</span><span className="hidden text-primary group-open:inline">Fechar</span></summary><div className="pt-2">{lista}</div></details> : lista}
          </section>
        );
      })}
      {!todas.length && rever && !o.livre ? <div className={cn("space-y-3 rounded-3xl p-5 text-center", TOM.aviso)}><p className="font-bold">{s === "limpeza" ? "Ainda não há áreas neste edifício." : "Ainda não há equipamentos neste edifício."}</p><BotaoSecundario type="button" onClick={rever}><Ruler className="h-4 w-4" aria-hidden="true" />Completar o levantamento</BotaoSecundario></div> : null}
      <div className="flex flex-wrap gap-2">
        <BotaoSecundario type="button" onClick={nova}><Plus className="h-4 w-4" aria-hidden="true" />{d.nova}</BotaoSecundario>
        <BotaoLigeiro type="button" onClick={() => juntar(linhaLivre(s, margem))}><Plus className="h-4 w-4" aria-hidden="true" />Produtos ou outro custo</BotaoLigeiro>
      </div>
    </div>
  );
}
