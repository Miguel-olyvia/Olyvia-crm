// Os valores com que se fazem os orçamentos: a gerência muda-os sozinha, com a data a partir da qual contam. O que já valeu fica guardado, e as
// propostas que já seguiram ficam com os valores do dia em que seguiram.
import { useMemo, useState } from "react";
import { CalendarClock, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useGravarParametros, useParametros, useTirarParametros } from "@/hooks/bms/usePortariaBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../../contratos/JanelaForm";
import { dataPorExtenso, hoje } from "../../contratos/regrasContratos";
import { BotaoLigeiro, CARTAO, Campo, Carregando, ErroLeitura, TOM } from "../../pecas";
import { Numero } from "./pecasOrcamento";
import { PARAMETROS, paraEcra, paraGuardar, valorEm, type Parametro, type ValorParametro } from "./portaria";

export function JanelaParametros({ fechar, voltar }: { fechar: () => void; voltar?: () => void }) {
  const q = useParametros("concierge");
  if (q.data) return <Editar guardados={q.data} fechar={fechar} voltar={voltar} />;
  return (
    <JanelaForm semGravar larga titulo="Valores da casa" erro={null} aGravar={false} aoSubmeter={() => undefined} fechar={fechar} voltar={voltar}>
      {q.error ? <ErroLeitura erro={q.error} /> : q.data === null ? <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Falta correr o SQL «BMG 61C» para guardar estes valores.</p> : <Carregando />}
    </JanelaForm>
  );
}

function Editar({ guardados, fechar, voltar }: { guardados: ValorParametro[]; fechar: () => void; voltar?: () => void }) {
  const gravar = useGravarParametros(), tirar = useTirarParametros(), agora = hoje(), [desde, setDesde] = useState(agora), [novos, setNovos] = useState<ReadonlyMap<string, number | null>>(new Map()), [erro, setErro] = useState<string | null>(null);
  const tudo = PARAMETROS.flatMap((g) => g.itens), futuras = useMemo(() => [...new Set(guardados.filter((x) => x.desde > agora).map((x) => x.desde))].sort(), [guardados, agora]);
  const base = (p: Parametro) => { const v = valorEm(guardados, p.codigo, desde); return v ? paraEcra(p, v.valor) : null; }, agoraMesmo = (p: Parametro) => (novos.has(p.codigo) ? novos.get(p.codigo)! : base(p));
  const mudados = tudo.filter((p) => novos.has(p.codigo) && novos.get(p.codigo) !== base(p));
  async function submeter() {
    const vazio = tudo.find((p) => agoraMesmo(p) == null && !(p.opcional && !mudados.includes(p)));
    if (vazio) return setErro(`Falta escrever: ${vazio.nome}.`);
    if (!desde || desde < agora) return setErro("A data tem de ser de hoje em diante.");
    if (!mudados.length) return setErro("Ainda não mudaste nenhum valor.");
    const v = (c: string) => agoraMesmo(tudo.find((p) => p.codigo === c)!)!;
    if (v("P_ESTRUTURA") + v("P_MARGEM") >= 100) return setErro("A estrutura e a margem juntas têm de ficar abaixo de 100%.");
    if (!v("P_HORAS_SEM") || !v("P_SEM_ANO")) return setErro("As horas por semana e as semanas por ano não podem ser zero.");
    if (v("P_FERIAS") >= v("P_SEM_ANO")) return setErro("As férias não podem ser o ano inteiro.");
    setErro(null);
    await gravar.mutateAsync({ servico: "concierge", desde, valores: mudados.map((p) => ({ codigo: p.codigo, valor: paraGuardar(p, novos.get(p.codigo)!) })) }).then(voltar ?? fechar).catch((e) => setErro(mensagemErro(e)));
  }
  return (
    <JanelaForm larga titulo="Valores da casa" etiqueta="Portaria e concierge" descricao="Só a gerência vê e muda. Contam para os orçamentos que ainda não seguiram." gravarRotulo={mudados.length ? `Guardar ${mudados.length === 1 ? "1 valor" : `${mudados.length} valores`}` : "Guardar"} erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar}>
      <Campo id="pa-desde" rotulo="Passam a valer a partir de" ajuda={desde > agora ? `Até ${dataPorExtenso(desde)} continuam os de agora.` : "Começam a contar hoje."}><Input id="pa-desde" type="date" min={agora} value={desde} onChange={(e) => { if (e.target.value) setDesde(e.target.value); }} className="h-12 sm:w-56" /></Campo>
      {futuras.map((d) => (
        <div key={d} className={cn("flex flex-wrap items-center gap-3 rounded-3xl py-2 pl-5 pr-2", TOM.azul)}>
          <CalendarClock className="h-5 w-5 shrink-0" aria-hidden="true" /><p className="min-w-0 flex-1 basis-40 text-sm font-semibold">Já há valores marcados para {dataPorExtenso(d)}</p>
          <BotaoLigeiro type="button" onClick={() => setDesde(d)}>Ver</BotaoLigeiro><BotaoLigeiro type="button" disabled={tirar.isPending} aria-label={`Tirar os valores de ${dataPorExtenso(d)}`} onClick={() => tirar.mutate({ servico: "concierge", desde: d }, { onSuccess: () => { if (desde === d) setDesde(agora); }, onError: (e) => setErro(mensagemErro(e)) })} className="w-11 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
        </div>
      ))}
      {PARAMETROS.map((g) => (
        <section key={g.grupo} aria-label={g.grupo} className={cn(CARTAO, "p-4 sm:p-5")}>
          <h3 className="pb-1 text-lg font-bold">{g.grupo}</h3>
          <ul className="divide-y divide-border/60">
            {g.itens.map((p) => { const muda = novos.has(p.codigo) && novos.get(p.codigo) !== base(p), nota = [p.por, p.nota].filter(Boolean).join(". "); return (
              <li key={p.codigo} className="flex min-h-14 items-center justify-between gap-3 py-2">
                <label htmlFor={`pa-${p.codigo}`} className="min-w-0 text-[15px] font-semibold leading-snug">{p.nome}{nota ? <span className="block text-sm font-medium text-muted-foreground">{nota}</span> : null}</label>
                <Numero id={`pa-${p.codigo}`} rotulo={p.nome} sufixo={p.unidade} casas={p.unidade === "%" || p.unidade === "€" ? 2 : 1} max={p.codigo.startsWith("P_NOITE") ? 24 : p.unidade === "%" ? 300 : 100_000} fixo={muda} valor={agoraMesmo(p)} aoMudar={(n) => setNovos((m) => new Map(m).set(p.codigo, n))} className="w-36 shrink-0 [&_input]:pr-[4.75rem]" />
              </li>
            ); })}
          </ul>
        </section>
      ))}
      <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.neutro)}>A limpeza, a manutenção e a gestão de FM usam a mesma base. Os valores delas entram quando os tivermos.</p>
    </JanelaForm>
  );
}
