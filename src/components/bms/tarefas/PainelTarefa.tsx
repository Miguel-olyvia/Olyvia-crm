// BMLar Beta (18/12/2026): o detalhe de uma tarefa e o ecrã «Atribuir técnico» (especificação, secção 10.3), num painel lateral
// (no telemóvel, ecrã inteiro). Os técnicos das três subempresas vêm ordenados: têm a especialidade, estão livres nessa hora, trabalham
// na zona. Para cada um: empresa, custo por hora e carga desse dia. Os subcontratados só aparecem quando nenhum técnico interno com a
// especialidade está livre. Um técnico ocupado aparece, mas não se escolhe. A base confirma sempre (BMS103) e a mensagem dela aparece.
import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Box, MapPin, Phone, UserMinus, XCircle } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useQuemPode } from "@/hooks/bms/useOrdensBms";
import { useTecnicoDaRotina } from "@/hooks/bms/useTecnicoFixoBms";
import { useEquipaDaTarefa } from "@/hooks/bms/useAgendaBms";
import { useAtribuirTarefa, useCancelarTarefa, useHojeLisboa, useNomesTarefas, useTarefa } from "@/hooks/bms/useTarefasBms";
import { euros } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, Campo, Carregando, Chip, ErroLeitura, Etiqueta, PAINEL, TOM, Vazio } from "../pecas";
import { tituloSemNumero } from "../agenda/regrasTrabalhos";
import { EquipaTarefa, MudarQuando, sabeMudar } from "./EquipaTarefa";
import { PassosDaTarefa } from "../passos/PassosDaTarefa";
import { AvisoLeitura, DadosTarefa } from "./pecasTarefas";
import {
  podeMudarTecnico, textoCarga, textoIntervalo,
  type AvaliacaoTecnico,
} from "./regrasTarefas";

export function PainelTarefa({ id, fechar, irPara }: { id: string; fechar: () => void; /** Ver o lugar de outro técnico na mesma tarefa. */ irPara: (id: string) => void }) {
  const { data: tarefa, isLoading, error } = useTarefa(id);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" closeLabel="Fechar" className={PAINEL}>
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
          <Detalhe key={tarefa.id} tarefa={tarefa} fechar={fechar} irPara={irPara} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detalhe({ tarefa, fechar, irPara }: { tarefa: Tarefa; fechar: () => void; irPara: (id: string) => void }) {
  const nomes = useNomesTarefas([tarefa]);
  const editavel = podeMudarTecnico(tarefa);
  // Uma só mutação de cada para o painel todo: enquanto uma escrita está pendente, todos os botões ficam desativados.
  const atribuir = useAtribuirTarefa();
  const cancelar = useCancelarTarefa(), hoje = useHojeLisboa(), equipa = useEquipaDaTarefa(tarefa).data;
  // com lugares por preencher, ao escolher um passa-se logo ao seguinte
  const seguinte = () => { const livre = equipa?.find((t) => t.id !== tarefa.id && t.estado === "por_atribuir"); if (livre) irPara(livre.id); else fechar(); };
  const escritas: Escritas = { atribuir, cancelar, ocupado: atribuir.isPending || cancelar.isPending };
  return (
    <div className="space-y-8">
      <SheetHeader className="space-y-2 pr-12 text-left">
        <Etiqueta>Tarefa</Etiqueta>
        <SheetTitle className="break-words text-2xl font-semibold leading-tight">{(equipa?.length ?? 0) > 1 ? tituloSemNumero(tarefa.titulo) : tarefa.titulo}</SheetTitle>
        <SheetDescription className="sr-only">O detalhe da tarefa e a escolha do técnico.</SheetDescription>
      </SheetHeader>
      {tarefa.devolvida_em && !tarefa.tecnico_pessoa_id ? (
        <p role="note" className={cn("rounded-3xl px-4 py-3 text-sm", TOM.aviso)}><b>{tarefa.devolvida_por ?? "O técnico"} não pode ir.</b> {tarefa.devolvida_motivo}</p>
      ) : null}
      <AvisoLeitura erro={nomes.erro} texto="Faltam nomes de clientes, edifícios ou ativos." />
      <DadosTarefa tarefa={tarefa} nomes={nomes} />
      <PassosDaTarefa tarefa={tarefa} titulo={<h3 className="text-lg font-semibold">Passos</h3>} />
      <BotaoSecundario asChild className="w-full"><Link to={`/bmg/edificios/${tarefa.edificio_id}?ver=3d${tarefa.ativo_id ? `&ativo=${tarefa.ativo_id}` : ""}`}><Box className="h-4 w-4" aria-hidden="true" />Ver no edifício em 3D</Link></BotaoSecundario>
      <EquipaTarefa tarefa={tarefa} irPara={irPara} ocupado={escritas.ocupado} />
      {editavel ? (
        <>
          {sabeMudar(tarefa) ? <MudarQuando tarefa={tarefa} hoje={hoje} ocupado={escritas.ocupado} /> : null}
          <AtribuirTecnico tarefa={tarefa} fechar={seguinte} escritas={escritas} />
          <AcoesTarefa tarefa={tarefa} fechar={fechar} escritas={escritas} />
        </>
      ) : (
        <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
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
  const { lista, aLer, erro, erroAusencias, semTecnicos } = useQuemPode(tarefa);
  const { atribuir, ocupado } = escritas, [verFora, setVerFora] = useState(false), foraDaCasa = verFora ? lista.todosSubcontratados : lista.subcontratados;
  const fixoQ = useTecnicoDaRotina(tarefa.rotina_id), fixo = fixoQ.data ?? null, doFixo = fixo ? [...lista.internos, ...lista.subcontratados].find((a) => a.tecnico.pessoa_id === fixo.id) : undefined;
  const aGravar = atribuir.isPending ? atribuir.variables?.pessoa ?? null : null;

  const escolher = (a: AvaliacaoTecnico) =>
    atribuir.mutateAsync({ tarefa: tarefa.id, pessoa: a.tecnico.pessoa_id, nome: a.tecnico.nome }).then(fechar).catch(() => undefined);

  return (
    <section aria-labelledby="atribuir-titulo" className="space-y-4">
      <div>
        <h3 id="atribuir-titulo" className="text-xl font-semibold">{tarefa.tecnico_pessoa_id ? "Trocar por quem?" : "Quem vai?"}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Os melhores vêm primeiro: têm a especialidade, estão livres a essa hora e trabalham na zona.
        </p>
        {fixoQ.error ? <p role="alert" className="mt-3 text-sm text-muted-foreground">Não foi possível ver quem faz sempre esta rotina.</p> : null}
        {fixo && fixo.id !== tarefa.tecnico_pessoa_id ? (
          <p className="mt-3 rounded-2xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
            Quem faz sempre esta rotina é <b>{fixo.nome}</b>. {tarefa.tecnico_pessoa_id ? "Esta troca é só para este dia." : doFixo && !doFixo.podeEscolher ? doFixo.motivo : "Esta tarefa está por atribuir."}
          </p>
        ) : null}
      </div>

      {aLer ? <Carregando texto="A ver quem está livre…" /> : erro ? <ErroLeitura erro={erro} /> : semTecnicos ? (
        <Vazio titulo="Ainda não há técnicos." texto="Os técnicos são as pessoas ativas da BMClean, da BM24 e da BMConcierge com a função de técnico, no RH de cada empresa." />
      ) : (
        <div className="space-y-6">
          {erroAusencias ? (
            <AvisoLeitura erro={erroAusencias} texto="Não foi possível ler as ausências: quem aparece «Livre» pode estar ausente. Ao atribuir, a Olyvia confirma." />
          ) : (
            <p className="text-xs text-muted-foreground">Só aparecem as ausências que tens permissão para ver. Ao atribuir, a Olyvia confirma sempre.</p>
          )}
          <ListaTecnicos trocar={!!tarefa.tecnico_pessoa_id} avaliacoes={lista.internos} escolher={escolher} aGravar={aGravar} ocupado={ocupado} />
          {foraDaCasa.length > 0 ? (
            <div className="space-y-3">
              <Etiqueta>Subcontratados</Etiqueta>
              {verFora ? null : <p className="text-sm text-muted-foreground">Aparecem porque nenhum técnico interno com a especialidade está livre nessa hora.</p>}
              <ListaTecnicos trocar={!!tarefa.tecnico_pessoa_id} avaliacoes={foraDaCasa} escolher={escolher} aGravar={aGravar} ocupado={ocupado} />
            </div>
          ) : lista.subcontratadosEscondidos > 0 ? (
            <BotaoSecundario type="button" className="w-full" onClick={() => setVerFora(true)}>
              {lista.subcontratadosEscondidos === 1 ? "Ver o técnico de fora" : `Ver os ${lista.subcontratadosEscondidos} técnicos de fora`}
            </BotaoSecundario>
          ) : null}
        </div>
      )}
    </section>
  );
}

function ListaTecnicos({ avaliacoes, escolher, aGravar, ocupado, trocar }: {
  trocar: boolean; avaliacoes: AvaliacaoTecnico[]; escolher: (a: AvaliacaoTecnico) => void; aGravar: string | null; ocupado: boolean;
}) {
  if (avaliacoes.length === 0) return <p className="text-sm text-muted-foreground">Nenhum técnico interno.</p>;
  return (
    <ul className="space-y-2">
      {avaliacoes.map((a) => {
        const t = a.tecnico;
        const idMotivo = `motivo-${t.pessoa_id}`;
        return (
          <li key={t.pessoa_id} className={cn("rounded-3xl bg-card shadow-cartao p-4", a.atual && "ring-[3px] ring-primary")}>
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
                    aria-label={trocar ? `Trocar por ${t.nome}` : `Atribuir a ${t.nome}`}>
                    {aGravar === t.pessoa_id ? (trocar ? "A trocar…" : "A atribuir…") : trocar ? "Trocar" : "Atribuir"}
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
    <section aria-label="Outras ações" className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {tarefa.tecnico_pessoa_id ? (
          <BotaoSecundario type="button" disabled={ocupado} className="gap-2"
            onClick={() => atribuir.mutateAsync({ tarefa: tarefa.id, pessoa: null }).then(fechar).catch(() => undefined)}>
            <UserMinus className="h-4 w-4" aria-hidden="true" />
            {atribuir.isPending && atribuir.variables?.pessoa === null ? "A tirar…" : "Tirar o técnico"}
          </BotaoSecundario>
        ) : null}
        {!aCancelar ? (
          <BotaoSecundario type="button" disabled={ocupado} className="bg-destructive/10 text-destructive hover:bg-destructive/15"
            onClick={() => setACancelar(true)}>
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Cancelar a tarefa
          </BotaoSecundario>
        ) : null}
      </div>
      {aCancelar ? (
        <form onSubmit={confirmarCancelamento} className="space-y-3 rounded-2xl bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))] p-4">
          <Campo id="cancelar-motivo" rotulo="Motivo do cancelamento" ajuda="Fica guardado na tarefa.">
            <Textarea id="cancelar-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} 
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
