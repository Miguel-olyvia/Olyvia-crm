/**
 * Visao geral da ficha: o painel agregador, no molde do Factorial.
 *
 * QUATRO cartoes ja tem modulo real por tras -- Estado do ponto e Folha de
 * horas (`pessoas_horario_realizado`, ja trazido pela ficha), Ausencias
 * (pedidos pendentes, da leitura partilhada da ficha) e Compensacoes
 * (`pessoas_retribuicoes`, ja trazido pela ficha). Marca-los como "Em
 * construcao" quando ja respondem e pior do que nao ter o cartao: manda quem
 * usa a ficha para um separador vazio quando o separador ao lado ja tinha a
 * resposta.
 *
 * O cartao Ativos mostra quantos equipamentos tem a pessoa atribuidos (so a
 * contagem, com a mesma permissao que a aba Custo) e leva a essa aba. Os
 * cartoes Formacoes, Tarefas e Despesas foram retirados: nao havia modulo
 * por tras e ficavam vazios.
 *
 * A barra lateral DETALHES continua a ser dados reais, lidos do nucleo
 * `pessoas`.
 */
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Banknote,
  CalendarClock,
  Clock,
  Laptop,
  ListChecks,
} from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { useAusenciasDaFicha } from "@/components/rh-exemplo/ficha/ausenciasDaFichaContexto";
import { useEquipamentosCusto } from "@/components/rh-exemplo/hooks/useEquipamentosCusto";
import { formatarDuracao, hojeIso, minutosPrevistosNoMes } from "@/components/rh-exemplo/lib/assiduidade";
import { euros } from "@/components/rh-exemplo/custo/formato";
import type { DiaSemana, HorarioRealizado, Pessoa, PessoaRetribuicao, PessoaVinculo } from "@/components/rh-exemplo/tipos";

interface PessoaVisaoGeralTabProps {
  pessoa: Pessoa;
  /** Nome de quem a pessoa reporta, ja resolvido. `null` = sem chefia definida. */
  reportaANome: string | null;
  /** Nome da entidade legal, ja resolvido. */
  entidadeLegalNome: string | null;
  /**
   * Os vinculos da pessoa. Os dias de trabalho vem do EM VIGOR (activo ou
   * suspenso) -- `pessoas.dias_trabalho` e legenda legada desde 20261120140000
   * e a coluna foi largada em 20261125040000.
   */
  vinculos: PessoaVinculo[];
  /** Ja trazido pela ficha (`usePessoa`) -- sem consulta propria. */
  horarioRealizado: HorarioRealizado[];
  /** Ja trazido pela ficha (`usePessoa`) -- sem consulta propria. */
  retribuicao: PessoaRetribuicao | null;
  /** `hr.pessoas.horario_realizado.view`. Sem ela, Ponto e Folha de horas ficam sem numero. */
  podeVerRealizado: boolean;
  /**
   * `hr.ausencias.view || souAPessoa || hr.ausencias.aprovar.chefia` -- o
   * mesmo criterio de `PessoaAusenciasTab`. Sem ela, o cartao fica sem numero.
   */
  podeVerAusencias: boolean;
  /**
   * `hr.pessoas.retribuicao.view`. CRITICO: ser chefe de alguem nao da acesso
   * ao vencimento dessa pessoa -- sem esta permissao o cartao NUNCA mostra o
   * valor, so o estado de acesso.
   */
  podeVerRetribuicao: boolean;
  /** Muda o separador activo da ficha (o mesmo `?tab=` que a ficha ja usa). */
  onAbrirSeparador: (separador: string) => void;
}

const ESTADOS_PEDIDO_PENDENTE = ["pendente_chefia", "pendente_rh"];

/**
 * O mosaico do ícone de cada cartão (aspeto novo do RH): um tom suave por cartão, com par para o modo escuro. Decorativo:
 * o nome do cartão está sempre em texto.
 */
const TOM_ICONE: Record<string, string> = {
  "hr.visaoGeral.cards.ponto": "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "hr.pessoa.tabs.ausencias": "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "hr.visaoGeral.cards.folhaHoras": "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  "hr.visaoGeral.cards.activos": "bg-accent/10 text-pink-700 dark:bg-accent/20 dark:text-pink-300",
  "hr.visaoGeral.cards.compensacoes": "bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-300",
};

function MosaicoIcone({ labelKey, icon: Icon }: { labelKey: string; icon: typeof Clock }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex size-9 items-center justify-center rounded-xl", TOM_ICONE[labelKey] ?? "bg-muted text-muted-foreground")}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

/** O rótulo do cartão: pequeno, em maiúsculas e espaçado (como no protótipo). */
const ROTULO_CARTAO = "text-xs font-bold uppercase leading-snug tracking-[0.06em] text-muted-foreground";

/** Um cartao com moldura mas sem destino nem dados: o estado "em construcao". */
function CartaoVazio({ labelKey, icon }: { labelKey: string; icon: typeof Clock }) {
  const { t } = useTranslation();
  return (
    <Card className="rounded-[20px] border-dashed shadow-none">
      <CardHeader className="space-y-3 p-[18px] pb-2">
        <MosaicoIcone labelKey={labelKey} icon={icon} />
        <CardTitle className={ROTULO_CARTAO}>{t(labelKey)}</CardTitle>
      </CardHeader>
      <CardContent className="px-[18px] pb-[18px]">
        <Badge variant="outline" className="border-dashed text-xs font-normal text-muted-foreground">
          {t("hr.emConstrucao.title")}
        </Badge>
      </CardContent>
    </Card>
  );
}

/** Um cartao com dados reais: clicavel, leva ao separador onde a coisa vive. */
function CartaoComDados({
  labelKey,
  icon,
  valor,
  ariaLabel,
  onAbrir,
  acao,
}: {
  labelKey: string;
  icon: typeof Clock;
  valor: string;
  ariaLabel: string;
  onAbrir: () => void;
  /** Texto curto do destino (ex.: «Ver em Custo»), por baixo do valor. */
  acao?: string;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label={ariaLabel}
      className={cn(
        "w-full rounded-[20px] border border-border bg-card text-left text-card-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.06)]",
        "transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_8px_24px_hsl(var(--primary)/0.12)]",
        "motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      <CardHeader className="space-y-3 p-[18px] pb-2">
        <MosaicoIcone labelKey={labelKey} icon={icon} />
        <CardTitle className={ROTULO_CARTAO}>{t(labelKey)}</CardTitle>
      </CardHeader>
      <CardContent className="px-[18px] pb-[18px]">
        <p className="text-[15px] font-semibold leading-snug tabular-nums">{valor}</p>
        {acao && <p className="mt-1.5 text-[13px] font-semibold text-primary">{acao} <span aria-hidden="true">→</span></p>}
      </CardContent>
    </button>
  );
}

export function PessoaVisaoGeralTab({
  pessoa,
  reportaANome,
  entidadeLegalNome,
  vinculos,
  horarioRealizado,
  retribuicao,
  podeVerRealizado,
  podeVerAusencias,
  podeVerRetribuicao,
  onAbrirSeparador,
}: PessoaVisaoGeralTabProps) {
  const { t } = useTranslation();

  const vinculoEmVigor = vinculos.find(
    (vinculo) => vinculo.estado === "activo" || vinculo.estado === "suspenso",
  );

  const hoje = hojeIso();
  const mesActual = hoje.slice(0, 7);

  const minutosHoje = horarioRealizado
    .filter((linha) => linha.data === hoje)
    .reduce((soma, linha) => soma + (linha.minutos ?? 0), 0);

  const minutosEsteMes = horarioRealizado
    .filter((linha) => linha.data.startsWith(mesActual))
    .reduce((soma, linha) => soma + (linha.minutos ?? 0), 0);

  /**
   * O previsto do mes ate hoje, pelo horario CONTRATADO do vinculo em vigor
   * -- para o cartao "Folha de horas" mostrar as duas metades e a falta de
   * registos saltar a vista. `null` quando o vinculo nao tem horas semanais
   * ou dias uteis definidos: nesse caso o cartao volta ao texto antigo, so
   * com o realizado.
   */
  const minutosPrevistosEsteMes = vinculoEmVigor
    ? minutosPrevistosNoMes({
        mesActual,
        hoje,
        horasPeriodo: vinculoEmVigor.horas_periodo,
        horasFrequencia: vinculoEmVigor.horas_frequencia,
        diasUteis: vinculoEmVigor.dias_uteis,
        dataInicio: vinculoEmVigor.data_inicio,
        dataFim: vinculoEmVigor.data_fim,
      })
    : null;

  /**
   * Pedidos de ausencia pendentes: da leitura partilhada da ficha 360°
   * (`AusenciasDaFichaProvider`, a mesma pessoa e a mesma regra
   * `ctx.podeVerAusenciasResumo` que `podeVerAusencias`), sem consulta
   * propria. Sem permissao o fornecedor nao le nada; enquanto le, o cartao
   * diz "…" e nunca "sem pedidos".
   */
  const ausencias = useAusenciasDaFicha();
  const ausenciasPendentes = podeVerAusencias && ausencias && !ausencias.loading
    ? ausencias.pedidos.filter((pedido) => ESTADOS_PEDIDO_PENDENTE.includes(pedido.estado)).length
    : null;

  /**
   * Equipamentos atribuidos: so os desta pessoa e so com `hr.pessoas.retribuicao.view`, a mesma permissao que a base
   * exige a `rpc_hr_equipamentos_listar` (os equipamentos tem valor). O cartao mostra so a contagem, nunca valores.
   */
  const equipamentos = useEquipamentosCusto({ pessoaId: pessoa.id, enabled: podeVerRetribuicao });
  const activosAtribuidos = equipamentos.equipamentos?.filter((e) => e.estado === "atribuido" && !e.devolucao).length ?? null;
  const valorActivos = !podeVerRetribuicao
    ? t("hr.semAcesso")
    : equipamentos.erro
      ? t("hr.visaoGeral.activosErro")
      : activosAtribuidos === null
        ? t("hr.visaoGeral.activosACarregar")
        : activosAtribuidos > 0
          ? t("hr.visaoGeral.activosAtribuidos", { contagem: activosAtribuidos })
          : t("hr.visaoGeral.semActivos");

  const detalhes: Array<{ labelKey: string; valor: string | null }> = [
    { labelKey: "hr.detalhes.reportaA", valor: reportaANome },
    { labelKey: "hr.laborais.emailTrabalho", valor: pessoa.email_trabalho },
    { labelKey: "hr.detalhes.entidadeLegal", valor: entidadeLegalNome },
    { labelKey: "hr.detalhes.dataInicio", valor: pessoa.data_admissao },
    {
      labelKey: "hr.detalhes.diasTrabalho",
      valor:
        vinculoEmVigor?.dias_uteis && vinculoEmVigor.dias_uteis.length > 0
          ? vinculoEmVigor.dias_uteis.map((dia: DiaSemana) => t(`hr.dias.${dia}`)).join(" · ")
          : null,
    },
  ];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_18rem]">
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
        {podeVerRealizado ? (
          <CartaoComDados
            labelKey="hr.visaoGeral.cards.ponto"
            icon={Clock}
            valor={
              minutosHoje > 0
                ? t("hr.visaoGeral.pontoHoje", { duracao: formatarDuracao(minutosHoje) })
                : t("hr.visaoGeral.pontoSemRegisto")
            }
            ariaLabel={t("hr.visaoGeral.cards.ponto")}
            onAbrir={() => onAbrirSeparador("planeamento")}
          />
        ) : (
          // 14/12: sem permissão diz «Sem acesso», como o cartão Ausências (antes dizia «Em construção»).
          <CartaoComDados
            labelKey="hr.visaoGeral.cards.ponto"
            icon={Clock}
            valor={t("hr.semAcesso")}
            ariaLabel={`${t("hr.visaoGeral.cards.ponto")}: ${t("hr.semAcesso")}`}
            onAbrir={() => onAbrirSeparador("planeamento")}
          />
        )}

        <CartaoComDados
          labelKey="hr.pessoa.tabs.ausencias"
          icon={CalendarClock}
          valor={
            !podeVerAusencias
              ? t("hr.semAcesso")
              : ausenciasPendentes === null
                ? "…"
                : ausenciasPendentes > 0
                  ? t("hr.visaoGeral.ausenciasPendentes", { contagem: ausenciasPendentes })
                  : t("hr.visaoGeral.semPedidosPendentes")
          }
          ariaLabel={t("hr.pessoa.tabs.ausencias")}
          onAbrir={() => onAbrirSeparador("ausencias")}
        />

        {podeVerRealizado ? (
          <CartaoComDados
            labelKey="hr.visaoGeral.cards.folhaHoras"
            icon={ListChecks}
            valor={
              minutosPrevistosEsteMes !== null && minutosPrevistosEsteMes > 0
                ? t("hr.visaoGeral.horasEsteMesDePrevisto", {
                    realizado: formatarDuracao(minutosEsteMes),
                    previsto: formatarDuracao(minutosPrevistosEsteMes),
                  })
                : minutosEsteMes > 0
                  ? t("hr.visaoGeral.horasEsteMes", { duracao: formatarDuracao(minutosEsteMes) })
                  : t("hr.visaoGeral.semHorasEsteMes")
            }
            ariaLabel={t("hr.visaoGeral.cards.folhaHoras")}
            onAbrir={() => onAbrirSeparador("planeamento")}
          />
        ) : (
          <CartaoComDados
            labelKey="hr.visaoGeral.cards.folhaHoras"
            icon={ListChecks}
            valor={t("hr.semAcesso")}
            ariaLabel={`${t("hr.visaoGeral.cards.folhaHoras")}: ${t("hr.semAcesso")}`}
            onAbrir={() => onAbrirSeparador("planeamento")}
          />
        )}

        <CartaoComDados
          labelKey="hr.visaoGeral.cards.activos"
          icon={Laptop}
          valor={valorActivos}
          ariaLabel={`${t("hr.visaoGeral.cards.activos")}: ${valorActivos}. ${t("hr.visaoGeral.verEmCusto")}`}
          onAbrir={() => onAbrirSeparador("custo")}
          acao={t("hr.visaoGeral.verEmCusto")}
        />

        <CartaoComDados
          labelKey="hr.visaoGeral.cards.compensacoes"
          icon={Banknote}
          valor={
            !podeVerRetribuicao
              ? t("hr.semAcesso")
              : retribuicao
                ? retribuicao.moeda === "EUR"
                  ? euros(Number(retribuicao.valor_base), "—")
                  : `${retribuicao.valor_base} ${retribuicao.moeda}`
                : t("hr.visaoGeral.semRetribuicao")
          }
          ariaLabel={t("hr.visaoGeral.cards.compensacoes")}
          onAbrir={() => onAbrirSeparador("contratos")}
        />
      </div>

      <Card className="h-fit">
        <CardHeader className="px-5 pb-1 pt-5">
          <CardTitle className="text-base">
            {t("hr.detalhes.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border/70 px-5 pb-3">
          {detalhes.map(({ labelKey, valor }) => (
            <div key={labelKey} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-3">
              <p className="text-[13px] text-muted-foreground">{t(labelKey)}</p>
              <p className="text-right text-[13px] font-semibold">
                {valor ?? <span className="font-normal italic text-muted-foreground">{t("hr.campos.semValor")}</span>}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
