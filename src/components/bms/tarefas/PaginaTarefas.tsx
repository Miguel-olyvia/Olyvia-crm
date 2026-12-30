// BMLar Beta (18/12/2026): Tarefas, a área onde a BMG Services distribui o trabalho (especificação, secções 10 e 4.2). Só a mãe.
// Cinco atalhos com o número de cada um (sem técnico, com técnico, hoje, em curso, feitas), os filtros recolhidos, a lista por dia e,
// ao abrir uma tarefa (também por ?tarefa=<id>), o detalhe com o ecrã «Atribuir técnico» (secção 10.3).
// Filtros no endereço: ?periodo=hoje|semana|28dias&servico=&edificio=&estado=<estado>|todos&tarefa=<id>.
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, Network, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useEdificios, useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useGerarTarefas, useHojeLisboa, useNomesTarefas } from "@/hooks/bms/useTarefasBms";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { ESTADOS_TAREFA, type EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, ErroLeitura, Etiqueta, Pastilhas, Vazio } from "../pecas";
import { MostrarMais } from "../clientes/ClientesDaEmpresa";
import { casaCom } from "../clientes/regrasClientes";
import { EscolherVarios } from "../agenda/EscolherVarios";
import { lerLista, opcoesClientes, passaNoFiltro } from "../agenda/regrasTrabalhos";
import { AvisoLeitura, CartaoTarefa } from "./pecasTarefas";
import { PainelTarefa } from "./PainelTarefa";
import {
  PERIODOS, agruparPorDia, filtrarTarefas, instantesDosDias, numerosTarefas, segundaDaSemana, somarDias, tituloDia,
  type FiltroLista, type Periodo,
} from "./regrasTarefas";

const ESTADO_OMISSAO: EstadoTarefa = "por_atribuir";
/** Quantas se mostram de cada vez: com todos os clientes são mais de mil nos 28 dias. */
const MOSTRA = 50;
/** As cinco perguntas do dia a dia; o resto fica em «Filtrar». */
const ATALHOS = [
  { id: "atribuir", nome: "Sem técnico", numero: "porAtribuir", periodo: "28dias", estado: "por_atribuir" },
  { id: "com", nome: "Com técnico", numero: "atribuidas", periodo: "28dias", estado: "atribuida" },
  { id: "hoje", nome: "Hoje", numero: "hoje", periodo: "hoje", estado: "todos" },
  { id: "curso", nome: "Em curso", numero: "emCursoAgora", periodo: "semana", estado: "em_curso" },
  { id: "feitas", nome: "Feitas", numero: "concluidasSemana", periodo: "semana", estado: "concluida" },
] as const;

export function PaginaTarefas() {
  const { ehMae, pronto } = useEscopoBms();
  if (!pronto) return <Carregando />;
  if (!ehMae) {
    return (
      <div className="space-y-8">
        <Cabecalho titulo="Tarefas" />
        <Vazio
          titulo="Só a BMG Services atribui técnicos."
          texto="As tarefas dos técnicos desta empresa estão na Agenda, só para ver. Quem escolhe o técnico de cada tarefa é a BMG Services."
        />
      </div>
    );
  }
  return <TarefasDaMae />;
}

function TarefasDaMae() {
  const [params, setParams] = useSearchParams();
  const hoje = useHojeLisboa();
  const filtro: FiltroLista = {
    periodo: (PERIODOS.some((p) => p.id === params.get("periodo")) ? params.get("periodo") : "28dias") as Periodo,
    servico: (SERVICOS.some((s) => s.id === params.get("servico")) ? params.get("servico") : "") as Servico | "",
    edificioId: params.get("edificio") ?? "",
    estado: params.get("estado") === "todos"
      ? ""
      : ((ESTADOS_TAREFA.some((e) => e.id === params.get("estado")) ? params.get("estado") : ESTADO_OMISSAO) as EstadoTarefa),
  };
  const tarefaAberta = params.get("tarefa");
  const [filtrar, setFiltrar] = useState(!!filtro.servico || !!filtro.edificioId);
  const [procura, setProcura] = useState(""), [ate, setAte] = useState(MOSTRA);
  const atalho = ATALHOS.find((v) => v.periodo === filtro.periodo && v.estado === (filtro.estado || "todos"))?.id ?? "";

  // Uma só leitura cobre os números e os três períodos: da segunda desta semana até ao mais longe de «fim da semana» e «hoje + 28».
  const seg = segundaDaSemana(hoje);
  const fimSemana = somarDias(seg, 7);
  const fim28 = somarDias(hoje, 28);
  const janela = instantesDosDias(seg, fim28 > fimSemana ? fim28 : fimSemana);
  const { data: tarefas, isLoading, error } = useTarefas({ de: janela.de, ate: janela.ate }, { refazerMs: 3 * 60_000 });
  const { data: edificios } = useEdificios();
  const nomes = useNomesTarefas(tarefas ?? []);
  const gerar = useGerarTarefas();

  // empresas e clientes contam para tudo, também para os números dos atalhos
  const emps = params.get("empresas"), clis = params.get("clientes"), { data: empresas } = useSubempresas(), { data: tecnicos } = useTecnicosBeta();
  const doFiltro = useMemo(() => {
    const f = { empresas: lerLista(emps), clientes: lerLista(clis), quem: "todas" as const }, de = new Map((tecnicos ?? []).map((t) => [t.pessoa_id, t.empresa_id]));
    return (tarefas ?? []).filter((t) => passaNoFiltro(t, f, de));
  }, [tarefas, tecnicos, emps, clis]);
  const numeros = useMemo(() => numerosTarefas(doFiltro, hoje), [doFiltro, hoje]);
  const filtradas = useMemo(
    () => filtrarTarefas(doFiltro, filtro, hoje),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doFiltro, hoje, filtro.periodo, filtro.servico, filtro.edificioId, filtro.estado],
  );
  const achadas = procura.trim() ? filtradas.filter((t) => casaCom(procura, [t.titulo, t.tecnico_nome, nomes.cliente.get(t.cliente_id), nomes.edificio.get(t.edificio_id)?.nome, nomes.edificio.get(t.edificio_id)?.morada])) : filtradas;
  const total = achadas.length, porDia = new Map(agruparPorDia(achadas).map((g) => [g.dia, g.tarefas.length])), grupos = agruparPorDia(achadas.slice(0, ate));

  const tudoAtribuidoNoPeriodo = filtro.estado === "por_atribuir" && filtro.periodo !== "28dias" && numeros.porAtribuir > 0;

  const mudar = (chave: string, valor: string) => {
    if (chave !== "tarefa") setAte(MOSTRA);
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (valor) n.set(chave, valor);
      else n.delete(chave);
      return n;
    });
  };
  const abrir = (id: string | null) => mudar("tarefa", id ?? "");

  return (
    <div className="space-y-6">
      <Cabecalho
        titulo="Tarefas"
        descricao="Toca numa tarefa para escolher o técnico."
        acoes={
          <BotaoSecundario type="button" onClick={() => gerar.mutate()} disabled={gerar.isPending}>
            <RefreshCw className={cn("h-4 w-4", gerar.isPending && "animate-spin")} aria-hidden="true" />
            {gerar.isPending ? "A gerar…" : "Gerar das rotinas"}
          </BotaoSecundario>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Pastilhas
          rotulo="Que tarefas" valor={atalho}
          aoMudar={(id) => { const v = ATALHOS.find((x) => x.id === id)!; setAte(MOSTRA); setParams((p) => { const n = new URLSearchParams(p); n.set("periodo", v.periodo); n.set("estado", v.estado); return n; }); }}
          opcoes={ATALHOS.map((v) => ({ id: v.id, nome: v.nome, n: isLoading ? undefined : numeros[v.numero] }))}
        />
        <div className="relative w-full min-w-0 sm:w-72">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Procurar nas tarefas" placeholder="Cliente, edifício ou técnico" value={procura} onChange={(e) => { setProcura(e.target.value); setAte(MOSTRA); }} className="h-12 rounded-full border-0 bg-card pl-11 shadow-cartao" />
        </div>
        <EscolherVarios todos="Empresas" muitos="empresas" Icone={Network} opcoes={(empresas ?? []).map((e) => ({ id: e.id, nome: e.nome }))} escolhidos={lerLista(emps)} aoMudar={(x) => mudar("empresas", x.join(","))} />
        <EscolherVarios todos="Clientes" muitos="clientes" Icone={Building2} opcoes={opcoesClientes(tarefas ?? [], nomes.cliente, lerLista(clis))} escolhidos={lerLista(clis)} aoMudar={(x) => mudar("clientes", x.join(","))} nota="Só os clientes com trabalho nas próximas quatro semanas." />
        <BotaoLigeiro type="button" aria-expanded={filtrar} onClick={() => setFiltrar((v) => !v)}><SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Filtrar</BotaoLigeiro>
      </div>

      {filtrar ? (
        <div className={cn(CARTAO, "bms-entra grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4")}>
          <Campo id="t-periodo" rotulo="Período">
            <NativeSelect id="t-periodo" value={filtro.periodo} onValueChange={(v) => mudar("periodo", v)} options={PERIODOS.map((p) => ({ value: p.id, label: p.nome }))} className="h-11" />
          </Campo>
          <Campo id="t-estado" rotulo="Estado">
            <NativeSelect id="t-estado" value={filtro.estado || "todos"} onValueChange={(v) => mudar("estado", v === ESTADO_OMISSAO ? "" : v)}
              options={[{ value: "todos", label: "Todos os estados" }, ...ESTADOS_TAREFA.map((e) => ({ value: e.id, label: e.nome }))]} className="h-11" />
          </Campo>
          <Campo id="t-servico" rotulo="Serviço">
            <NativeSelect id="t-servico" value={filtro.servico || "todos"} onValueChange={(v) => mudar("servico", v === "todos" ? "" : v)}
              options={[{ value: "todos", label: "Todos os serviços" }, ...SERVICOS.map((s) => ({ value: s.id, label: `${s.nome} (${s.empresa})` }))]} className="h-11" />
          </Campo>
          <Campo id="t-edificio" rotulo="Edifício">
            <NativeSelect id="t-edificio" value={filtro.edificioId || "todos"} onValueChange={(v) => mudar("edificio", v === "todos" ? "" : v)}
              options={[{ value: "todos", label: "Todos os edifícios" }, ...(edificios ?? []).map((e) => ({ value: e.id, label: e.nome }))]} className="h-11" />
          </Campo>
        </div>
      ) : null}

      {isLoading ? <Carregando texto="A carregar as tarefas…" /> : error ? <ErroLeitura erro={error} /> : total === 0 ? (
        procura.trim() && filtradas.length ? <Vazio titulo="Não se encontrou nada." acao={<BotaoSecundario type="button" onClick={() => setProcura("")}>Limpar a procura</BotaoSecundario>} /> : <Vazio
          titulo={tudoAtribuidoNoPeriodo ? "Neste período está tudo atribuído." : filtro.estado === "por_atribuir" ? "Não há tarefas por atribuir." : filtro.estado === "atribuida" ? "Ainda não há tarefas com técnico." : "Não há tarefas com estes filtros."}
          texto={
            tudoAtribuidoNoPeriodo
              ? `Há ${numeros.porAtribuir} por atribuir nos próximos 28 dias.`
              : (tarefas ?? []).length === 0
              ? "As tarefas nascem das rotinas dos contratos, dos pedidos aceites e das avarias. Se já há rotinas ativas, gera as tarefas em falta."
              : "Muda o período ou o estado para ver outras tarefas."
          }
          acao={tudoAtribuidoNoPeriodo ? (
            <BotaoSecundario type="button" onClick={() => mudar("periodo", "28dias")}>Ver as {numeros.porAtribuir} por atribuir</BotaoSecundario>
          ) : (tarefas ?? []).length === 0 ? (
            <BotaoSecundario type="button" onClick={() => gerar.mutate()} disabled={gerar.isPending}>Gerar as tarefas das rotinas</BotaoSecundario>
          ) : undefined}
        />
      ) : (
        <div className="space-y-8">
          <AvisoLeitura erro={nomes.erro} texto="Não foi possível ler todos os nomes: algumas tarefas aparecem sem cliente, edifício ou ativo." />
          <p role="status" className="text-sm text-muted-foreground">{total === 1 ? "1 tarefa" : `${total} tarefas`}{filtro.estado === "por_atribuir" && total > MOSTRA ? ". Para não as dares uma a uma, escolhe um técnico fixo na avença do cliente." : null}</p>
          {grupos.map((g) => (
            <section key={g.dia} aria-labelledby={`dia-${g.dia}`} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <h2 id={`dia-${g.dia}`} className="text-xl font-semibold">{tituloDia(g.dia, hoje)}</h2>
                <Etiqueta>{porDia.get(g.dia) === 1 ? "1 tarefa" : `${porDia.get(g.dia) ?? 0} tarefas`}</Etiqueta>
              </div>
              <ul className="space-y-2">
                {g.tarefas.map((t) => (
                  <li key={t.id}><CartaoTarefa tarefa={t} nomes={nomes} abrir={() => abrir(t.id)} /></li>
                ))}
              </ul>
            </section>
          ))}
          <MostrarMais total={total} ate={ate} aoMostrar={() => setAte((x) => x + MOSTRA)} />
        </div>
      )}

      {tarefaAberta ? <PainelTarefa id={tarefaAberta} fechar={() => abrir(null)} irPara={abrir} /> : null}
    </div>
  );
}
