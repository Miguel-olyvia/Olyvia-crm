// BMLar Beta (18/12/2026): Tarefas, a área onde a BMG Services distribui o trabalho (especificação, secções 10 e 4.2). Só a mãe.
// Quatro atalhos com o número de cada um (sem técnico, hoje, em curso, feitas), os filtros recolhidos, a lista por dia e,
// ao abrir uma tarefa (também por ?tarefa=<id>), o detalhe com o ecrã «Atribuir técnico» (secção 10.3).
// Filtros no endereço: ?periodo=hoje|semana|28dias&servico=&edificio=&estado=<estado>|todos&tarefa=<id>.
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { LIMITE_TAREFAS, useGerarTarefas, useHojeLisboa, useNomesTarefas } from "@/hooks/bms/useTarefasBms";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { ESTADOS_TAREFA, type EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, ErroLeitura, Etiqueta, Pastilhas, Vazio } from "../pecas";
import { AvisoLeitura, CartaoTarefa } from "./pecasTarefas";
import { PainelTarefa } from "./PainelTarefa";
import {
  PERIODOS, agruparPorDia, filtrarTarefas, instantesDosDias, numerosTarefas, segundaDaSemana, somarDias, tituloDia,
  type FiltroLista, type Periodo,
} from "./regrasTarefas";

const ESTADO_OMISSAO: EstadoTarefa = "por_atribuir";
/** As quatro perguntas do dia a dia; o resto fica em «Filtrar». */
const ATALHOS = [
  { id: "atribuir", nome: "Sem técnico", numero: "porAtribuir", periodo: "28dias", estado: "por_atribuir" },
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
  const atalho = ATALHOS.find((v) => v.periodo === filtro.periodo && v.estado === (filtro.estado || "todos"))?.id ?? "";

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
          aoMudar={(id) => { const v = ATALHOS.find((x) => x.id === id)!; setParams((p) => { const n = new URLSearchParams(p); n.set("periodo", v.periodo); n.set("estado", v.estado); return n; }); }}
          opcoes={ATALHOS.map((v) => ({ id: v.id, nome: v.nome, n: isLoading ? undefined : numeros[v.numero] }))}
        />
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
            <p role="alert" className="rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">
              A mostrar as primeiras {LIMITE_TAREFAS} tarefas. Aperta o período ou os filtros.
            </p>
          ) : null}
          <AvisoLeitura erro={nomes.erro} texto="Não foi possível ler todos os nomes: algumas tarefas aparecem sem cliente, edifício ou ativo." />
          <p role="status" className="text-sm text-muted-foreground">{total === 1 ? "1 tarefa" : `${total} tarefas`}</p>
          {grupos.map((g) => (
            <section key={g.dia} aria-labelledby={`dia-${g.dia}`} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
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
