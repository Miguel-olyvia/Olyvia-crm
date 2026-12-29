/**
 * UMA pendencia de uma pessoa, no painel da fila de trabalho: a etiqueta do tipo, a linha de detalhe e as accoes.
 * As accoes vem decididas por `accoesDoItem`: uma sem permissao fica DESACTIVADA e o motivo aparece escrito por baixo
 * (ligado aos botoes por `aria-describedby`), nunca escondido em silencio. O texto de uma justificacao de saude nunca
 * aparece aqui: diz «Texto reservado». O motivo de um pedido de ausencia tambem nao: le-se no detalhe do pedido (que regista
 * a revelacao nos tipos sensiveis).
 */
import { CalendarDays, Check, ChevronRight, Hourglass, Palmtree, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { EstadoHoraExtraBadge } from "@/components/rh-exemplo/fluxosC/EstadoHoraExtraBadge";
import { dataCurta, minutosEmHoras } from "@/components/rh-exemplo/fluxosC/formatosC";
import { formatarHorasMinutos } from "@/components/rh-exemplo/fluxosB/horario/formatos";
import type { AccaoDoItem, IdDeAccao, ItemFila } from "@/components/rh-exemplo/hooks/useFilaDeTrabalho";
import { formatarDias } from "@/components/rh-exemplo/lib/ausencias";
import { horaCurta } from "@/components/rh-exemplo/lib/assiduidade";
import { textoDoDesvio } from "@/components/rh-exemplo/lib/alertasFimDia";
import { diasDesdeEnvio, resumoDoMotivo, textoEhSensivel } from "@/components/rh-exemplo/lib/justificacaoDia";
import { ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { ASPECTO_TIPO_FILA } from "./aspectoTipoFila";
import { diasDaSemana, periodoPorExtenso, textoDoInicio } from "./datasDaFila";

interface ItemDaFilaProps {
  item: ItemFila;
  /** O nome da pessoa, para os nomes acessiveis dos botoes. */
  nome: string;
  hoje: string;
  accoes: readonly AccaoDoItem[];
  aoAccionar: (item: ItemFila, accao: IdDeAccao) => void;
  /** Quando existe, o item de ausencia leva o botao «Ver detalhe» (abre o pedido inteiro, onde se cancela ou le o motivo). */
  aoAbrirDetalhe?: (item: ItemFila) => void;
  /** Colegas com ausencia APROVADA nos mesmos dias (so os nomes, nunca o tipo), para decidir com a equipa a vista. */
  colegasFora?: readonly string[];
}

const MAX_COLEGAS_ESCRITOS = 3;

const ROTULO: Record<IdDeAccao, string> = {
  confirmar: "rhFluxosC.he.acao.confirmar",
  rejeitar: "rhFluxosC.he.acao.rejeitar",
  aceitar: "rhJust.rh.aceitar",
  recusar: "rhJust.rh.recusar",
  corrigir: "rhExemplo.pic.accao.corrigir",
  lancar_picagem: "rhExemplo.pic.accao.lancar_picagem",
  lancar_saida: "rhExemplo.pic.accao.lancar_saida",
  marcar_falta: "rhExemplo.pic.accao.marcar_falta",
  anular_por_ausencia: "hr.assiduidade.accao.anularPorAusencia",
  aprovar_chefia: "hr.ausencias.accao.aprovarComoChefia",
  recusar_chefia: "hr.ausencias.accao.recusar",
  ajustar: "hr.ausencias.accao.ajustar",
  aprovar_rh: "hr.ausencias.accao.aprovarComoRh",
  recusar_rh: "hr.ausencias.accao.recusar",
  devolver: "hr.ausencias.accao.devolver",
  validar_normal: "rhFila.accao.validar_normal",
  validar_hora_extra: "rhFila.accao.validar_hora_extra",
  validar_aceitar_desvio: "rhFila.accao.validar_aceitar_desvio",
};

const PRINCIPAIS: readonly IdDeAccao[] = ["confirmar", "aceitar", "aprovar_chefia", "aprovar_rh", "validar_normal"];

/** As que fecham a porta ao pedido: vermelho suave e sempre no fim, longe da principal. */
const NEGATIVAS: readonly IdDeAccao[] = ["rejeitar", "recusar", "recusar_chefia", "recusar_rh", "marcar_falta"];

/** A ordem no ecra: a principal, as alternativas e, no fim, as negativas. */
const peso = (id: IdDeAccao): number => (PRINCIPAIS.includes(id) ? 0 : NEGATIVAS.includes(id) ? 2 : 1);

const ACCOES_DE_AUSENCIA: readonly IdDeAccao[] = ["aprovar_chefia", "recusar_chefia", "ajustar", "aprovar_rh", "recusar_rh", "devolver"];

const SLUG: Record<ItemFila["tipo"], string> = {
  hora_extra: "hora-extra",
  justificacao: "justificacao",
  alerta: "alerta",
  desvio_a_validar: "desvio-a-validar",
  ausencia: "ausencia",
};

/** «+1h», «-30min», «0min»: o sinal escreve-se sempre, para nao depender so da cor ou da posicao. */
const minutosComSinal = (minutos: number): string => (minutos > 0 ? `+${formatarHorasMinutos(minutos)}` : minutos < 0 ? `-${formatarHorasMinutos(-minutos)}` : formatarHorasMinutos(0));

/** O id de teste/DOM de um item: `item-fila-<tipo>-<id>`. */
export const idDoItemNoDom = (item: ItemFila): string => `item-fila-${SLUG[item.tipo]}-${item.id.slice(item.id.indexOf(":") + 1)}`;

export function ItemDaFila({ item, nome, hoje, accoes, aoAccionar, aoAbrirDetalhe, colegasFora = [] }: ItemDaFilaProps) {
  const { t, language } = useTranslation();
  const idDom = idDoItemNoDom(item);
  const dia = dataCurta(item.data);
  const textoAlerta = item.tipo === "alerta" ? textoDoDesvio(item.desvio, t) : null;
  const idPorque = `${idDom}-porque`;
  const razoes = [...new Set(accoes.filter((a) => !a.permitida && a.porque).map((a) => a.porque as string))];

  const nomeAcessivel = (id: IdDeAccao): string => {
    if (id === "confirmar") return t("rhFluxosD.fila.accaoConfirmar", { pessoa: nome, dia });
    if (id === "rejeitar") return t("rhFluxosD.fila.accaoRejeitar", { pessoa: nome, dia });
    if (id === "aceitar") return t("rhJust.rh.ariaAceitar", { pessoa: nome, dia });
    if (id === "recusar") return t("rhJust.rh.ariaRecusar", { pessoa: nome, dia });
    if (ACCOES_DE_AUSENCIA.includes(id)) return t("rhFila.accao.ausencia", { accao: t(ROTULO[id]), pessoa: nome, dia });
    if (id.startsWith("validar_")) return t("rhFila.accao.validar", { accao: t(ROTULO[id]), pessoa: nome, dia });
    return t("rhFila.accao.alerta", { accao: t(ROTULO[id]), pessoa: nome, dia });
  };

  const { Icone, classes } = ASPECTO_TIPO_FILA[item.tipo];
  const ausencia = item.tipo === "ausencia" ? item : null;
  const IconeDoCartao = ausencia ? (/f[ée]rias|holiday|vacation/i.test(ausencia.nomeDoTipo) ? Palmtree : CalendarDays) : Icone;
  const titulo =
    item.tipo === "ausencia"
      ? item.nomeDoTipo
      : item.tipo === "desvio_a_validar"
        ? t("rhFila.item.desvioAValidar", { natureza: t(`rhFila.validar.natureza.${item.validacao.natureza}`) })
        : item.tipo === "alerta"
          ? t("rhFila.item.alerta", { tipo: t(`hr.assiduidade.desvios.tipo.${item.desvio.tipo}`) })
          : t(`rhFila.tipo.${item.tipo}`);
  const accoesPorOrdem = [...accoes].sort((a, b) => peso(a.id) - peso(b.id));
  const alternativas = accoesPorOrdem.filter((accao) => !PRINCIPAIS.includes(accao.id)).length;

  return (
    <li data-testid={idDom} className={cn("space-y-4 rounded-3xl bg-card p-4 text-sm shadow-[0_4px_22px_hsl(var(--primary)/0.10)] sm:p-5", ENTRADA)}>
      <div className="flex items-start gap-3.5">
        <span aria-hidden="true" className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", classes)}>
          <IconeDoCartao className="size-6" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-base font-extrabold leading-tight tracking-[-0.01em]">{titulo}</p>
            {ausencia?.pedido.substitui_pedido_id && (
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">{t("hr.ausencias.lista.etiquetaAlteracao")}</span>
            )}
          </div>
          {ausencia ? (
            /* O passo por extenso («a aguardar a chefia»), nunca so a cor ou um codigo. */
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Hourglass className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t(`hr.ausencias.estado.${ausencia.pedido.estado}`)}</span>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {item.tipo === "hora_extra" && (
                <>
                  <span className="tabular-nums">{t("rhFluxosD.fila.tempoAMais", { t: minutosEmHoras(item.hora.minutos) })}</span>
                  {item.hora.acimaDoLimite && <EstadoHoraExtraBadge estado="acima_limite" />}
                  {item.hora.semAutorizacao === true && (
                    <span className="inline-flex items-center rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
                      {t("rhHeReal.semAutorizacao")}
                    </span>
                  )}
                  {item.hora.nocturnoMin > 0 && (
                    <span className="tabular-nums text-muted-foreground">{t("rhHeReal.nocturnas", { t: minutosEmHoras(item.hora.nocturnoMin) })}</span>
                  )}
                  <span className="text-muted-foreground">{t(`rhFluxosC.he.origem.${item.hora.origem}`)}</span>
                  {item.hora.horaInicio && item.hora.horaFim && (
                    <span className="tabular-nums text-muted-foreground">{t("rhHeReal.tramo", { de: item.hora.horaInicio, ate: item.hora.horaFim })}</span>
                  )}
                </>
              )}
              {item.tipo === "justificacao" && (
                <>
                  <span>{t(`rhJust.tipo.${item.justificacao.tipo}`)}</span>
                  {item.justificacao.minutos ? <span className="tabular-nums text-muted-foreground">{minutosEmHoras(item.justificacao.minutos)}</span> : null}
                  <span className="text-xs text-muted-foreground">
                    {(() => {
                      const dias = diasDesdeEnvio(item.justificacao.enviadaEm, hoje);
                      return dias === 0 ? t("rhJust.fila.hoje") : t("rhJust.fila.haDias", { n: String(dias) });
                    })()}
                  </span>
                </>
              )}
              {item.tipo === "desvio_a_validar" && (
                <span className="tabular-nums text-muted-foreground">
                  {item.validacao.horaInicio
                    ? item.validacao.horaFim
                      ? `${horaCurta(item.validacao.horaInicio)}–${horaCurta(item.validacao.horaFim)}`
                      : horaCurta(item.validacao.horaInicio)
                    : ""}
                  {item.validacao.minutos ? `${item.validacao.horaInicio ? " · " : ""}${formatarHorasMinutos(item.validacao.minutos)}` : ""}
                </span>
              )}
              {item.tipo === "alerta" && (
                <span className="tabular-nums text-muted-foreground">
                  {item.desvio.hora_inicio
                    ? item.desvio.hora_fim
                      ? `${horaCurta(item.desvio.hora_inicio)}–${horaCurta(item.desvio.hora_fim)}`
                      : horaCurta(item.desvio.hora_inicio)
                    : ""}
                  {item.desvio.minutos ? ` · ${formatarHorasMinutos(item.desvio.minutos)}` : ""}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {ausencia && (
        <>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-primary/[0.05] px-4 py-3.5 dark:bg-primary/10">
            <div className="min-w-0">
              <p className="text-[17px] font-bold leading-snug">{periodoPorExtenso(ausencia.pedido.data_inicio, ausencia.pedido.data_fim, language)}</p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {[diasDaSemana(ausencia.pedido.data_inicio, ausencia.pedido.data_fim, language), textoDoInicio(t, ausencia.pedido.data_inicio, hoje)].filter(Boolean).join(" · ")}
              </p>
            </div>
            <p className="shrink-0 text-center leading-none text-violet-700 dark:text-violet-300">
              <span className="block text-[28px] font-extrabold tabular-nums tracking-[-0.03em]">{formatarDias(Number(ausencia.pedido.dias_solicitados))}</span>{" "}
              <span className="text-xs font-semibold">{t(Number(ausencia.pedido.dias_solicitados) <= 1 ? "rhFila.item.dia" : "rhFila.item.dias")}</span>
            </p>
          </div>
          {colegasFora.length > 0 && (
            <p data-testid={`${idDom}-colegas`} className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-[13px] text-amber-900 dark:text-amber-200">
              <Users className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {t(colegasFora.length === 1 ? "rhFila.item.colegaFora" : "rhFila.item.colegasFora", {
                  nomes: colegasFora.slice(0, MAX_COLEGAS_ESCRITOS).join(", ") + (colegasFora.length > MAX_COLEGAS_ESCRITOS ? ` +${colegasFora.length - MAX_COLEGAS_ESCRITOS}` : ""),
                })}
              </span>
            </p>
          )}
        </>
      )}

      {item.tipo === "hora_extra" && item.hora.motivoOrigem && <p className="text-xs text-muted-foreground">{item.hora.motivoOrigem}</p>}
      {item.tipo === "justificacao" && (
        <p className="text-muted-foreground">
          {textoEhSensivel(item.justificacao) ? t("rhFila.item.textoReservado") : resumoDoMotivo(item.justificacao.motivo)}
        </p>
      )}
      {textoAlerta && <p className="text-xs text-muted-foreground">{textoAlerta}</p>}
      {item.tipo === "desvio_a_validar" && item.validacao.detalhe && <p className="text-xs text-muted-foreground">{item.validacao.detalhe}</p>}
      {item.tipo === "desvio_a_validar" && item.validacao.planeadoMin !== undefined && item.validacao.realizadoMin !== undefined && (
        <p data-testid={`${idDom}-medidas`} className="text-xs tabular-nums text-muted-foreground">
          {t(item.validacao.margemMin === null || item.validacao.margemMin === undefined ? "rhDesvios.detalheSemMargem" : "rhDesvios.detalhe", {
            planeado: formatarHorasMinutos(item.validacao.planeadoMin),
            realizado: formatarHorasMinutos(item.validacao.realizadoMin),
            diferenca: minutosComSinal(item.validacao.diferencaMin ?? item.validacao.realizadoMin - item.validacao.planeadoMin),
            horario: formatarHorasMinutos(item.validacao.desvioHorarioMin ?? 0),
            margem: `${item.validacao.margemMin ?? 0} min`,
          })}
        </p>
      )}

      {accoes.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5">
          {accoesPorOrdem.map((accao, indice) => {
            const principal = PRINCIPAIS.includes(accao.id);
            // A principal ocupa a linha toda; uma alternativa que ficaria sozinha tambem.
            const sozinha = !principal && alternativas % 2 === 1 && indice === accoesPorOrdem.length - 1;
            return (
              <Button
                key={accao.id}
                type="button"
                variant={principal ? "default" : "ghost"}
                className={cn(
                  "h-auto min-h-11 whitespace-normal rounded-2xl px-3 py-2.5 font-semibold transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
                  principal && "min-h-12 text-[15px] font-bold shadow-[0_6px_18px_hsl(var(--primary)/0.28)]",
                  (principal || sozinha) && "col-span-2",
                  !principal &&
                    (NEGATIVAS.includes(accao.id)
                      ? "bg-destructive/[0.08] text-red-700 hover:bg-destructive/15 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200"
                      : "bg-primary/[0.07] text-foreground hover:bg-primary/[0.13] hover:text-foreground dark:bg-primary/15"),
                  !accao.permitida && "cursor-not-allowed opacity-50 active:scale-100",
                )}
                // `aria-disabled` e nao `disabled`: o botao continua na ordem do Tab e o motivo (ligado por
                // `aria-describedby`) chega a quem usa teclado ou leitor de ecra.
                aria-disabled={!accao.permitida ? "true" : undefined}
                aria-describedby={!accao.permitida ? idPorque : undefined}
                aria-label={nomeAcessivel(accao.id)}
                onClick={() => {
                  if (!accao.permitida) return;
                  aoAccionar(item, accao.id);
                }}
              >
                {principal && <Check className="mr-1.5 size-[18px]" aria-hidden="true" />}
                {t(ROTULO[accao.id])}
              </Button>
            );
          })}
        </div>
      )}
      {razoes.length > 0 && (
        <p id={idPorque} data-testid={`${idDom}-porque`} className="text-xs text-muted-foreground">
          {razoes.map((chave) => t(chave)).join(" · ")}
        </p>
      )}
      {ausencia && aoAbrirDetalhe && (
        <Button
          type="button"
          variant="ghost"
          className="!mt-2 -mb-2 min-h-11 w-full gap-1 rounded-2xl font-semibold text-muted-foreground hover:bg-transparent hover:text-foreground"
          aria-label={t("rhFila.ausencias.verDetalheAria", { pessoa: nome, dia })}
          onClick={() => aoAbrirDetalhe(item)}
        >
          {t("rhFila.ausencias.verDetalhe")}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}
