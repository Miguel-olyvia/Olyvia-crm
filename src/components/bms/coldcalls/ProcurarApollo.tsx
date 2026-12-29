// Procurar pessoas no Apollo e pô-las na lista. Procurar e juntar não gasta créditos; só se gasta ao pedir o email ou o telemóvel de alguém.
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Mail, Phone, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { procurarNoApollo, useApolloLigado, useJuntarFrios, type ErroApollo, type ResultadoProcura } from "@/hooks/bms/useColdCallsBms";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Campo, Carregando, Chip, ErroLeitura, MaisDetalhes, Vazio, ordem } from "../pecas";
import { CARGOS, LOCAIS, NOME_ESTADO, PROCURA_VAZIA, SETORES, TAMANHOS, pedidoDaProcura, type FormProcura } from "./regrasColdCalls";

function Escolhas({ rotulo, opcoes, escolhidas, tocar }: { rotulo: string; opcoes: readonly { id: string; nome: string }[]; escolhidas: readonly string[]; tocar: (id: string) => void }) {
  return (
    <div className="space-y-2"><p className="pl-1 text-sm font-semibold">{rotulo}</p>
      <div role="group" aria-label={rotulo} className="flex flex-wrap gap-2">{opcoes.map((o) => { const sim = escolhidas.includes(o.id); return <button key={o.id} type="button" aria-pressed={sim} onClick={() => tocar(o.id)} className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[15px] font-bold", sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-foreground")}>{sim ? <Check className="h-4 w-4" aria-hidden="true" /> : null}{o.nome}</button>; })}</div>
    </div>
  );
}
const troca = (l: string[], v: string): string[] => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);

export function ProcurarApollo({ aoJuntar }: { aoJuntar: () => void }) {
  const id = useId(), { org } = useEscopoBms(), ligado = useApolloLigado(true), juntar = useJuntarFrios();
  const [f, setF] = useState<FormProcura>(PROCURA_VAZIA), [mais, setMais] = useState(false), [escolhidos, setEscolhidos] = useState<string[]>([]), [feita, setFeita] = useState<{ r: ResultadoProcura; pedido: Record<string, unknown> } | null>(null);
  const procurar = useMutation({ mutationFn: async (v: { pedido: Record<string, unknown>; pagina: number }) => ({ r: await procurarNoApollo(org!, v.pedido, v.pagina), pedido: v.pedido, pagina: v.pagina }),
    // a página seguinte junta-se por baixo; a mesma pessoa nunca aparece duas vezes
    onSuccess: (n) => { if (n.pagina === 1) setEscolhidos([]); setFeita((a) => (n.pagina === 1 || !a ? { r: n.r, pedido: n.pedido } : { pedido: n.pedido, r: { ...n.r, pessoas: [...a.r.pessoas, ...n.r.pessoas.filter((p) => !a.r.pessoas.some((x) => x.id === p.id))] } })); } });
  const pedido = pedidoDaProcura(f), pessoas = feita?.r.pessoas ?? [], livres = pessoas.filter((p) => !p.na_lista), todos = livres.length > 0 && livres.every((p) => escolhidos.includes(p.id));
  const juntarJa = () => juntar.mutateAsync({ pessoas: pessoas.filter((p) => escolhidos.includes(p.id)) }).then((r) => {
    toast({ title: r.juntas === 1 ? "1 pessoa na lista" : `${r.juntas} pessoas na lista` });
    setFeita((a) => a && { ...a, r: { ...a.r, pessoas: a.r.pessoas.map((p) => (escolhidos.includes(p.id) ? { ...p, na_lista: "por_ligar" as const } : p)) } }); setEscolhidos([]);
  }, () => undefined);
  if (ligado.isLoading) return <Carregando texto="A ver se o Apollo está ligado…" />;
  const codigo = (ligado.error as ErroApollo | null)?.codigo;
  if (ligado.data === false || codigo === "por_publicar" || codigo === "por_ligar") return <Vazio titulo="Falta ligar o Apollo" texto={ligado.data === false ? "Falta gravar a chave do Apollo no Supabase, com o nome APOLLO_API_KEY." : "Falta publicar a função bmg-apollo no Supabase."} acao={<BotaoSecundario onClick={() => void ligado.refetch()}>Ver outra vez</BotaoSecundario>} />;
  if (ligado.error) return <div className="space-y-4"><ErroLeitura erro={{ message: mensagemErro(ligado.error) }} /><BotaoSecundario onClick={() => void ligado.refetch()}>Tentar outra vez</BotaoSecundario></div>;
  return (
    <div className="space-y-6">
      <form onSubmit={(e) => { e.preventDefault(); if (pedido) procurar.mutate({ pedido, pagina: 1 }); }} className={cn(CARTAO, "bms-entra space-y-5 p-5 sm:p-6")}>
        <Escolhas rotulo="Quem" opcoes={CARGOS.map((c) => ({ id: c.nome, nome: c.nome }))} escolhidas={f.cargos} tocar={(v) => setF((a) => ({ ...a, cargos: troca(a.cargos, v) }))} />
        <Escolhas rotulo="Onde" opcoes={LOCAIS.map((c) => ({ id: c.valor, nome: c.nome }))} escolhidas={f.locais} tocar={(v) => setF((a) => ({ ...a, locais: v === "Portugal" ? troca(a.locais, v).filter((x) => x === "Portugal") : troca(a.locais, v).filter((x) => x !== "Portugal") }))} />
        <MaisDetalhes rotulo="Mais filtros" aberto={mais} aoMudar={setMais}>
          <Escolhas rotulo="Setor" opcoes={SETORES.map((c) => ({ id: c.valor, nome: c.nome }))} escolhidas={f.setores} tocar={(v) => setF((a) => ({ ...a, setores: troca(a.setores, v) }))} />
          <Escolhas rotulo="Tamanho da empresa" opcoes={TAMANHOS.map((c) => ({ id: c.valor, nome: c.nome }))} escolhidas={f.tamanhos} tocar={(v) => setF((a) => ({ ...a, tamanhos: troca(a.tamanhos, v) }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id={`${id}c`} rotulo="Outro cargo"><Input id={`${id}c`} value={f.outroCargo} maxLength={100} onChange={(e) => setF((a) => ({ ...a, outroCargo: e.target.value }))} className="h-12" /></Campo>
            <Campo id={`${id}p`} rotulo="Empresa ou palavra"><Input id={`${id}p`} value={f.palavra} maxLength={100} onChange={(e) => setF((a) => ({ ...a, palavra: e.target.value }))} className="h-12" /></Campo>
          </div>
        </MaisDetalhes>
        <div className="flex flex-wrap items-center gap-4"><BotaoPrincipal type="submit" disabled={!pedido || procurar.isPending} className="h-14 px-7 text-lg max-sm:w-full"><Search className="h-5 w-5" aria-hidden="true" />{procurar.isPending ? "A procurar…" : "Procurar"}</BotaoPrincipal><p className="text-[15px] text-muted-foreground">{pedido ? "Procurar não gasta créditos." : "Escolhe quem procuras."}</p></div>
      </form>
      {procurar.error ? <p role="alert" className="rounded-3xl bg-[hsl(var(--bms-rosa))] p-4 font-semibold text-[hsl(var(--bms-rosa-t))]">{mensagemErro(procurar.error)}</p> : null}
      {feita && !pessoas.length ? <Vazio titulo="Ninguém com estes filtros" texto="Tenta outro cargo ou uma zona maior." /> : null}
      {pessoas.length ? (
        <section aria-label="Resultados" className="space-y-4 pb-24">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-semibold">{feita!.r.total.toLocaleString("pt-PT")} {feita!.r.total === 1 ? "pessoa" : "pessoas"}</h2>
            {livres.length ? <BotaoSecundario type="button" onClick={() => setEscolhidos(todos ? [] : livres.map((p) => p.id))}>{todos ? "Não escolher nenhuma" : `Escolher as ${livres.length}`}</BotaoSecundario> : null}</div>
          <ul className="grid gap-3 lg:grid-cols-2">{pessoas.map((p, i) => {
            const sim = escolhidos.includes(p.id);
            return (
              <li key={p.id} style={ordem(i % 25)} className="bms-entra">
                <button type="button" aria-pressed={sim} disabled={!!p.na_lista} onClick={() => setEscolhidos((l) => troca(l, p.id))} className={cn(CARTAO, "bms-mola flex h-full w-full items-center gap-4 p-4 text-left", sim && "ring-[3px] ring-primary", p.na_lista && "opacity-70")}>
                  <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full text-lg font-bold", sim ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground")}>{sim ? <Check className="h-6 w-6" aria-hidden="true" /> : <span aria-hidden="true">{p.nome.charAt(0).toUpperCase()}</span>}</span>
                  <span className="min-w-0 flex-1"><span className="block break-words text-lg font-bold leading-tight">{p.nome}</span><span className="block break-words text-[15px] text-muted-foreground">{[p.cargo, p.empresa].filter(Boolean).join(" · ")}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">{p.na_lista ? <Chip tom={NOME_ESTADO[p.na_lista].tom}>{p.na_lista === "nao_ligar" ? "Não contactar" : "Já na lista"}</Chip> : null}{p.tem_email ? <Chip><Mail className="h-3 w-3" aria-hidden="true" />Tem email</Chip> : null}{p.tem_telemovel ? <Chip tom="ok"><Phone className="h-3 w-3" aria-hidden="true" />Tem telemóvel</Chip> : null}</span></span>
                </button>
              </li>
            );
          })}</ul>
          {pessoas.length < feita!.r.total && feita!.r.pagina < 500 ? <BotaoSecundario type="button" disabled={procurar.isPending} onClick={() => procurar.mutate({ pedido: feita!.pedido, pagina: feita!.r.pagina + 1 })}>{procurar.isPending ? "A procurar…" : "Ver mais"}</BotaoSecundario> : null}
        </section>
      ) : null}
      {escolhidos.length ? <div className="sticky bottom-4 z-10 flex justify-center"><BotaoPrincipal type="button" disabled={juntar.isPending} onClick={() => void juntarJa()} className="bms-entra h-14 px-7 text-lg shadow-lg">{juntar.isPending ? "A juntar…" : `Pôr ${escolhidos.length} na lista`}</BotaoPrincipal></div>
        : pessoas.some((p) => p.na_lista === "por_ligar") && feita ? <div className="flex justify-center"><BotaoSecundario type="button" onClick={aoJuntar}>Ver a lista</BotaoSecundario></div> : null}
      {juntar.error && !juntar.isPending ? <p role="alert" className="rounded-3xl bg-[hsl(var(--bms-rosa))] p-4 font-semibold text-[hsl(var(--bms-rosa-t))]">{mensagemErro(juntar.error)}</p> : null}
    </div>
  );
}
