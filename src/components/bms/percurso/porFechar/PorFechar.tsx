// «Por fechar»: as propostas que ficaram sem resposta. Vê-se quanto está em aberto, e uma delas volta ao Pipeline com um toque.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Phone, RotateCcw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useGravarNegocio } from "@/hooks/bms/useBms";
import { usePorFechar } from "@/hooks/bms/usePorFecharBms";
import { NOME_SERVICO_DOCUMENTO, enderecoDropbox } from "@/lib/bms/arquivo";
import { cn } from "@/lib/utils";
import { diaMes } from "../../cobrancas/regrasCobrancas";
import { hoje } from "../../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Carregando, Chip, ChipServico, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "../../pecas";
import { GRUPOS_POR_FECHAR, anosDasPropostas, filtrar, negocioDaProposta, quantoDiz, totais, type DocumentoProposta, type FiltroPorFechar, type PorFechar as Linha } from "./regrasPorFechar";

const POR_VEZ = 24, dia = (d: string) => `${diaMes(d)} ${d.slice(0, 4)}`, semCentimos = (n: number) => `${Math.round(n).toLocaleString("pt-PT")} €`;

export function PorFechar({ podeEditar, abrirNegocio }: { podeEditar: boolean; abrirNegocio: (id: string) => void }) {
  const { lista, semArquivo, erro, refazer } = usePorFechar(true), gravar = useGravarNegocio(), agora = hoje();
  const [f, setF] = useState<FiltroPorFechar>({ grupo: "novo", texto: "", quando: "tudo", servico: "", ordem: "recente" }), [quantos, setQuantos] = useState(POR_VEZ), [aRetomar, setARetomar] = useState<string | null>(null);
  const mudar = (x: Partial<FiltroPorFechar>) => { setF((a) => ({ ...a, ...x })); setQuantos(POR_VEZ); };
  const vistas = useMemo(() => (lista ? filtrar(lista, f, agora) : []), [lista, f, agora]), anos = useMemo(() => anosDasPropostas(lista ?? []), [lista]), t = totais(vistas);
  if (semArquivo) return <Vazio titulo="Ainda não há propostas antigas" texto="Aparecem aqui depois de se importar o arquivo dos clientes." />;
  if (!lista) return erro ? <div className="space-y-4"><ErroLeitura erro={erro} /><BotaoSecundario onClick={refazer}>Tentar outra vez</BotaoSecundario></div> : <Carregando texto="A juntar as propostas…" />;
  const retomar = (x: Linha, d: DocumentoProposta) => { setARetomar(d.id); gravar.mutate({ dados: negocioDaProposta(x, d) }, { onSuccess: (n) => abrirNegocio(n.id), onSettled: () => setARetomar(null) }); };
  const numeros: { nome: string; valor: string; nota: string; tom: Tom }[] = [
    { nome: "Clientes", valor: String(t.clientes), nota: t.propostas === 1 ? "1 proposta" : `${t.propostas} propostas`, tom: "azul" },
    { nome: "Por mês", valor: semCentimos(t.mes), nota: "Na última proposta de cada um", tom: "menta" },
    { nome: "De uma vez", valor: semCentimos(t.vez), nota: t.semValor ? `${t.semValor} sem valor claro` : "Trabalhos pontuais", tom: "pessego" },
  ];
  return (
    <div className="space-y-5">
      {erro ? <ErroLeitura erro={erro} /> : null}
      <div className="space-y-2">
        <Pastilhas rotulo="Quem" valor={f.grupo} aoMudar={(grupo) => mudar({ grupo })} opcoes={GRUPOS_POR_FECHAR.map((g) => ({ id: g.id, nome: g.nome, n: lista.filter((x) => x.grupo === g.id).length }))} />
        <p className="pl-1 text-sm text-muted-foreground">{GRUPOS_POR_FECHAR.find((g) => g.id === f.grupo)!.explica}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {numeros.map((c, i) => <div key={c.nome} style={ordem(i)} className={cn("bms-entra min-w-0 rounded-[1.75rem] px-5 py-4", TOM[c.tom], i === 0 && "max-sm:col-span-2")}><dt className="text-sm font-semibold">{c.nome}</dt><dd className="text-xl font-bold leading-tight tabular-nums sm:text-2xl">{c.valor}</dd><dd className="text-sm font-medium">{c.nota}</dd></div>)}
      </dl>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Procurar nas propostas" placeholder="Cliente ou proposta" value={f.texto} onChange={(e) => mudar({ texto: e.target.value })} className="h-11 rounded-full border-0 bg-card pl-10 shadow-sm" />
        </div>
        <NativeSelect aria-label="De quando" value={f.quando} onValueChange={(quando) => mudar({ quando })} options={[{ value: "tudo", label: "De sempre" }, { value: "12m", label: "Últimos 12 meses" }, ...anos.map((a) => ({ value: a, label: a }))]} className="h-11 rounded-full border-0 bg-card shadow-sm" />
        <NativeSelect aria-label="Serviço" value={f.servico} onValueChange={(v) => mudar({ servico: v as FiltroPorFechar["servico"] })} options={[{ value: "", label: "Todos os serviços" }, ...Object.entries(NOME_SERVICO_DOCUMENTO).map(([value, label]) => ({ value, label }))]} className="h-11 rounded-full border-0 bg-card shadow-sm" />
        <NativeSelect aria-label="Ordem" value={f.ordem} onValueChange={(v) => mudar({ ordem: v as FiltroPorFechar["ordem"] })} options={[{ value: "recente", label: "Mais recentes primeiro" }, { value: "valor", label: "Maior valor por mês" }]} className="h-11 rounded-full border-0 bg-card shadow-sm" />
      </div>
      {vistas.length ? <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{vistas.slice(0, quantos).map((x, i) => <Cartao key={`${x.cliente.id}${x.grupo}`} x={x} i={i % POR_VEZ} podeEditar={podeEditar} aRetomar={aRetomar} retomar={(d) => retomar(x, d)} abrirNegocio={abrirNegocio} />)}</ul>
        : <Vazio titulo="Nada com este filtro" texto="Experimenta outro ano ou outro serviço." />}
      {vistas.length > quantos ? <div className="flex justify-center"><BotaoSecundario onClick={() => setQuantos((n) => n + POR_VEZ)}>Ver mais ({vistas.length - quantos})</BotaoSecundario></div> : null}
    </div>
  );
}

function Cartao({ x, i, podeEditar, aRetomar, retomar, abrirNegocio }: { x: Linha; i: number; podeEditar: boolean; aRetomar: string | null; retomar: (d: DocumentoProposta) => void; abrirNegocio: (id: string) => void }) {
  const [aberto, setAberto] = useState(false), ultima = x.propostas[0]!, outras = x.propostas.slice(1), c = x.cliente, tel = c.contacto_telefone?.replace(/[^\d+]/g, "");
  return (
    <li style={ordem(Math.min(i, 10))} className={cn(CARTAO, "bms-entra min-w-0 space-y-3 p-4")}>
      <div className="flex items-start justify-between gap-2">
        <Link to={`/bmg/clientes/${c.id}?sep=historico`} className="-my-1 flex min-h-11 min-w-0 items-center break-words text-lg font-bold leading-snug hover:text-primary [overflow-wrap:anywhere]">{c.nome}</Link>
        {x.negocioId ? <Chip tom="ok">No Pipeline</Chip> : null}
      </div>
      <Proposta d={ultima} />
      <div className="flex flex-wrap gap-2">
        {x.negocioId ? <BotaoSecundario onClick={() => abrirNegocio(x.negocioId!)}>Ver o negócio</BotaoSecundario>
          : podeEditar ? <BotaoPrincipal seta={false} disabled={aRetomar !== null} onClick={() => retomar(ultima)} aria-label={`Retomar: ${c.nome}`}><RotateCcw className="h-4 w-4" aria-hidden="true" />{aRetomar === ultima.id ? "A pôr…" : "Retomar"}</BotaoPrincipal> : null}
        {tel ? <BotaoSecundario asChild><a href={`tel:${tel}`} aria-label={`Ligar a ${c.nome}`}><Phone className="h-4 w-4" aria-hidden="true" />Ligar</a></BotaoSecundario> : null}
      </div>
      {outras.length ? <>
        <BotaoLigeiro type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="-ml-3"><ChevronDown className={cn("h-4 w-4 motion-safe:transition-transform", aberto && "rotate-180")} aria-hidden="true" />{outras.length === 1 ? "Mais 1 proposta" : `Mais ${outras.length} propostas`}</BotaoLigeiro>
        {aberto ? <ul className="bms-entra space-y-2">{outras.map((d) => <li key={d.id} className="space-y-1 rounded-2xl bg-[hsl(var(--cartao-dentro))] p-3"><Proposta d={d} />{podeEditar && !x.negocioId ? <BotaoLigeiro type="button" className="-ml-3" disabled={aRetomar !== null} onClick={() => retomar(d)} aria-label={`Retomar ${d.titulo}`}>Retomar esta</BotaoLigeiro> : null}</li>)}</ul> : null}
      </> : null}
    </li>
  );
}

function Proposta({ d }: { d: DocumentoProposta }) {
  const quanto = quantoDiz(d), endereco = enderecoDropbox(d);
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-sm text-muted-foreground">{d.data ? dia(d.data) : "Sem data"}</p>
      {endereco ? <a href={endereco} target="_blank" rel="noreferrer" className="-my-1 inline-flex min-h-11 max-w-full items-center gap-1.5 font-semibold text-primary hover:underline"><span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{d.titulo}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="sr-only">Abre na Dropbox</span></a>
        : <p className="font-semibold [overflow-wrap:anywhere]">{d.titulo}</p>}
      <p className="flex flex-wrap items-center justify-between gap-2"><span className="flex flex-wrap gap-1">{d.servicos.map((s) => (s === "jardim" || s === "fm" ? <Chip key={s}>{NOME_SERVICO_DOCUMENTO[s]}</Chip> : <ChipServico key={s} servico={s} curto />))}</span><span className="font-bold tabular-nums">{quanto || <span className="text-sm font-medium text-muted-foreground">Sem valor lido</span>}</span></p>
    </div>
  );
}
