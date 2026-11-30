/**
 * O separador «Viaturas» dos Ativos (P7): as viaturas da Frota com o que ela não guarda (o código, o contrato, o cartão de combustível, a Via Verde e o GPS) e a empresa utilizadora. A
 * viatura continua a editar-se na Frota (a ligação no título leva lá): aqui só se vê, com os km contratados contra os atuais, os meses que faltam ao contrato, o seguro e a inspeção em
 * vigor e a cedência. Só quem tem `fleet.manage` vê o cartão (os 4 últimos dígitos), a Via Verde e o GPS e tem «Editar contrato» e «Ceder»; a renda só com `fleet.costs`. As viaturas que
 * outra empresa do grupo cedeu a esta têm a sua secção, só com a matrícula, o modelo, o código, a empresa proprietária e as datas. Só apresenta: a leitura é `useViaturasPatrimonio`
 * (cliente tolerante, que diz «por aplicar», «sem acesso» e «erro» sem derrubar o resto do ecrã) e quem decide o que se vê e se faz é a base (`podeGerir`, `podeVerCustos`).
 */
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Car, CircleCheck, Search, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useViaturasPatrimonio } from "@/hooks/ativos/useViaturasPatrimonio";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { CedenciaDialogo, type AvisoCedencia } from "./CedenciaDialogo";
import { ViaturaContratoSheet, type AvisoContratoGuardado } from "./ViaturaContratoSheet";
import { dinheiro } from "./lib/licencas";
import {
  estadoDoContrato, formatarKm, kmDoContrato, mesesEmFalta, prazoDe, type CedenciaAtual, type PrazoDeViatura, type ViaturaCedida, type ViaturaLista,
} from "./lib/viaturas";

/** O máximo de viaturas que a base devolve por pedido. */
const LIMITE_DA_BASE = 500;
const ID_PROCURAR = "viaturas-procurar";
/** O endereço da Frota onde as viaturas se editam. */
export const ROTA_VIATURAS_FROTA = "/frota/viaturas";
const CARTAO = "rounded-2xl border bg-card shadow-sm";

interface Props {
  organizationId: string;
  /** Hoje (AAAA-MM-DD): o contrato, o seguro e a inspeção. */
  hoje: string;
}

/** Sem maiúsculas nem acentos, para «renault» achar «Renault» e «inspecao» achar «Inspeção». */
const normalizar = (texto: string): string => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** O código antigo só se pesquisa quando se pode ver (quem só vê a Frota não o descobre a pesquisar). */
function filtrar(viaturas: readonly ViaturaLista[], texto: string, podeGerir: boolean): ViaturaLista[] {
  const procura = normalizar(texto);
  if (procura === "") return [...viaturas];
  return viaturas.filter((v) => [v.matricula, v.marca, v.modelo, `${v.marca} ${v.modelo}`, v.codigo, podeGerir ? v.codigoAntigo : null].some((c) => normalizar(c ?? "").includes(procura)));
}

function Etiqueta({ classes, children }: { classes: string; children: string }) {
  return <span className={cn("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", classes)}>{children}</span>;
}

const TOM_DO_PRAZO: Record<PrazoDeViatura, string> = { isento: toneBadge.neutral, semData: toneBadge.neutral, vencido: toneBadge.bad, breve: toneBadge.warn, ok: "" };

function LinhaDoPrazo({ nome, data, isento, hoje }: { nome: string; data: string | null; isento: boolean; hoje: string }) {
  const { t } = useTranslation();
  const prazo = prazoDe(data, isento, hoje);
  const estado = prazo === "isento" || prazo === "semData" ? t(`ativos.via.prazo.${prazo}`) : t(`ativos.via.prazo.${prazo}`, { data: dataPt(data ?? "") });
  return <span className={cn("block rounded px-1 text-xs text-muted-foreground", TOM_DO_PRAZO[prazo] !== "" && cn(TOM_DO_PRAZO[prazo], "font-medium"))}>{`${nome}: ${estado}`}</span>;
}

function TextoDaCedencia({ c }: { c: CedenciaAtual }) {
  const { t } = useTranslation();
  const frase = c.ate ? t("ativos.via.cedida.deAte", { empresa: c.empresa, desde: dataPt(c.desde), ate: dataPt(c.ate) }) : t("ativos.via.cedida.desde", { empresa: c.empresa, desde: dataPt(c.desde) });
  return (
    <span className="block text-xs">
      <span className="font-medium">{frase}</span>
      {c.nota && <span className="block text-muted-foreground">{c.nota}</span>}
    </span>
  );
}

interface LinhaProps {
  viatura: ViaturaLista;
  hoje: string;
  podeGerir: boolean;
  podeVerCustos: boolean;
  podeCeder: boolean;
  aoEditar: (v: ViaturaLista, el: HTMLElement) => void;
  aoCeder: (v: ViaturaLista, el: HTMLElement) => void;
}

function Viatura({ viatura: v, hoje, podeGerir, podeVerCustos, podeCeder, aoEditar, aoCeder }: LinhaProps) {
  const { t } = useTranslation();
  const km = kmDoContrato(v);
  const contrato = estadoDoContrato(v, hoje);
  const meses = mesesEmFalta(v.contratoFim, hoje);
  return (
    <li className="space-y-3 border-b px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[2_1_14rem] space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold tabular-nums">{v.matricula}</span>
            <Etiqueta classes={v.estado === "active" ? toneBadge.ok : v.estado === "workshop" ? toneBadge.warn : toneBadge.neutral}>{t(`ativos.via.estado.${v.estado}`)}</Etiqueta>
          </div>
          <span className="block text-sm">{`${v.marca} ${v.modelo}`.trim()}</span>
          <span className={cn("block text-xs", v.codigo ? "font-medium tabular-nums" : "text-muted-foreground")}>{v.codigo ?? t("ativos.via.semCodigo")}</span>
          {podeGerir && v.codigoAntigo && <span className="block text-xs text-muted-foreground">{t("ativos.via.codigoAntigo", { codigo: v.codigoAntigo })}</span>}
        </div>

        <div className="min-w-0 flex-[2_1_14rem] space-y-1 text-sm">
          {km ? (
            <>
              <span className="block tabular-nums">{t("ativos.via.km.uso", { atuais: formatarKm(km.atuais), contratados: formatarKm(km.contratados), pct: km.percentagem })}</span>
              <span className={cn("block text-xs", km.excedido ? "font-medium text-red-700 dark:text-red-400" : "text-muted-foreground")}>
                {km.excedido ? t("ativos.via.km.excedeu", { n: formatarKm(-km.restantes) }) : t("ativos.via.km.restam", { n: formatarKm(km.restantes) })}
              </span>
            </>
          ) : (
            <span className="block tabular-nums text-muted-foreground">{t("ativos.via.km.so", { atuais: formatarKm(v.kmAtuais) })}</span>
          )}
          {contrato === "semContrato" ? (
            <span className="block text-xs text-muted-foreground">{t("ativos.via.contrato.sem")}</span>
          ) : contrato === "terminado" ? (
            <span className="block text-xs font-medium text-red-700 dark:text-red-400">{t("ativos.via.contrato.terminado", { data: dataPt(v.contratoFim ?? "") })}</span>
          ) : (
            <span className="block text-xs text-muted-foreground">
              {v.contratoFim ? t("ativos.via.contrato.ate", { data: dataPt(v.contratoFim) }) : t("ativos.via.contrato.desde", { data: dataPt(v.contratoInicio ?? "") })}
              {meses !== null && <span className={cn("ml-1", contrato === "terminaEmBreve" && "font-medium text-amber-800 dark:text-warning")}>{`· ${t(meses === 1 ? "ativos.via.contrato.mes" : "ativos.via.contrato.meses", { n: meses })}`}</span>}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-[1_1_12rem] space-y-1">
          <LinhaDoPrazo nome={t("ativos.via.seguro")} data={v.seguroAte} isento={v.seguroIsento} hoje={hoje} />
          {podeVerCustos && v.seguroValor !== null && <span className="block px-1 text-xs tabular-nums text-muted-foreground">{`(${dinheiro(v.seguroValor, "EUR")})`}</span>}
          <LinhaDoPrazo nome={t("ativos.via.inspecao")} data={v.inspecaoAte} isento={v.inspecaoIsenta} hoje={hoje} />
          {podeVerCustos && v.rendaMensal !== null && <span className="block px-1 text-xs font-semibold tabular-nums">{t("ativos.via.renda", { valor: dinheiro(v.rendaMensal, "EUR") })}</span>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {v.manutencaoIncluida && <Etiqueta classes={toneBadge.info}>{t("ativos.via.manutencaoIncluida")}</Etiqueta>}
        {v.seguroIncluido && <Etiqueta classes={toneBadge.info}>{t("ativos.via.seguroIncluido")}</Etiqueta>}
        {podeGerir && v.cartaoUltimos4 && <span className="text-xs text-muted-foreground">{t("ativos.via.cartao", { n: v.cartaoUltimos4 })}</span>}
        {podeGerir && v.viaVerdeId && <span className="text-xs text-muted-foreground">{t("ativos.via.viaVerde", { id: v.viaVerdeId })}</span>}
        {podeGerir && v.gpsImei && <span className="text-xs text-muted-foreground">{t("ativos.via.gps", { imei: v.gpsImei })}</span>}
      </div>

      {v.cedencia && <TextoDaCedencia c={v.cedencia} />}

      {podeGerir && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button" variant="outline" aria-label={`${t(v.temRegisto ? "ativos.via.editarContrato" : "ativos.via.registarContrato")} ${v.matricula}`}
            onClick={(e) => aoEditar(v, e.currentTarget)} className={cn("min-h-11 rounded-xl", FOCO)}
          >
            {t(v.temRegisto ? "ativos.via.editarContrato" : "ativos.via.registarContrato")}
          </Button>
          {(podeCeder || v.cedencia) && (
            <Button
              type="button" variant="outline" aria-label={`${t(v.cedencia ? "ativos.via.terminarCedencia" : "ativos.via.ceder")} ${v.matricula}`}
              onClick={(e) => aoCeder(v, e.currentTarget)} className={cn("min-h-11 rounded-xl", FOCO)}
            >
              {t(v.cedencia ? "ativos.via.terminarCedencia" : "ativos.via.ceder")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function Cedida({ c }: { c: ViaturaCedida }) {
  const { t } = useTranslation();
  return (
    <li className="space-y-0.5 border-b px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-semibold tabular-nums">{c.matricula}</span>
        <span className="text-sm">{`${c.marca} ${c.modelo}`.trim()}</span>
        {c.codigo && <span className="text-xs font-medium tabular-nums text-muted-foreground">{c.codigo}</span>}
      </div>
      <span className="block text-xs text-muted-foreground">
        {c.ate
          ? t("ativos.via.cedidas.deAte", { empresa: c.empresaProprietaria, desde: dataPt(c.desde), ate: dataPt(c.ate) })
          : t("ativos.via.cedidas.de", { empresa: c.empresaProprietaria, desde: dataPt(c.desde) })}
      </span>
    </li>
  );
}

interface FolhaAberta {
  aberto: boolean;
  viatura: ViaturaLista | null;
}

export function ViaturasPainel({ organizationId, hoje }: Props) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState("");
  const [folha, setFolha] = useState<FolhaAberta>({ aberto: false, viatura: null });
  const [aCeder, setACeder] = useState<ViaturaLista | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Quem abriu a folha ou o diálogo: ao fechar, o foco volta lá.
  const origem = useRef<HTMLElement | null>(null);
  const leitura = useViaturasPatrimonio({ organizationId, enabled: true });
  const dados = leitura.dados;
  const visiveis = useMemo(() => (dados ? filtrar(dados.viaturas, texto, dados.podeGerir) : []), [dados, texto]);

  const devolverFoco = (ev: Event) => {
    if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
    const alvo = origem.current;
    if (alvo?.isConnected) {
      ev.preventDefault();
      alvo.focus();
    }
  };
  const editar = (v: ViaturaLista, el: HTMLElement) => {
    origem.current = el;
    setAviso(null);
    setFolha({ aberto: true, viatura: v });
  };
  const ceder = (v: ViaturaLista, el: HTMLElement) => {
    origem.current = el;
    setAviso(null);
    setACeder(v);
  };
  const aoGuardarContrato = ({ matricula }: AvisoContratoGuardado) => setAviso(t("ativos.via.aviso.contrato", { matricula }));
  const aoCedencia = ({ matricula, terminada, empresa }: AvisoCedencia) =>
    setAviso(t(terminada ? "ativos.via.aviso.terminada" : "ativos.via.aviso.cedida", { matricula, empresa }));

  const podeGerir = dados?.podeGerir === true;
  const podeVerCustos = dados?.podeVerCustos === true;
  const pesquisaAtiva = texto.trim() !== "";
  const semViaturas = dados !== null && dados.viaturas.length === 0;

  return (
    <section aria-labelledby="viaturas-titulo" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="viaturas-titulo" className="text-xl font-bold tracking-tight sm:text-2xl">{t("ativos.via.titulo")}</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">{t("ativos.via.sub")}</p>
        </div>
        <Link to={ROTA_VIATURAS_FROTA} className={cn("inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold text-primary hover:bg-muted/50", FOCO)}>
          {t("ativos.via.abrirFrota")}
        </Link>
      </div>

      {leitura.estado === "a_carregar" && <OlyviaLoader size={16} text={t("ativos.via.aCarregar")} className="flex-row justify-start" />}
      {leitura.estado === "indisponivel" && (
        <div role="status" className={cn(CARTAO, "space-y-1 border-dashed p-6 shadow-none")}>
          <p className="font-semibold">{t("ativos.via.indisponivel")}</p>
          <p className="text-sm text-muted-foreground">{t("ativos.via.indisponivelAjuda")}</p>
        </div>
      )}
      {leitura.estado === "recusado" && (
        <div role="status" className={cn(CARTAO, "space-y-1 border-dashed p-6 shadow-none")}>
          <p className="font-semibold">{t("ativos.via.semAcesso")}</p>
          <p className="text-sm text-muted-foreground">{t("ativos.via.semAcessoAjuda")}</p>
        </div>
      )}
      {leitura.estado === "erro" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm font-medium text-red-700 dark:text-red-400">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{leitura.mensagem ?? t("ativos.via.erroLer")}</span>
          <Button type="button" variant="outline" onClick={leitura.refazer} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.tentarDeNovo")}</Button>
        </div>
      )}
      {/* Uma releitura que falha com dados na mão não tira a lista: fica e este aviso diz que falhou. */}
      {leitura.estado === "ok" && leitura.mensagem && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm font-medium text-red-700 dark:text-red-400">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{leitura.mensagem}</span>
          <Button type="button" variant="outline" onClick={leitura.refazer} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.tentarDeNovo")}</Button>
        </div>
      )}

      {leitura.estado === "ok" && dados && (
        <>
          {(!semViaturas || dados.cedidas.length === 0) && (
            <div className={cn(CARTAO, "overflow-hidden")} aria-busy={leitura.aAtualizar}>
              {!semViaturas && (
                <div className="flex flex-wrap items-center gap-3 border-b p-4 sm:px-5">
                  <div className="relative min-w-0 flex-[1_1_16rem]">
                    <Label htmlFor={ID_PROCURAR} className="sr-only">{t("ativos.via.procurar")}</Label>
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id={ID_PROCURAR} type="search" value={texto} placeholder={t("ativos.via.procurarMarca")} autoComplete="off"
                      onChange={(e) => { setTexto(e.target.value); setAviso(null); }} className={cn("h-11 rounded-xl pl-10 pr-12 [&::-webkit-search-cancel-button]:hidden", FOCO)}
                    />
                    {pesquisaAtiva && (
                      <button
                        type="button" onClick={() => setTexto("")} aria-label={t("ativos.filtro.limpar")}
                        className={cn("absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCO)}
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p
                    role="status" aria-live="polite"
                    className={cn("min-h-5 text-sm tabular-nums text-muted-foreground sm:ml-auto", aviso && cn("flex w-full items-start gap-2 rounded-xl px-3 py-2 font-medium sm:w-auto", toneBadge.ok))}
                  >
                    {aviso && <CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
                    {aviso ?? t("ativos.via.resumoContagem", { n: visiveis.length, total: dados.viaturas.length })}
                  </p>
                </div>
              )}
              {dados.truncado && (
                <div className="border-b p-4 sm:px-5">
                  <p role="note" className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-sm", toneBadge.warn)}>
                    <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    {t("ativos.via.truncado", { n: LIMITE_DA_BASE, total: dados.total })}
                  </p>
                </div>
              )}
              {semViaturas ? (
                <div className="flex flex-col items-center gap-4 px-5 py-12 text-center">
                  <span aria-hidden="true" className={cn("grid h-14 w-14 place-items-center rounded-2xl", toneBadge.info)}><Car className="h-7 w-7" /></span>
                  <div className="max-w-md space-y-1">
                    <p className="text-base font-semibold">{t("ativos.via.vazio")}</p>
                    <p className="text-sm text-muted-foreground">{t("ativos.via.vazioAjuda")}</p>
                  </div>
                </div>
              ) : visiveis.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
                  <Search aria-hidden="true" className="h-6 w-6 text-muted-foreground" />
                  <p className="max-w-xl text-sm text-muted-foreground">{t("ativos.via.vazioPesquisa")}</p>
                </div>
              ) : (
                <ul aria-label={t("ativos.via.lista")}>
                  {visiveis.map((v) => (
                    <Viatura
                      key={v.id} viatura={v} hoje={hoje} podeGerir={podeGerir} podeVerCustos={podeVerCustos} podeCeder={dados.empresasGrupo.length > 0}
                      aoEditar={editar} aoCeder={ceder}
                    />
                  ))}
                </ul>
              )}
            </div>
          )}

          {dados.cedidas.length > 0 && (
            <section aria-labelledby="viaturas-cedidas-titulo" className={cn(CARTAO, "overflow-hidden")}>
              <div className="space-y-1 border-b p-4 sm:px-5">
                <h3 id="viaturas-cedidas-titulo" className="text-base font-bold">{t("ativos.via.cedidas.titulo")}</h3>
                <p className="text-sm text-muted-foreground">{t("ativos.via.cedidas.sub")}</p>
              </div>
              <ul>{dados.cedidas.map((c) => <Cedida key={c.cedenciaId} c={c} />)}</ul>
            </section>
          )}
        </>
      )}

      <ViaturaContratoSheet
        aberto={folha.aberto} viatura={folha.viatura} aoFechar={() => setFolha((f) => ({ ...f, aberto: false }))} aoFecharFoco={devolverFoco} aoGuardar={aoGuardarContrato}
      />
      <CedenciaDialogo viatura={aCeder} empresas={dados?.empresasGrupo ?? []} hoje={hoje} aoFechar={() => setACeder(null)} aoFecharFoco={devolverFoco} aoGuardado={aoCedencia} />
    </section>
  );
}
