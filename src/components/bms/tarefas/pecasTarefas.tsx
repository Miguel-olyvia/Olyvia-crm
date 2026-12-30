// BMLar Beta (18/12/2026): as peças partilhadas pelas Tarefas e pela Agenda: etiquetas de estado e de origem, o cartão da tarefa e o
// bloco de dados do detalhe. O aspeto vem de pecas.tsx.
import { AlertTriangle, Building2, Clock, UserRound } from "lucide-react";
import { mensagemErro } from "@/hooks/bms/useBms";
import { NOME_ESTADO_TAREFA, type EstadoTarefa, type OrigemTarefa, type Tarefa } from "@/lib/bms/tiposOperacao";
import type { NomesTarefas } from "@/hooks/bms/useTarefasBms";
import { cn } from "@/lib/utils";
import { Chip, ChipServico, Dados } from "../pecas";
import { NOME_ORIGEM, diaPorExtenso, diaLisboa, duracaoTexto, horaLisboa, nomeDiaSemana, nomeServico, ondeTexto, textoIntervalo } from "./regrasTarefas";


const TOM_ESTADO: Record<EstadoTarefa, "neutro" | "azul" | "alerta" | "ok" | "aviso"> = {
  por_atribuir: "aviso",
  atribuida: "azul",
  em_curso: "azul",
  concluida: "ok",
  cancelada: "neutro",
};

export function ChipEstado({ estado }: { estado: EstadoTarefa }) {
  return <Chip tom={TOM_ESTADO[estado]}>{NOME_ESTADO_TAREFA[estado]}</Chip>;
}

export function ChipOrigem({ origem }: { origem: OrigemTarefa }) {
  return <Chip tom={origem === "avaria" ? "alerta" : "neutro"}>{NOME_ORIGEM[origem]}</Chip>;
}

/** Uma linha de aviso quando uma leitura auxiliar falhou (os dados aparecem incompletos, nunca em silêncio). */
export function AvisoLeitura({ erro, texto }: { erro: unknown; texto: string }) {
  if (!erro) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
      <span>{texto} {mensagemErro(erro)}</span>
    </p>
  );
}

/** Sem maiúsculas nem acentos, para comparar nomes. */
const semAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** O cartão de uma tarefa na lista (um botão que abre o detalhe). */
export function CartaoTarefa({ tarefa: t, nomes, abrir, equipa }: { tarefa: Tarefa; nomes: NomesTarefas; abrir: () => void; /** «1 de 2 técnicos», quando vão vários. */ equipa?: string }) {
  const ativo = t.ativo_id ? nomes.ativo.get(t.ativo_id) : null;
  return (
    <button
      type="button"
      onClick={abrir}
      className="grid min-h-11 w-full grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-3xl bg-card shadow-cartao p-3 text-left bms-mola bms-levanta sm:grid-cols-[5.5rem_minmax(0,1fr)_auto] sm:p-4"
    >
      <span className="block">
        <span className="bms-titulo block text-xl font-semibold leading-none">{horaLisboa(t.inicio_previsto)}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{duracaoTexto(t.duracao_min)}</span>
      </span>
      <span className="block min-w-0">
        <span className="block break-words font-semibold">{t.titulo}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
          <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{ondeTexto(t, nomes)}</span>
        </span>
        {ativo ? <span className="mt-0.5 block truncate text-sm text-muted-foreground">Ativo: {ativo}</span> : null}
        <span className="mt-2 flex flex-wrap items-center gap-1">
          <ChipServico servico={t.servico} />
          <ChipOrigem origem={t.origem} />
          {equipa ? <Chip tom="lilas">{equipa}</Chip> : null}
          {t.especialidade && semAcentos(t.especialidade) !== semAcentos(nomeServico(t.servico)) ? <Chip>{t.especialidade}</Chip> : null}
          <span className="sm:hidden"><ChipEstado estado={t.estado} /></span>
        </span>
      </span>
      <span className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1 sm:flex-col sm:items-end sm:justify-between">
        <span className="hidden sm:inline"><ChipEstado estado={t.estado} /></span>
        <span className={cn("inline-flex min-w-0 items-center gap-1", t.tecnico_pessoa_id ? "font-semibold" : "text-warning-text")}>
          <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{t.tecnico_pessoa_id ? t.tecnico_nome ?? "Técnico" : "Por atribuir"}</span>
        </span>
      </span>
    </button>
  );
}

/** O bloco de dados do detalhe de uma tarefa. */
export function DadosTarefa({ tarefa: t, nomes }: { tarefa: Tarefa; nomes: NomesTarefas }) {
  const dia = diaLisboa(t.inicio_previsto);
  const edificio = nomes.edificio.get(t.edificio_id);
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-[15px]">
        <Clock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span>
          {nomeDiaSemana(dia)}, {diaPorExtenso(dia)}, {textoIntervalo(t)} ({duracaoTexto(t.duracao_min)})
        </span>
      </p>
      <div className="flex flex-wrap gap-1">
        <ChipEstado estado={t.estado} />
        <ChipServico servico={t.servico} />
        <ChipOrigem origem={t.origem} />
      </div>
      <Dados
        linhas={[
          { rotulo: "Cliente", valor: nomes.cliente.get(t.cliente_id) ?? "" },
          { rotulo: "Edifício", valor: edificio ? [edificio.nome, edificio.morada].filter(Boolean).join(", ") : "" },
          { rotulo: "Ativo", valor: t.ativo_id ? nomes.ativo.get(t.ativo_id) ?? "" : "" },
          { rotulo: "Especialidade", valor: t.especialidade ?? "" },
          { rotulo: "Técnico", valor: t.tecnico_pessoa_id ? t.tecnico_nome ?? "Técnico" : "Por atribuir" },
          { rotulo: "Ordem vista", valor: t.recebida_em ? `${horaLisboa(t.recebida_em)}, ${diaPorExtenso(diaLisboa(t.recebida_em))}` : t.estado === "atribuida" && t.recebida_em === null ? "Ainda não" : "" },
          { rotulo: "O que fazer", valor: t.descricao ?? "" },
          ...(t.estado === "cancelada" ? [{ rotulo: "Motivo do cancelamento", valor: t.motivo_cancelamento ?? "" }] : []),
          ...(t.checkin_em ? [{ rotulo: "Entrada", valor: `${horaLisboa(t.checkin_em)}, ${diaPorExtenso(diaLisboa(t.checkin_em))}` }] : []),
          ...(t.checkout_em ? [{ rotulo: "Saída", valor: `${horaLisboa(t.checkout_em)}, ${diaPorExtenso(diaLisboa(t.checkout_em))}` }] : []),
          ...(t.notas_fecho ? [{ rotulo: "Notas do técnico", valor: t.notas_fecho }] : []),
        ].filter((l) => !!l.valor)}
      />
    </div>
  );
}
