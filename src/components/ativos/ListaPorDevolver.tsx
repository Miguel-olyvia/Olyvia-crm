/**
 * As pessoas que saem e o que ainda têm por devolver, por ordem de saída: nome, data, dias que faltam («já saiu» a vermelho) e os itens
 * (equipamento do RH, viaturas da Frota, lugares de licença e linhas de comunicações, com a etiqueta de cada um). Só apresenta: o que cada pessoa vê decide-se na base. Sem o
 * acesso completo (`detalhe = false`) não há pessoas nem itens, só as contagens e a explicação. Partilhada pelo separador «Saídas» dos Ativos e
 * pelo bloco «Por devolver» do RH. Um lugar de licença (P4) nunca leva ligação para um ativo; quem edita licenças (`podeGerirLicencas`) vê «Libertar lugar» e
 * «Reatribuir». Uma linha (P5) também nunca leva ligação para um ativo; quem edita linhas (`podeGerirLinhas`) vê «Devolver linha» e «Reatribuir». Os itens que o utilizador
 * não pode ver não vêm na lista: a base di-los contados em `ocultos`, e aqui diz-se quantos são e a quem pedir.
 */
import { useRef, useState } from "react";
import { Car, CalendarClock, KeyRound, Laptop, Lock, Smartphone, TriangleAlert, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { chaveDiasRestantes, ordenarPorSaida, ROTA_FROTA, type ItemPorDevolver, type ItensOcultos, type PessoaPorDevolver, type PorDevolver } from "@/components/ativos/lib/porDevolver";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { FecharLinhaDialogo, type LinhaAFechar } from "./FecharLinhaDialogo";
import { FecharLugarDialogo, type LugarAFechar } from "./FecharLugarDialogo";
import { formatarNumero } from "./lib/linhas";
import { seguinteNaLista, useFocoAposFecho } from "./useFocoAposFecho";

/** Quando faltam tantos dias (ou menos) a saída ganha o tom de aviso. */
const DIAS_DE_AVISO = 7;

function tomDosDias(dias: number | null): { classes: string; Icone: LucideIcon } {
  if (dias !== null && dias < 0) return { classes: toneBadge.bad, Icone: TriangleAlert };
  if (dias !== null && dias <= DIAS_DE_AVISO) return { classes: toneBadge.warn, Icone: CalendarClock };
  return { classes: toneBadge.neutral, Icone: CalendarClock };
}

function EtiquetaDias({ dias }: { dias: number | null }) {
  const { t } = useTranslation();
  const { classes, Icone } = tomDosDias(dias);
  return (
    <span className={cn("inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", classes)}>
      <Icone aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
      {t(chaveDiasRestantes(dias), { n: dias ?? 0 })}
    </span>
  );
}

const ICONE_ORIGEM: Record<ItemPorDevolver["origem"], LucideIcon> = { ativo: Laptop, frota: Car, licenca: KeyRound, linha: Smartphone };
const CHAVE_ORIGEM: Record<ItemPorDevolver["origem"], string> = {
  ativo: "ativos.saidas.item.ativo", frota: "ativos.saidas.item.frota", licenca: "ativos.saidas.item.licenca", linha: "ativos.saidas.item.linha",
};

interface AcaoLicenca {
  /** O lugar a libertar ou reatribuir (o diálogo abre aqui), com o botão que se carregou: é para onde o foco volta se se desistir. */
  aoEscolher: (item: ItemPorDevolver, modo: "libertar" | "reatribuir", botao: HTMLElement) => void;
}

interface AcaoLinha {
  /** A linha a devolver ou reatribuir (o `itemId` é a atribuição), com o botão que se carregou: é para onde o foco volta se se desistir. */
  aoEscolher: (item: ItemPorDevolver, modo: "devolver" | "reatribuir", botao: HTMLElement) => void;
}

function LinhaItem({ item, ligacaoFrota, acao, acaoLinha }: { item: ItemPorDevolver; ligacaoFrota: boolean; acao: AcaoLicenca | null; acaoLinha: AcaoLinha | null }) {
  const { t } = useTranslation();
  const frota = item.origem === "frota";
  const licenca = item.origem === "licenca";
  const linha = item.origem === "linha";
  const Icone = ICONE_ORIGEM[item.origem];
  const nome = item.nome ?? (linha ? t("ativos.saidas.item.linhaSemNome") : t("ativos.saidas.item.semNome"));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted/40 px-3 py-2.5 text-sm">
      <Icone aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", frota || licenca || linha ? toneBadge.info : toneBadge.neutral)}>
        {t(CHAVE_ORIGEM[item.origem])}
      </span>
      {item.codigo && <span className="font-mono text-xs font-semibold tabular-nums">{linha ? formatarNumero(item.codigo) : item.codigo}</span>}
      <span className="min-w-0 flex-1 font-medium">{nome}</span>
      {item.desde && <span className="text-xs text-muted-foreground">{t("ativos.saidas.item.desde", { data: dataPt(item.desde) })}</span>}
      {licenca && acao && (
        <span className="flex flex-wrap gap-2">
          <Button
            type="button" variant="outline" size="sm" aria-label={t("ativos.lic.lugar.libertarDe", { nome })} data-lugar-id={item.itemId}
            onClick={(e) => acao.aoEscolher(item, "libertar", e.currentTarget)} className={cn("min-h-11 rounded-xl", FOCO)}
          >
            {t("ativos.lic.lugar.libertar")}
          </Button>
          <Button
            type="button" variant="outline" size="sm" aria-label={t("ativos.lic.lugar.reatribuirDe", { nome })} onClick={(e) => acao.aoEscolher(item, "reatribuir", e.currentTarget)}
            className={cn("min-h-11 rounded-xl", FOCO)}
          >
            {t("ativos.lic.lugar.reatribuir")}
          </Button>
        </span>
      )}
      {linha && acaoLinha && (
        <span className="flex flex-wrap gap-2">
          <Button
            type="button" variant="outline" size="sm" aria-label={t("ativos.lin.fechar.devolverDe", { nome })} data-lugar-id={item.itemId}
            onClick={(e) => acaoLinha.aoEscolher(item, "devolver", e.currentTarget)} className={cn("min-h-11 rounded-xl", FOCO)}
          >
            {t("ativos.lin.fechar.titulo.devolver")}
          </Button>
          <Button
            type="button" variant="outline" size="sm" aria-label={t("ativos.lin.fechar.reatribuirDe", { nome })} onClick={(e) => acaoLinha.aoEscolher(item, "reatribuir", e.currentTarget)}
            className={cn("min-h-11 rounded-xl", FOCO)}
          >
            {t("ativos.lin.fechar.reatribuir")}
          </Button>
        </span>
      )}
      {frota && ligacaoFrota && (
        <Link to={ROTA_FROTA} className={cn("inline-flex min-h-11 items-center rounded-md px-2 text-xs font-semibold text-primary underline-offset-2 hover:underline", FOCO)}>
          {t("ativos.saidas.item.verFrota")}
        </Link>
      )}
    </li>
  );
}

/** O que fica por resolver e o utilizador não vê: a quantidade de cada origem e a quem pedir (sem dados). */
function ItensEscondidos({ ocultos }: { ocultos: ItensOcultos | undefined }) {
  const { t } = useTranslation();
  if (!ocultos || (ocultos.licenca <= 0 && ocultos.linha <= 0 && ocultos.frota <= 0)) return null;
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      {ocultos.licenca > 0 && (
        <p role="note">{ocultos.licenca === 1 ? t("ativos.saidas.oculta.licenca.um") : t("ativos.saidas.oculta.licenca.varios", { n: ocultos.licenca })}</p>
      )}
      {ocultos.linha > 0 && (
        <p role="note">{ocultos.linha === 1 ? t("ativos.saidas.oculta.linha.um") : t("ativos.saidas.oculta.linha.varios", { n: ocultos.linha })}</p>
      )}
      {ocultos.frota > 0 && (
        <p role="note">{ocultos.frota === 1 ? t("ativos.saidas.oculta.frota.um") : t("ativos.saidas.oculta.frota.varios", { n: ocultos.frota })}</p>
      )}
    </div>
  );
}

interface ItensProps {
  itens: readonly ItemPorDevolver[];
  ligacaoFrota: boolean;
  nome: string;
  /** `ativos.licencas.edit`: oferece «Libertar lugar» e «Reatribuir» nos lugares de licença. */
  podeGerirLicencas?: boolean;
  /** `ativos.linhas.edit`: oferece «Devolver linha» e «Reatribuir» nas linhas de comunicações. */
  podeGerirLinhas?: boolean;
  /** A pessoa que sai: não se oferece como destino ao reatribuir um lugar seu. */
  pessoaId?: string | null;
  /** O que a pessoa tem por devolver e o utilizador não pode ver. */
  ocultos?: ItensOcultos;
}

/** Só os itens de uma pessoa (no diálogo de Terminar, onde o nome e a data já se sabem). */
export function ItensPorDevolver({ itens, ligacaoFrota, nome, podeGerirLicencas = false, podeGerirLinhas = false, pessoaId = null, ocultos }: ItensProps) {
  const { t } = useTranslation();
  const [aFechar, setAFechar] = useState<{ lugar: LugarAFechar; modo: "libertar" | "reatribuir" } | null>(null);
  const [aFecharLinha, setAFecharLinha] = useState<{ alvo: LinhaAFechar; modo: "devolver" | "reatribuir" } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const avisoRef = useRef<HTMLParagraphElement>(null);
  // Os lugares de licença e as linhas com botão, pela ordem em que aparecem: ao gravar, o foco vai ao seguinte, ou ao aviso se já não há nenhum.
  const idsComAcao = itens.filter((i) => (i.origem === "licenca" && podeGerirLicencas) || (i.origem === "linha" && podeGerirLinhas)).map((i) => i.itemId);
  const foco = useFocoAposFecho({ idsAbertos: idsComAcao, aoSemSeguinte: () => avisoRef.current });
  const acao: AcaoLicenca | null = podeGerirLicencas
    ? {
        aoEscolher: (i, modo, botao) => {
          foco.abrir(botao, seguinteNaLista(idsComAcao, i.itemId));
          setAviso(null);
          setAFechar({ modo, lugar: { id: i.itemId, descricao: i.nome ?? t("ativos.saidas.item.semNome"), desde: i.desde, pessoaAtualId: pessoaId } });
        },
      }
    : null;
  const acaoLinha: AcaoLinha | null = podeGerirLinhas
    ? {
        aoEscolher: (i, modo, botao) => {
          foco.abrir(botao, seguinteNaLista(idsComAcao, i.itemId));
          setAviso(null);
          const descricao = [i.codigo ? formatarNumero(i.codigo) : null, i.nome].filter(Boolean).join(" · ");
          setAFecharLinha({ modo, alvo: { id: i.itemId, descricao: descricao !== "" ? descricao : t("ativos.saidas.item.linhaSemNome"), desde: i.desde, pessoaAtualId: pessoaId } });
        },
      }
    : null;
  return (
    <>
      {aviso && <p ref={avisoRef} role="status" tabIndex={-1} className={cn("rounded-xl px-3 py-2 text-sm font-medium outline-none", FOCO, toneBadge.ok)}>{aviso}</p>}
      {itens.length > 0 && (
        <ul aria-label={t("ativos.saidas.item.lista", { nome })} className="space-y-1.5">
          {itens.map((i) => <LinhaItem key={`${i.origem}-${i.itemId}`} item={i} ligacaoFrota={ligacaoFrota} acao={acao} acaoLinha={acaoLinha} />)}
        </ul>
      )}
      <ItensEscondidos ocultos={ocultos} />
      {podeGerirLicencas && (
        <FecharLugarDialogo
          lugar={aFechar?.lugar ?? null} modo={aFechar?.modo ?? "libertar"} aoFechar={() => setAFechar(null)} aoFecharFoco={foco.aoFecharFoco}
          aoFeito={({ modo }) => {
            if (aFechar) foco.gravado(aFechar.lugar.id);
            setAviso(t(modo === "reatribuir" ? "ativos.lic.aviso.reatribuido" : "ativos.lic.aviso.libertado"));
          }}
        />
      )}
      {podeGerirLinhas && (
        <FecharLinhaDialogo
          alvo={aFecharLinha?.alvo ?? null} modo={aFecharLinha?.modo ?? "devolver"} aoFechar={() => setAFecharLinha(null)} aoFecharFoco={foco.aoFecharFoco}
          aoFeito={({ modo }) => {
            if (aFecharLinha) foco.gravado(aFecharLinha.alvo.id);
            setAviso(t(modo === "reatribuir" ? "ativos.lin.aviso.reatribuida" : "ativos.lin.aviso.devolvida"));
          }}
        />
      )}
    </>
  );
}

function CartaoPessoa({ p, ligacaoFrota, podeGerirLicencas, podeGerirLinhas }: { p: PessoaPorDevolver; ligacaoFrota: boolean; podeGerirLicencas: boolean; podeGerirLinhas: boolean }) {
  const { t } = useTranslation();
  const nome = p.nome ?? t("ativos.saidas.semNome");
  const n = p.itens.length || p.nItens;
  return (
    <li data-pessoa={p.pessoaId} className="space-y-3 border-b p-4 last:border-b-0 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-base font-semibold">{nome}</p>
          <p className="text-xs text-muted-foreground">
            {p.saidaPrevista && <><span>{t("ativos.saidas.sai", { data: dataPt(p.saidaPrevista) })}</span>{" · "}</>}
            <span>{t(`ativos.saidas.origem.${p.origem}`)}</span>
          </p>
        </div>
        <EtiquetaDias dias={p.diasRestantes} />
        <span className="text-sm font-semibold tabular-nums">{n === 1 ? t("ativos.saidas.itens.um") : t("ativos.saidas.itens.varios", { n })}</span>
      </div>
      <ItensPorDevolver itens={p.itens} ligacaoFrota={ligacaoFrota} nome={nome} podeGerirLicencas={podeGerirLicencas} podeGerirLinhas={podeGerirLinhas} pessoaId={p.pessoaId} ocultos={p.ocultos} />
    </li>
  );
}

export function ListaPorDevolver({ dados, ligacaoFrota, podeGerirLicencas = false, podeGerirLinhas = false }: { dados: PorDevolver; ligacaoFrota: boolean; podeGerirLicencas?: boolean; podeGerirLinhas?: boolean }) {
  const { t } = useTranslation();
  if (!dados.detalhe) {
    return (
      <div className="space-y-2 p-5 text-sm">
        <p className="font-semibold tabular-nums">{t("ativos.saidas.contagens", { pessoas: dados.totalPessoas, itens: dados.totalItens })}</p>
        <p className="flex items-start gap-2 text-muted-foreground">
          <Lock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("ativos.saidas.soContagens")}
        </p>
      </div>
    );
  }
  if (dados.pessoas.length === 0) {
    return <p className="px-5 py-12 text-center text-sm text-muted-foreground">{t("ativos.saidas.vazio", { n: dados.dias })}</p>;
  }
  return (
    <ul>
      {ordenarPorSaida(dados.pessoas).map((p) => <CartaoPessoa key={p.pessoaId} p={p} ligacaoFrota={ligacaoFrota} podeGerirLicencas={podeGerirLicencas} podeGerirLinhas={podeGerirLinhas} />)}
    </ul>
  );
}
