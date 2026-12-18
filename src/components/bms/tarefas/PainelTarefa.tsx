// BMLar Beta (18/12/2026): o detalhe de uma tarefa e o ecrã «Atribuir técnico» (especificação, secção 10.3), num painel lateral
// (no telemóvel, ecrã inteiro). Os técnicos das três subempresas vêm ordenados: têm a especialidade, estão livres nessa hora, trabalham
// na zona. Para cada um: empresa, custo por hora e carga desse dia. Os subcontratados só aparecem quando nenhum técnico interno com a
// especialidade está livre. Um técnico ocupado aparece, mas não se escolhe. A base confirma sempre (BMS103) e a mensagem dela aparece.
import { useMemo, useState } from "react";
import { AlertTriangle, MapPin, Phone, UserMinus, XCircle } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useEdificio, useSubempresas } from "@/hooks/bms/useBms";
import { useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAtribuirTarefa, useAusenciasTecnicos, useCancelarTarefa, useNomesTarefas, useTarefa } from "@/hooks/bms/useTarefasBms";
import { TIPO_NEGOCIO_DO_SERVICO, euros } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, Campo, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { AvisoLeitura, DadosTarefa } from "./pecasTarefas";
import {
  ESTADOS_QUE_OCUPAM, diaLisboa, inicioDiaLisboa, listaAtribuir, podeMudarTecnico, somarDias, textoCarga, textoIntervalo,
  type AvaliacaoTecnico,
} from "./regrasTarefas";

export function PainelTarefa({ id, fechar }: { id: string; fechar: () => void }) {
  const { data: tarefa, isLoading, error } = useTarefa(id);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto rounded-none p-5 sm:max-w-2xl sm:p-8 [&>button]:right-1 [&>button]:top-1 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center">
        {isLoading ? (
          <>
            <SheetHeader><SheetTitle>Tarefa</SheetTitle><SheetDescription className="sr-only">A carregar a tarefa.</SheetDescription></SheetHeader>
            <Carregando />
          </>
        ) : error ? (
          <>
            <SheetHeader><SheetTitle>Tarefa</SheetTitle><SheetDescription className="sr-only">Erro ao ler a tarefa.</SheetDescription></SheetHeader>
            <ErroLeitura erro={error} />
          </>
        ) : !tarefa ? (
          <>
            <SheetHeader><SheetTitle>Tarefa</SheetTitle><SheetDescription className="sr-only">Tarefa não encontrada.</SheetDescription></SheetHeader>
            <Vazio titulo="Esta tarefa não existe ou já não está disponível." texto="Pode ter sido apagada, ou pertence a outra empresa." />
          </>
        ) : (
          <Detalhe tarefa={tarefa} fechar={fechar} />
        )}
        <div className="mt-8 border-t border-border pt-6">
          <BotaoSecundario type="button" onClick={fechar} className="w-full sm:w-auto">Fechar</BotaoSecundario>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Detalhe({ tarefa, fechar }: { tarefa: Tarefa; fechar: () => void }) {
  const nomes = useNomesTarefas([tarefa]);
  const editavel = podeMudarTecnico(tarefa);
  // Uma só mutação de cada para o painel todo: enquanto uma escrita está pendente, todos os botões ficam desativados.
  const atribuir = useAtribuirTarefa();
  const cancelar = useCancelarTarefa();
  const escritas: Escritas = { atribuir, cancelar, ocupado: atribuir.isPending || cancelar.isPending };
  return (
    <div className="space-y-8">
      <SheetHeader className="space-y-2 pr-12 text-left">
        <Etiqueta>Tarefa</Etiqueta>
        <SheetTitle className="break-words text-2xl font-semibold leading-tight">{tarefa.titulo}</SheetTitle>
        <SheetDescription className="sr-only">O detalhe da tarefa e a escolha do técnico.</SheetDescription>
      </SheetHeader>
      <AvisoLeitura erro={nomes.erro} texto="Faltam nomes de clientes, edifícios ou ativos." />
      <DadosTarefa tarefa={tarefa} nomes={nomes} />
      {editavel ? (
        <>
          <AtribuirTecnico tarefa={tarefa} fechar={fechar} escritas={escritas} />
          <AcoesTarefa tarefa={tarefa} fechar={fechar} escritas={escritas} />
        </>
      ) : (
        <p className="border-l-2 border-border pl-3 text-sm text-muted-foreground">
          {tarefa.estado === "em_curso"
            ? "O técnico já está no edifício. O técnico desta tarefa já não muda."
            : tarefa.estado === "concluida"
              ? "Esta tarefa já está concluída."
              : "Esta tarefa foi cancelada."}
        </p>
      )}
    </div>
  );
}

interface Escritas {
  atribuir: ReturnType<typeof useAtribuirTarefa>;
  cancelar: ReturnType<typeof useCancelarTarefa>;
  ocupado: boolean;
}

function AtribuirTecnico({ tarefa, fechar, escritas }: { tarefa: Tarefa; fechar: () => void; escritas: Escritas }) {
  const dia = diaLisboa(tarefa.inicio_previsto);
  // As tarefas à volta: desde a véspera (uma tarefa longa pode entrar no dia) até ao fim do dia.
  const { data: tarefas, isLoading: aCarregarTarefas, error: erroTarefas } = useTarefas({
    de: inicioDiaLisboa(somarDias(dia, -1)).toISOString(),
    ate: inicioDiaLisboa(somarDias(dia, 1)).toISOString(),
    estados: ESTADOS_QUE_OCUPAM,
  });
  const { data: tecnicos, isLoading: aCarregarTecnicos, error: erroTecnicos } = useTecnicosBeta();
  const { data: empresas } = useSubempresas();
  const { data: edificio } = useEdificio(tarefa.edificio_id);
  const ids = useMemo(() => (tecnicos ?? []).map((t) => t.pessoa_id), [tecnicos]);
  const ausencias = useAusenciasTecnicos(ids, dia, dia);
  const { atribuir, ocupado } = escritas;
  const aGravar = atribuir.isPending ? atribuir.variables?.pessoa ?? null : null;

  const filhas = useMemo(() => (empresas ? new Set(empresas.map((e) => e.id)) : undefined), [empresas]);
  const empresaDoServicoId = empresas?.find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[tarefa.servico])?.id ?? null;
  const lista = useMemo(() => {
    const doDia = new Map<string, "dia" | "parcial">();
    for (const [k, v] of ausencias.data ?? []) {
      const [pessoa, d] = k.split("|");
      if (pessoa && d === dia) doDia.set(pessoa, v);
    }
    return listaAtribuir(tecnicos ?? [], {
      tarefa,
      tarefas: tarefas ?? [],
      empresaDoServicoId,
      edificio: edificio ?? null,
      ausencias: doDia,
      empresasFilhas: filhas,
    });
  }, [tecnicos, tarefa, tarefas, empresaDoServicoId, edificio, ausencias.data, dia, filhas]);

  const escolher = (a: AvaliacaoTecnico) =>
    atribuir.mutateAsync({ tarefa: tarefa.id, pessoa: a.tecnico.pessoa_id, nome: a.tecnico.nome }).then(fechar).catch(() => undefined);

  return (
    <section aria-labelledby="atribuir-titulo" className="space-y-4">
      <div className="border-b border-foreground pb-2">
        <h3 id="atribuir-titulo" className="text-xl font-semibold">Atribuir técnico</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Primeiro quem tem a especialidade, depois quem está livre nessa hora e quem trabalha nessa zona.
        </p>
      </div>

      {aCarregarTarefas || aCarregarTecnicos ? <Carregando texto="A ver quem está livre…" /> : erroTecnicos ? <ErroLeitura erro={erroTecnicos} /> : erroTarefas ? <ErroLeitura erro={erroTarefas} /> : (tecnicos ?? []).length === 0 ? (
        <Vazio titulo="Ainda não há técnicos." texto="Os técnicos são as pessoas ativas da BMClean, da BM24 e da BMConcierge com a função de técnico, no RH de cada empresa." />
      ) : (
        <div className="space-y-6">
          {ausencias.error ? (
            <AvisoLeitura erro={ausencias.error} texto="Não foi possível ler as ausências: quem aparece «Livre» pode estar ausente. Ao atribuir, a Olyvia confirma." />
          ) : (
            <p className="text-xs text-muted-foreground">Só aparecem as ausências que tens permissão para ver. Ao atribuir, a Olyvia confirma sempre.</p>
          )}
          <ListaTecnicos avaliacoes={lista.internos} escolher={escolher} aGravar={aGravar} ocupado={ocupado} />
          {lista.subcontratados.length > 0 ? (
            <div className="space-y-3">
              <Etiqueta>Subcontratados</Etiqueta>
              <p className="text-sm text-muted-foreground">Aparecem porque nenhum técnico interno com a especialidade está livre nessa hora.</p>
              <ListaTecnicos avaliacoes={lista.subcontratados} escolher={escolher} aGravar={aGravar} ocupado={ocupado} />
            </div>
          ) : lista.subcontratadosEscondidos > 0 ? (
            <p className="text-sm text-muted-foreground">
              {lista.subcontratadosEscondidos === 1 ? "Há 1 subcontratado." : `Há ${lista.subcontratadosEscondidos} subcontratados.`} Só aparecem quando nenhum técnico
              interno com a especialidade estiver livre.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function ListaTecnicos({ avaliacoes, escolher, aGravar, ocupado }: {
  avaliacoes: AvaliacaoTecnico[]; escolher: (a: AvaliacaoTecnico) => void; aGravar: string | null; ocupado: boolean;
}) {
  if (avaliacoes.length === 0) return <p className="text-sm text-muted-foreground">Nenhum técnico interno.</p>;
  return (
    <ul className="space-y-2">
      {avaliacoes.map((a) => {
        const t = a.tecnico;
        const idMotivo = `motivo-${t.pessoa_id}`;
        return (
          <li key={t.pessoa_id} className={cn("border border-border bg-card p-4", a.atual && "border-primary")}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="break-words font-semibold">{t.nome}</p>
                <p className="text-sm text-muted-foreground">
                  {t.empresa_nome} · {t.custo_hora != null ? `${euros(t.custo_hora)} por hora` : "sem custo definido"}
                </p>
                <p className="text-sm">{textoCarga(a.carga)}</p>
                {t.zona ? (
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t.zona}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1 pt-1">
                  {a.atual ? <Chip tom="azul">Atribuído agora</Chip> : null}
                  {a.especialidade ? <Chip tom="ok">Tem a especialidade</Chip> : <Chip>Sem a especialidade</Chip>}
                  {a.ausencia === "dia" ? <Chip tom="alerta">Ausente</Chip>
                    : a.conflitos.length > 0 ? <Chip tom="alerta">Ocupado {textoIntervalo(a.conflitos[0]!)}</Chip>
                    : <Chip tom="ok">Livre</Chip>}
                  {a.ausencia === "parcial" ? <Chip tom="aviso">Ausente parte do dia</Chip> : null}
                  {a.zona ? <Chip>Trabalha nesta zona</Chip> : null}
                  {t.subcontratado ? <Chip tom="aviso">Subcontratado</Chip> : null}
                </div>
                {t.telefone ? (
                  <a href={`tel:${t.telefone}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-primary">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    {t.telefone}
                  </a>
                ) : null}
              </div>
              <div className="shrink-0 sm:text-right">
                {a.podeEscolher ? (
                  <BotaoPrincipal type="button" onClick={() => escolher(a)} disabled={ocupado} className="w-full sm:w-auto"
                    aria-label={`Atribuir a ${t.nome}`}>
                    {aGravar === t.pessoa_id ? "A atribuir…" : "Atribuir"}
                  </BotaoPrincipal>
                ) : (
                  <p id={idMotivo} className="flex max-w-xs items-start gap-1 text-sm text-muted-foreground">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {a.motivo}
                  </p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function AcoesTarefa({ tarefa, fechar, escritas }: { tarefa: Tarefa; fechar: () => void; escritas: Escritas }) {
  const { atribuir, cancelar } = escritas;
  const [aCancelar, setACancelar] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const ocupado = escritas.ocupado;

  const confirmarCancelamento = (e: React.FormEvent) => {
    e.preventDefault();
    if (!motivo.trim()) return setErro("Escreve o motivo do cancelamento.");
    setErro(null);
    cancelar.mutateAsync({ tarefa: tarefa.id, motivo: motivo.trim() }).then(fechar).catch(() => undefined);
  };

  return (
    <section aria-label="Outras ações" className="space-y-4 border-t border-border pt-6">
      <div className="flex flex-wrap gap-2">
        {tarefa.tecnico_pessoa_id ? (
          <BotaoSecundario type="button" disabled={ocupado} className="gap-2"
            onClick={() => atribuir.mutateAsync({ tarefa: tarefa.id, pessoa: null }).then(fechar).catch(() => undefined)}>
            <UserMinus className="h-4 w-4" aria-hidden="true" />
            {atribuir.isPending && atribuir.variables?.pessoa === null ? "A tirar…" : "Tirar o técnico"}
          </BotaoSecundario>
        ) : null}
        {!aCancelar ? (
          <BotaoSecundario type="button" disabled={ocupado} className="gap-2 bg-background text-destructive ring-1 ring-inset ring-destructive/50 hover:bg-destructive/5"
            onClick={() => setACancelar(true)}>
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Cancelar a tarefa
          </BotaoSecundario>
        ) : null}
      </div>
      {aCancelar ? (
        <form onSubmit={confirmarCancelamento} className="space-y-3 border border-destructive/40 p-4">
          <Campo id="cancelar-motivo" rotulo="Motivo do cancelamento" ajuda="Fica guardado na tarefa.">
            <Textarea id="cancelar-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} className="rounded-none"
              aria-invalid={!!erro} aria-describedby={erro ? "cancelar-erro" : undefined} />
          </Campo>
          {erro ? <p id="cancelar-erro" role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <div className="flex flex-wrap gap-2">
            <BotaoSecundario type="button" onClick={() => { setACancelar(false); setErro(null); }} disabled={cancelar.isPending}>Voltar</BotaoSecundario>
            <BotaoPrincipal type="submit" disabled={ocupado} seta={false} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {cancelar.isPending ? "A cancelar…" : "Confirmar o cancelamento"}
            </BotaoPrincipal>
          </div>
        </form>
      ) : null}
    </section>
  );
}
