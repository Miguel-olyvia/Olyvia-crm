/**
 * O separador «Licenças» dos Ativos (P4): o título, «Registar licença» (só quando a base diz que o utilizador edita licenças), a pesquisa (produto e fabricante), o
 * filtro das canceladas e a lista com o resumo. Cada licença abre o detalhe; «Editar» (do detalhe) e «Registar licença» abrem o formulário. Só apresenta: a leitura é
 * `useLicencas` (cliente tolerante, que diz «por aplicar», «sem acesso» e «erro» sem derrubar o resto do ecrã) e quem decide o que se vê e se faz é a base (`podeEditar`,
 * `podeVerCustos`, `podeVerFornecedores`). A base devolve no máximo 500 licenças; acima disso o painel avisa que só se mostram as primeiras e que a pesquisa só
 * procura nessas (é no ecrã, não no servidor).
 */
import { useMemo, useRef, useState } from "react";
import { CircleCheck, KeyRound, Plus, Search, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { useLicencas } from "@/hooks/ativos/useLicencas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { LicencaDetalhe } from "./LicencaDetalhe";
import { LicencaSheet, type AvisoLicencaGuardada } from "./LicencaSheet";
import { ListaLicencas } from "./ListaLicencas";
import type { LicencaLida, LicencaLista } from "./lib/licencas";

/** O máximo de licenças que a base devolve por pedido. */
const LIMITE_DA_BASE = 500;
const ID_PROCURAR = "licencas-procurar";
const ID_CANCELADAS = "licencas-canceladas";
const CARTAO = "rounded-2xl border bg-card shadow-sm";

interface Props {
  organizationId: string;
  /** Hoje (AAAA-MM-DD): o estado das renovações. */
  hoje: string;
}

interface FolhaAberta {
  aberto: boolean;
  licenca: LicencaLida | null;
}

/** Sem maiúsculas nem acentos, para «microsoft» achar «Microsoft» e «antivirus» achar «Antivírus». */
const normalizar = (texto: string): string => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function filtrar(licencas: readonly LicencaLista[], texto: string): LicencaLista[] {
  const procura = normalizar(texto);
  if (procura === "") return [...licencas];
  return licencas.filter((l) => normalizar(l.produto).includes(procura) || normalizar(l.fabricante ?? "").includes(procura));
}

export function LicencasPainel({ organizationId, hoje }: Props) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState("");
  const [canceladas, setCanceladas] = useState(false);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [folha, setFolha] = useState<FolhaAberta>({ aberto: false, licenca: null });
  const [aviso, setAviso] = useState<string | null>(null);
  // Quem abriu o detalhe ou o formulário: ao fechar, o foco volta lá.
  const origem = useRef<HTMLElement | null>(null);
  const leitura = useLicencas({ organizationId, incluirCanceladas: canceladas, enabled: true });
  const dados = leitura.dados;
  const visiveis = useMemo(() => (dados ? filtrar(dados.licencas, texto) : []), [dados, texto]);

  const devolverFoco = (ev: Event) => {
    if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
    const alvo = origem.current;
    if (alvo?.isConnected) {
      ev.preventDefault();
      alvo.focus();
    }
  };
  const registar = (el: HTMLElement) => {
    origem.current = el;
    setAviso(null);
    setFolha({ aberto: true, licenca: null });
  };
  const editar = (licenca: LicencaLida) => {
    setDetalheId(null);
    setFolha({ aberto: true, licenca });
  };
  const aoGuardar = ({ produto, edicao }: AvisoLicencaGuardada) => setAviso(t(edicao ? "ativos.lic.aviso.guardada" : "ativos.lic.aviso.criada", { produto }));

  const podeEditar = dados?.podeEditar === true;
  const botaoRegistar = (
    <Button type="button" onClick={(e) => registar(e.currentTarget)} className={cn("min-h-11 gap-2 rounded-xl px-5 font-semibold shadow-md shadow-primary/20", FOCO)}>
      <Plus className="h-4 w-4" aria-hidden="true" />{t("ativos.lic.registar")}
    </Button>
  );
  const pesquisaAtiva = texto.trim() !== "";

  return (
    <section aria-labelledby="licencas-titulo" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="licencas-titulo" className="text-xl font-bold tracking-tight sm:text-2xl">{t("ativos.lic.titulo")}</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">{t("ativos.lic.sub")}</p>
        </div>
        {leitura.estado === "ok" && podeEditar && botaoRegistar}
      </div>

      {leitura.estado === "a_carregar" && <OlyviaLoader size={16} text={t("ativos.lic.aCarregar")} className="flex-row justify-start" />}
      {leitura.estado === "indisponivel" && (
        <div role="status" className={cn(CARTAO, "space-y-1 border-dashed p-6 shadow-none")}>
          <p className="font-semibold">{t("ativos.lic.indisponivel")}</p>
          <p className="text-sm text-muted-foreground">{t("ativos.lic.indisponivelAjuda")}</p>
        </div>
      )}
      {leitura.estado === "recusado" && (
        <div role="status" className={cn(CARTAO, "space-y-1 border-dashed p-6 shadow-none")}>
          <p className="font-semibold">{t("ativos.lic.semAcesso")}</p>
          <p className="text-sm text-muted-foreground">{t("ativos.lic.semAcessoAjuda")}</p>
        </div>
      )}
      {leitura.estado === "erro" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm font-medium text-red-700 dark:text-red-400">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{leitura.mensagem ?? t("ativos.lic.erroLer")}</span>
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
        <div className={cn(CARTAO, "overflow-hidden")} aria-busy={leitura.aAtualizar}>
          <div className="flex flex-wrap items-center gap-3 border-b p-4 sm:px-5">
            <div className="relative min-w-0 flex-[1_1_16rem]">
              <Label htmlFor={ID_PROCURAR} className="sr-only">{t("ativos.lic.procurar")}</Label>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={ID_PROCURAR} type="search" value={texto} placeholder={t("ativos.lic.procurarMarca")} autoComplete="off"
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
            <label htmlFor={ID_CANCELADAS} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
              <input id={ID_CANCELADAS} type="checkbox" checked={canceladas} onChange={(e) => { setCanceladas(e.target.checked); setAviso(null); }} className={cn("h-5 w-5", FOCO)} />
              {t("ativos.lic.mostrarCanceladas")}
            </label>
            <p
              role="status" aria-live="polite"
              className={cn("min-h-5 text-sm tabular-nums text-muted-foreground sm:ml-auto", aviso && cn("flex w-full items-start gap-2 rounded-xl px-3 py-2 font-medium sm:w-auto", toneBadge.ok))}
            >
              {aviso && <CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
              {aviso ?? t("ativos.lic.resumoContagem", { n: visiveis.length, total: dados.licencas.length })}
            </p>
          </div>
          {dados.truncado && (
            <div className="border-b p-4 sm:px-5">
              <p role="note" className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-sm", toneBadge.warn)}>
                <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                {t("ativos.lic.truncado", { n: LIMITE_DA_BASE, total: dados.total })}
              </p>
            </div>
          )}
          {dados.licencas.length === 0 ? (
            <div className="flex flex-col items-center gap-4 px-5 py-12 text-center">
              <span aria-hidden="true" className={cn("grid h-14 w-14 place-items-center rounded-2xl", toneBadge.info)}><KeyRound className="h-7 w-7" /></span>
              <div className="max-w-md space-y-1">
                <p className="text-base font-semibold">{t("ativos.lic.vazio")}</p>
                <p className="text-sm text-muted-foreground">{t("ativos.lic.vazioAjuda")}</p>
              </div>
              {podeEditar ? botaoRegistar : <p className="text-sm text-muted-foreground">{t("ativos.lic.vazioSoVer")}</p>}
            </div>
          ) : visiveis.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <Search aria-hidden="true" className="h-6 w-6 text-muted-foreground" />
              <p className="max-w-xl text-sm text-muted-foreground">
                {dados.truncado
                  ? t("ativos.lic.vazioPesquisaTruncado", { n: dados.licencas.length, resto: Math.max(dados.total - dados.licencas.length, 0) })
                  : t("ativos.lic.vazioPesquisa")}
              </p>
            </div>
          ) : (
            <ListaLicencas licencas={visiveis} podeVerCustos={dados.podeVerCustos} hoje={hoje} aoAbrir={(l, el) => { origem.current = el; setAviso(null); setDetalheId(l.id); }} />
          )}
        </div>
      )}

      <LicencaDetalhe licencaId={detalheId} hoje={hoje} aoFechar={() => setDetalheId(null)} aoFecharFoco={devolverFoco} aoEditar={editar} />
      <LicencaSheet
        aberto={folha.aberto} licenca={folha.licenca} podeVerCustos={dados?.podeVerCustos ?? false} podeVerFornecedores={dados?.podeVerFornecedores ?? false}
        aoFechar={() => setFolha((f) => ({ ...f, aberto: false }))} aoFecharFoco={devolverFoco} aoGuardar={aoGuardar}
      />
    </section>
  );
}
