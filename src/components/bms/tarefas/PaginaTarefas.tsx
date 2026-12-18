// BMLar Beta (18/12/2026): Tarefas, a área onde a BMG Services distribui o trabalho (especificação, secções 10 e 4.2). Só a mãe.
// Números do dia e da semana, filtros (período, serviço, edifício, estado; por omissão «Por atribuir» desta semana), a lista por dia e,
// ao abrir uma tarefa (também por ?tarefa=<id>), o detalhe com o ecrã «Atribuir técnico» (secção 10.3).
// Filtros no endereço: ?periodo=hoje|semana|28dias&servico=&edificio=&estado=<estado>|todos&tarefa=<id>.
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { LIMITE_TAREFAS, useGerarTarefas, useHojeLisboa, useNomesTarefas } from "@/hooks/bms/useTarefasBms";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { ESTADOS_TAREFA, type EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoSecundario, Cabecalho, Campo, Carregando, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { AvisoLeitura, CartaoTarefa } from "./pecasTarefas";
import { PainelTarefa } from "./PainelTarefa";
import {
  PERIODOS, agruparPorDia, filtrarTarefas, instantesDosDias, numerosTarefas, segundaDaSemana, somarDias, tituloDia,
  type FiltroLista, type Periodo,
} from "./regrasTarefas";

const ESTADO_OMISSAO: EstadoTarefa = "por_atribuir";

export function PaginaTarefas() {
  const { ehMae, pronto } = useEscopoBms();
  if (!pronto) return <Carregando />;
  if (!ehMae) {
    return (
      <div className="space-y-8">
        <Cabecalho etiqueta="Operação" titulo="Tarefas" />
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
    periodo: (PERIODOS.some((p) => p.id === params.get("periodo")) ? params.get("periodo") : "semana") as Periodo,
    servico: (SERVICOS.some((s) => s.id === params.get("servico")) ? params.get("servico") : "") as Servico | "",
    edificioId: params.get("edificio") ?? "",
    estado: params.get("estado") === "todos"
      ? ""
      : ((ESTADOS_TAREFA.some((e) => e.id === params.get("estado")) ? params.get("estado") : ESTADO_OMISSAO) as EstadoTarefa),
  };
  const tarefaAberta = params.get("tarefa");

  // Uma só leitura cobre os números e os três períodos: da segunda desta semana até ao mais longe de «fim da semana» e «hoje + 28».
  const seg = segundaDaSemana(hoje);
  const fimSemana = somarDias(seg, 7);
  const fim28 = somarDias(hoje, 28);
  const janela = instantesDosDias(seg, fim28 > fimSemana ? fim28 : fimSemana);
  const { data: tarefas, isLoading, error } = useTarefas({ de: janela.de, ate: janela.ate }, { refazerMs: 60_000 });
  const { data: edificios } = useEdificios();
  const nomes = useNomesTarefas(tarefas ?? []);
  const gerar = useGerarTarefas();

  const numeros = useMemo(() => numerosTarefas(tarefas ?? [], hoje), [tarefas, hoje]);
  const grupos = useMemo(
    () => agruparPorDia(filtrarTarefas(tarefas ?? [], filtro, hoje)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tarefas, hoje, filtro.periodo, filtro.servico, filtro.edificioId, filtro.estado],
  );

  const tudoAtribuidoNoPeriodo = filtro.estado === "por_atribuir" && filtro.periodo !== "28dias" && numeros.porAtribuir > 0;

  const mudar = (chave: string, valor: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (valor) n.set(chave, valor);
      else n.delete(chave);
      return n;
    });
  const abrir = (id: string | null) => mudar("tarefa", id ?? "");

  const total = grupos.reduce((s, g) => s + g.tarefas.length, 0);

  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta="Operação · Tarefas"
        titulo="Quem faz o quê."
        descricao="As tarefas das rotinas, dos pedidos e das avarias. Abre uma tarefa para escolher o técnico das três empresas."
        acoes={
          <BotaoSecundario type="button" onClick={() => gerar.mutate()} disabled={gerar.isPending} className="gap-2">
            <RefreshCw className={cn("h-4 w-4", gerar.isPending && "animate-spin")} aria-hidden="true" />
            {gerar.isPending ? "A gerar…" : "Gerar as tarefas das rotinas"}
          </BotaoSecundario>
        }
      />

      <div className="grid grid-cols-2 border-y border-border sm:grid-cols-4">
        {[
          { r: "Por atribuir", v: numeros.porAtribuir, acao: () => setParams(new URLSearchParams({ periodo: "28dias", estado: "por_atribuir" })) },
          { r: "Hoje", v: numeros.hoje, acao: () => setParams(new URLSearchParams({ periodo: "hoje", estado: "todos" })) },
          { r: "Em curso agora", v: numeros.emCursoAgora, acao: () => setParams(new URLSearchParams({ periodo: "semana", estado: "em_curso" })) },
          { r: "Concluídas esta semana", v: numeros.concluidasSemana, acao: () => setParams(new URLSearchParams({ periodo: "semana", estado: "concluida" })) },
        ].map((k, i) => (
          <button
            key={k.r}
            type="button"
            onClick={k.acao}
            aria-label={`${k.r}: ${isLoading ? "a carregar" : k.v}. Mostrar estas tarefas.`}
            className={cn(
              "min-h-11 p-4 text-left transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              i > 0 && "border-l border-border",
              i === 2 && "max-sm:border-l-0 max-sm:border-t",
              i === 3 && "max-sm:border-t",
            )}
          >
            <Etiqueta>{k.r}</Etiqueta>
            <span className="bms-titulo mt-1 block text-2xl font-semibold">{isLoading ? "…" : k.v}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Campo id="t-periodo" rotulo="Período">
          <NativeSelect id="t-periodo" value={filtro.periodo} onValueChange={(v) => mudar("periodo", v)}
            options={PERIODOS.map((p) => ({ value: p.id, label: p.nome }))} className="h-11 rounded-none" />
        </Campo>
        <Campo id="t-estado" rotulo="Estado">
          <NativeSelect id="t-estado" value={filtro.estado || "todos"} onValueChange={(v) => mudar("estado", v === ESTADO_OMISSAO ? "" : v)}
            options={[{ value: "todos", label: "Todos os estados" }, ...ESTADOS_TAREFA.map((e) => ({ value: e.id, label: e.nome }))]}
            className="h-11 rounded-none" />
        </Campo>
        <Campo id="t-servico" rotulo="Serviço">
          <NativeSelect id="t-servico" value={filtro.servico || "todos"} onValueChange={(v) => mudar("servico", v === "todos" ? "" : v)}
            options={[{ value: "todos", label: "Todos os serviços" }, ...SERVICOS.map((s) => ({ value: s.id, label: `${s.nome} (${s.empresa})` }))]}
            className="h-11 rounded-none" />
        </Campo>
        <Campo id="t-edificio" rotulo="Edifício">
          <NativeSelect id="t-edificio" value={filtro.edificioId || "todos"} onValueChange={(v) => mudar("edificio", v === "todos" ? "" : v)}
            options={[{ value: "todos", label: "Todos os edifícios" }, ...(edificios ?? []).map((e) => ({ value: e.id, label: e.nome }))]}
            className="h-11 rounded-none" />
        </Campo>
      </div>

      {isLoading ? <Carregando texto="A carregar as tarefas…" /> : error ? <ErroLeitura erro={error} /> : total === 0 ? (
        <Vazio
          titulo={tudoAtribuidoNoPeriodo ? "Neste período está tudo atribuído." : filtro.estado === "por_atribuir" ? "Não há tarefas por atribuir." : "Não há tarefas com estes filtros."}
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
          {(tarefas ?? []).length >= LIMITE_TAREFAS ? (
            <p role="alert" className="border border-warning/60 bg-warning/10 p-3 text-sm">
              A mostrar as primeiras {LIMITE_TAREFAS} tarefas. Aperta o período ou os filtros.
            </p>
          ) : null}
          <AvisoLeitura erro={nomes.erro} texto="Não foi possível ler todos os nomes: algumas tarefas aparecem sem cliente, edifício ou ativo." />
          <p role="status" className="text-sm text-muted-foreground">{total === 1 ? "1 tarefa" : `${total} tarefas`}</p>
          {grupos.map((g) => (
            <section key={g.dia} aria-labelledby={`dia-${g.dia}`} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground pb-2">
                <h2 id={`dia-${g.dia}`} className="text-xl font-semibold">{tituloDia(g.dia, hoje)}</h2>
                <Etiqueta>{g.tarefas.length === 1 ? "1 tarefa" : `${g.tarefas.length} tarefas`}</Etiqueta>
              </div>
              <ul className="space-y-2">
                {g.tarefas.map((t) => (
                  <li key={t.id}><CartaoTarefa tarefa={t} nomes={nomes} abrir={() => abrir(t.id)} /></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {tarefaAberta ? <PainelTarefa id={tarefaAberta} fechar={() => abrir(null)} /> : null}
    </div>
  );
}
