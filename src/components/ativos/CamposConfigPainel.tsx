/**
 * O ecrã de configuração dos campos por tipo (P3b), só para quem tem `ativos.campos.config`. À esquerda os tipos por grupo (pessoa, estrutura e serviço; a viatura e o fardamento
 * aparecem desligados, com o porquê). À direita, para o tipo escolhido: os subtipos, os campos FIXOS (as colunas da ficha, só de leitura, com a etiqueta «fixo») e os campos
 * configuráveis, com tipo de dado, obrigatório, âmbito e quantos ativos têm valor, e as ações Editar, Subir e Descer (botões, não só arrastar), Desativar ou Reativar e Apagar
 * (desligado, com o motivo, quando há valores). «Aplicar os campos sugeridos» aparece quando a organização ainda não tem nada. Cliente tolerante: a RPC por aplicar diz-o.
 */
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { useCamposTipo } from "@/hooks/ativos/useCamposTipo";
import { useCamposTipoMutacoes } from "@/hooks/ativos/useCamposTipoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoDefDialogo, type AlvoDaDefinicao } from "./CampoDefDialogo";
import { SubtiposEditor } from "./SubtiposEditor";
import { rotuloDoCampo, type DefCampo, type Lingua } from "./lib/camposTipo";
import { chaveDoTipo } from "./lib/camposTipoLeitura";
import type { GrupoAtivo } from "./lib/tipos";

interface Escopo {
  grupo: GrupoAtivo;
  tipo: string | null;
}

/** Os tipos que levam campos, por grupo (a viatura e o fardamento ficam de fora: ver `DESLIGADOS`). */
const TIPOS_CONFIG: readonly { grupo: GrupoAtivo; tipos: readonly (string | null)[] }[] = [
  { grupo: "pessoa", tipos: ["telemovel", "portatil", "ferramentas", "outro"] },
  { grupo: "estrutura", tipos: ["instalacoes", "mobiliario", "eletronica", "outro"] },
  { grupo: "servico", tipos: [null] },
];
const DESLIGADOS: readonly { tipo: string; motivo: string }[] = [
  { tipo: "viatura", motivo: "ativos.campos.cfg.viatura" },
  { tipo: "fardamento", motivo: "ativos.campos.cfg.fardamento" },
];

const mesmoEscopo = (a: Escopo, b: Escopo): boolean => a.grupo === b.grupo && a.tipo === b.tipo;

export function CamposConfigPainel() {
  const { t, language } = useTranslation();
  const lingua: Lingua = language === "en" ? "en" : "pt";
  const leitura = useCamposTipo(true);
  const { ordenar, gravarDefinicao, apagarDefinicao, aplicarSugeridos } = useCamposTipoMutacoes();
  const [escopo, setEscopo] = useState<Escopo>({ grupo: "pessoa", tipo: "telemovel" });
  const [alvo, setAlvo] = useState<AlvoDaDefinicao | null>(null);
  const [aApagar, setAApagar] = useState<DefCampo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const dados = leitura.dados;

  const defsDoEscopo = useMemo(
    () => (dados?.defs ?? []).filter((d) => d.grupo === escopo.grupo && d.tipo === escopo.tipo).sort((a, b) => a.ordem - b.ordem || a.chave.localeCompare(b.chave)),
    [dados, escopo],
  );

  const nomeDoTipo = (e: Escopo): string => (e.grupo === "servico" ? t("ativos.campos.cfg.tipoServico") : t(`ativos.tipo.${e.grupo}.${e.tipo}`));

  const correr = async (fn: () => Promise<{ ok: boolean; mensagem?: string; inseridos?: { subtipos: number; campos: number } }>, sucesso?: (r: { inseridos?: { subtipos: number; campos: number } }) => string) => {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fn();
      if (r.ok) {
        if (sucesso) setAviso(sucesso(r));
      } else setErro(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      setOcupado(false);
    }
  };

  const mover = (i: number, para: number) => {
    if (para < 0 || para >= defsDoEscopo.length) return;
    const ids = defsDoEscopo.map((d) => d.id);
    [ids[i], ids[para]] = [ids[para], ids[i]];
    void correr(() => ordenar(escopo.grupo, escopo.tipo, ids));
  };

  if (leitura.estado === "a_carregar") return <OlyviaLoader size={16} text={t("ativos.campos.cfg.aCarregar")} className="flex-row justify-start" />;
  if (leitura.estado === "indisponivel") {
    return (
      <div role="status" className="space-y-1 rounded-2xl border border-dashed p-6">
        <p className="font-semibold">{t("ativos.campos.cfg.indisponivel")}</p>
        <p className="text-sm text-muted-foreground">{t("ativos.campos.cfg.indisponivelAjuda")}</p>
      </div>
    );
  }
  if (leitura.estado === "recusado" || (dados && !dados.podeConfigurar)) {
    return (
      <div role="status" className="space-y-1 rounded-2xl border border-dashed p-6">
        <p className="font-semibold">{t("ativos.campos.cfg.semAcesso")}</p>
        <p className="text-sm text-muted-foreground">{t("ativos.campos.cfg.semAcessoAjuda")}</p>
      </div>
    );
  }
  if (!dados) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm font-medium text-red-700 dark:text-red-400">
        <span className="min-w-0 flex-1">{leitura.mensagem ?? t("ativos.campos.cfg.erroLer")}</span>
        <Button type="button" variant="outline" onClick={leitura.refazer} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.tentarDeNovo")}</Button>
      </div>
    );
  }

  const fixos = dados.fixos[chaveDoTipo(escopo.grupo, escopo.tipo)] ?? [];
  const subtiposDoEscopo = dados.subtipos.filter((s) => s.grupo === escopo.grupo && s.tipo === escopo.tipo);
  const organizacaoVazia = dados.defs.length === 0 && dados.subtipos.length === 0;
  const subtipoNome = (id: string | null): string => {
    const s = id ? dados.subtipos.find((x) => x.id === id) : null;
    return s ? (lingua === "en" && s.rotuloEn ? s.rotuloEn : s.rotuloPt) : t("ativos.campos.cfg.todosSubtipos");
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t("ativos.campos.cfg.titulo")}</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("ativos.campos.cfg.sub")}</p>
      </div>
      {aviso && <p role="status" className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-medium", toneBadge.ok)}>{aviso}</p>}
      {erro && <AvisoAtivo tom="erro" role="alert">{erro}</AvisoAtivo>}
      {organizacaoVazia && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed p-4">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t("ativos.campos.cfg.sugeridosAjuda")}</p>
          <Button
            type="button" disabled={ocupado} className={cn("min-h-11 rounded-xl", FOCO)}
            onClick={() => void correr(aplicarSugeridos, (r) => t("ativos.campos.cfg.sugeridosFeito", { subtipos: r.inseridos?.subtipos ?? 0, campos: r.inseridos?.campos ?? 0 }))}
          >
            {t("ativos.campos.cfg.sugeridos")}
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label={t("ativos.campos.cfg.tipos")} className="space-y-4">
          {TIPOS_CONFIG.map(({ grupo, tipos }) => (
            <div key={grupo} className="space-y-1">
              <p className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t(`ativos.grupo.${grupo}`)}</p>
              <ul className="space-y-1">
                {tipos.map((tipo) => {
                  const e: Escopo = { grupo, tipo };
                  const atual = mesmoEscopo(e, escopo);
                  return (
                    <li key={`${grupo}-${tipo}`}>
                      <button
                        type="button" aria-current={atual ? "true" : undefined} onClick={() => { setEscopo(e); setAviso(null); setErro(null); }}
                        className={cn("flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm hover:bg-muted", atual && "bg-primary/10 font-semibold text-primary", FOCO)}
                      >
                        {nomeDoTipo(e)}
                      </button>
                    </li>
                  );
                })}
                {grupo === "pessoa" && DESLIGADOS.map((d) => (
                  <li key={d.tipo}>
                    <button type="button" disabled aria-describedby={`desligado-${d.tipo}`} className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm opacity-60">
                      {t(`ativos.tipo.pessoa.${d.tipo}`)}
                    </button>
                    <p id={`desligado-${d.tipo}`} className="px-3 pb-1 text-xs text-muted-foreground">{t(d.motivo)}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
          <h3 className="text-base font-semibold">{nomeDoTipo(escopo)}</h3>
          {/* A chave pelo tipo: o formulário (novo ou em edição) começado num tipo não sobrevive à mudança de tipo (senão gravava no tipo errado). */}
          <SubtiposEditor key={chaveDoTipo(escopo.grupo, escopo.tipo)} grupo={escopo.grupo} tipo={escopo.tipo} subtipos={dados.subtipos} aoGuardar={setAviso} />

          <section aria-labelledby="campos-fixos" className="space-y-2 rounded-2xl border bg-card p-4">
            <h4 id="campos-fixos" className="text-sm font-semibold">{t("ativos.campos.cfg.fixos")}</h4>
            <ul className="flex flex-wrap gap-2" data-testid="campos-fixos">
              {fixos.map((k) => (
                <li key={k} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                  {t(`ativos.campos.fixo.${k}`)}
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{t("ativos.campos.cfg.fixo")}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="campos-config" className="space-y-3 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 id="campos-config" className="text-sm font-semibold">{t("ativos.campos.cfg.configuraveis")}</h4>
              <Button type="button" className={cn("min-h-11 rounded-xl", FOCO)} onClick={() => setAlvo({ grupo: escopo.grupo, tipo: escopo.tipo, def: null })}>
                <Plus aria-hidden="true" className="mr-2 h-4 w-4" />{t("ativos.campos.cfg.novo")}
              </Button>
            </div>
            {defsDoEscopo.length === 0 && <p className="text-sm text-muted-foreground">{t("ativos.campos.cfg.vazio")}</p>}
            <ul className="divide-y">
              {defsDoEscopo.map((d, i) => {
                const rotulo = rotuloDoCampo(d, lingua);
                const emUso = d.nAtivos ?? 0;
                return (
                  <li key={d.id} data-testid={`def-${d.chave}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className={cn("font-medium", !d.ativo && "text-muted-foreground line-through")}>
                        {rotulo}{!d.ativo && <span className="ml-2 text-xs font-normal no-underline">({t("ativos.campos.cfg.desativado")})</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t(`ativos.campos.tipoDado.${d.tipoDado}`)} · {t("ativos.campos.cfg.col.obrigatorio")}: {t(d.obrigatorio ? "ativos.campos.cfg.sim" : "ativos.campos.cfg.nao")} · {subtipoNome(d.subtipoId)} · {t("ativos.campos.cfg.col.uso")}: {d.nAtivos ?? "—"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} onClick={() => setAlvo({ grupo: d.grupo, tipo: d.tipo, def: d })} aria-label={`${t("ativos.campos.cfg.editar")} ${rotulo}`}>
                        <Pencil aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} disabled={ocupado || i === 0} onClick={() => mover(i, i - 1)} aria-label={`${t("ativos.campos.cfg.subir")} ${rotulo}`}>
                        <ArrowUp aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} disabled={ocupado || i === defsDoEscopo.length - 1} onClick={() => mover(i, i + 1)} aria-label={`${t("ativos.campos.cfg.descer")} ${rotulo}`}>
                        <ArrowDown aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="outline" className={cn("min-h-11", FOCO)} disabled={ocupado} onClick={() => void correr(() => gravarDefinicao(d.id, { ativo: !d.ativo }))}>
                        {t(d.ativo ? "ativos.campos.cfg.desativar" : "ativos.campos.cfg.reativar")}<span className="sr-only"> {rotulo}</span>
                      </Button>
                      <Button
                        type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} disabled={ocupado || emUso > 0} onClick={() => setAApagar(d)}
                        aria-label={`${t("ativos.campos.cfg.apagar")} ${rotulo}`} aria-describedby={emUso > 0 ? `apagar-motivo-${d.chave}` : undefined}
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </Button>
                    </div>
                    {emUso > 0 && <p id={`apagar-motivo-${d.chave}`} className="w-full text-xs text-muted-foreground">{t("ativos.campos.cfg.apagarMotivo", { n: emUso })}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>

      <CampoDefDialogo
        alvo={alvo} subtipos={subtiposDoEscopo} aoFechar={() => setAlvo(null)}
        aoGuardar={({ incompletos }) => setAviso(incompletos > 0 ? `${t("ativos.campos.cfg.guardado")} ${t("ativos.campos.cfg.incompletos", { n: incompletos })}` : t("ativos.campos.cfg.guardado"))}
      />
      <AlertDialog open={aApagar !== null} onOpenChange={(aberto) => !aberto && setAApagar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("ativos.campos.cfg.apagar")}</AlertDialogTitle>
            <AlertDialogDescription>{aApagar ? rotuloDoCampo(aApagar, lingua) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("ativos.campos.def.cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const d = aApagar; setAApagar(null); if (d) void correr(() => apagarDefinicao(d.id), () => t("ativos.campos.cfg.apagado")); }}>{t("ativos.campos.cfg.apagar")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
