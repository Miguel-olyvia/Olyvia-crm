/**
 * Os prazos de um ativo no detalhe (P3): revisões, inspeções, seguros e calibrações. Mostra o último de cada tipo com o seu estado (vencido, a vencer
 * em 30 dias, em dia) e o histórico, e a quem edita deixa registar mais um. Um histórico em que só se acrescenta: nada se edita nem se apaga. A data
 * do próximo prazo diz-se logo que há periodicidade (a base faz a mesma conta). O horímetro só se pede nas máquinas de serviço.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useAtivoDetalhesMutacoes } from "@/hooks/ativos/useAtivoDetalhesMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoNumero } from "./CampoNumero";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { numeroDoCampo } from "./lib/numeroCampo";
import { PRAZO_VAZIO, TIPOS_PRAZO, argumentosDoPrazo, estadoDoPrazo, proximoCalculado, validarPrazo, type CamposPrazo, type ErrosPrazo } from "./lib/prazos";
import type { Ativo, PrazoDoAtivo, TipoPrazo } from "./lib/tipos";

interface Props {
  /** O ativo, com os prazos lidos por `rpc_ativo_ler`. */
  ativo: Ativo;
  podeEditar: boolean;
  /** Hoje (AAAA-MM-DD): o dia de referência do «vencido» e do «a vencer». */
  hoje: string;
  /** Os fornecedores que se podem escolher (os da organização). */
  fornecedores: readonly { id: string; nome: string }[];
  /** Depois de gravar. */
  aoGuardar?: () => void;
}

const TOM_ESTADO: Record<string, string> = {
  vencido: "bg-destructive/10 text-destructive",
  a_vencer: "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  em_dia: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  sem_data: "bg-muted text-muted-foreground",
};

/** O último prazo de cada tipo: o que a base devolve, ou o primeiro do histórico (já por ordem, do mais recente). */
function ultimoDoTipo(ativo: Ativo, tipo: TipoPrazo): PrazoDoAtivo | null {
  return ativo.ultimosPrazos?.[tipo] ?? (ativo.prazos ?? []).find((p) => p.tipo === tipo) ?? null;
}

function DatasDoPrazo({ p }: { p: PrazoDoAtivo }) {
  const { t } = useTranslation();
  return (
    <>
      {p.feitoEm && <span>{t("ativos.prazos.feitoEm", { data: dataPt(p.feitoEm) })}</span>}
      {p.proximoEm && <span>{t("ativos.prazos.proximo", { data: dataPt(p.proximoEm) })}</span>}
    </>
  );
}

const ID_REGISTAR = "prazo-registar";

function FormularioPrazo({
  ativo, hoje, fornecedores, aoFechar, aoGuardar,
}: { ativo: Ativo; hoje: string; fornecedores: readonly { id: string; nome: string }[]; aoFechar: (guardou: boolean) => void; aoGuardar?: () => void }) {
  const { t } = useTranslation();
  const { registarPrazo } = useAtivoDetalhesMutacoes();
  const [campos, setCampos] = useState<CamposPrazo>({ ...PRAZO_VAZIO });
  const [erros, setErros] = useState<ErrosPrazo>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  // Ao abrir, o foco vai ao primeiro campo.
  useEffect(() => { document.getElementById("prazo-tipo")?.focus(); }, []);
  const mudar = (parcial: Partial<CamposPrazo>) => setCampos((c) => ({ ...c, ...parcial }));
  const erro = (campo: keyof CamposPrazo): string | null => (erros[campo] ? t(erros[campo] as string) : null);
  const servico = ativo.grupo === "servico";
  const meses = numeroDoCampo(campos.periodicidade);
  const calculado = campos.proximoEm.trim() === "" && meses !== null && Number.isInteger(meses) ? proximoCalculado(campos.feitoEm.trim(), meses) : null;

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (ocupado.current) return;
    setAviso(null);
    const invalidos = validarPrazo(campos, ativo.grupo, hoje);
    setErros(invalidos);
    if (Object.keys(invalidos).length > 0) {
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    try {
      const resultado = await registarPrazo(ativo.id, argumentosDoPrazo(campos));
      if (resultado.ok) {
        aoFechar(true);
        aoGuardar?.();
      } else {
        setAviso(resultado.mensagem ?? t("ativos.erro.generico"));
      }
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  const erroTipo = erro("tipo");
  return (
    <form ref={formulario} noValidate onSubmit={(e) => void guardar(e)} className="mt-3 space-y-4">
      <Envolvente id="prazo-tipo" label={t("ativos.prazos.campoTipo")} erro={erroTipo}>
        <NativeSelect
          id="prazo-tipo" value={campos.tipo} placeholder={t("ativos.prazos.campoTipoEscolher")} onValueChange={(v) => mudar({ tipo: v as TipoPrazo })}
          options={TIPOS_PRAZO.map((x) => ({ value: x, label: t(`ativos.prazo.${x}`) }))} aria-invalid={erroTipo ? true : undefined}
          aria-describedby={descricaoDoCampo("prazo-tipo", { erro: erroTipo })} className={cn("min-h-11", erroTipo && "border-destructive", FOCO)}
        />
      </Envolvente>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoTexto id="prazo-feito" label={t("ativos.prazos.campoFeito")} tipo="date" valor={campos.feitoEm} max={hoje} onChange={(v) => mudar({ feitoEm: v })} erro={erro("feitoEm")} />
        <CampoTexto id="prazo-proximo" label={t("ativos.prazos.campoProximo")} tipo="date" valor={campos.proximoEm} onChange={(v) => mudar({ proximoEm: v })} erro={erro("proximoEm")} />
        <CampoNumero
          id="prazo-periodicidade" label={t("ativos.prazos.campoPeriodicidade")} modo="numeric" valor={campos.periodicidade}
          onChange={(v) => mudar({ periodicidade: v })} ajuda={t("ativos.prazos.ajudaPeriodicidade")} erro={erro("periodicidade")}
        />
        {servico && <CampoNumero id="prazo-horimetro" label={t("ativos.prazos.campoHorimetro")} valor={campos.horimetro} onChange={(v) => mudar({ horimetro: v })} erro={erro("horimetro")} />}
      </div>
      {calculado && <p data-testid="prazo-proximo-calculado" className="text-sm text-muted-foreground">{t("ativos.prazos.proximoCalculado", { data: dataPt(calculado) })}</p>}
      <Envolvente id="prazo-fornecedor" label={t("ativos.prazos.campoFornecedor")}>
        <NativeSelect
          id="prazo-fornecedor" value={campos.fornecedorId} onValueChange={(v) => mudar({ fornecedorId: v })} className={cn("min-h-11", FOCO)}
          options={[{ value: "", label: t("ativos.ficha.fornecedorNenhum") }, ...fornecedores.map((f) => ({ value: f.id, label: f.nome }))]}
        />
      </Envolvente>
      <CampoTexto id="prazo-nota" label={t("ativos.prazos.campoNota")} valor={campos.nota} onChange={(v) => mudar({ nota: v })} erro={erro("nota")} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        <Button type="button" variant="outline" onClick={() => aoFechar(false)} disabled={aGuardar} className={cn("min-h-11 rounded-xl px-5", FOCO)}>{t("ativos.prazos.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl px-6 font-semibold", FOCO)}>{t("ativos.prazos.guardar")}</Button>
      </div>
    </form>
  );
}

export function PrazosSecao({ ativo, podeEditar, hoje, fornecedores, aoGuardar }: Props) {
  const { t } = useTranslation();
  const [aberto, setAberto] = useState(false);
  // Ao fechar o formulário o foco volta ao botão que o abriu; depois de gravar, anuncia-se (região de estado sempre presente).
  const [foco, setFoco] = useState<{ id: string } | null>(null);
  const [confirmacao, setConfirmacao] = useState<string | null>(null);
  useEffect(() => {
    if (foco) document.getElementById(foco.id)?.focus();
  }, [foco]);
  const fechar = (guardou: boolean) => {
    setAberto(false);
    setConfirmacao(guardou ? t("ativos.prazos.registado") : null);
    setFoco({ id: ID_REGISTAR });
  };
  const prazos = ativo.prazos ?? [];
  const ultimos = TIPOS_PRAZO.flatMap((tipo) => {
    const p = ultimoDoTipo(ativo, tipo);
    return p ? [p] : [];
  });
  return (
    <section aria-labelledby="ativo-prazos-titulo" className="rounded-2xl border bg-card p-4 sm:p-5" data-testid="detalhe-prazos">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ativo-prazos-titulo" className={TITULO_SECCAO}>{t("ativos.prazos.titulo")}</h3>
        {podeEditar && !aberto && (
          <Button id={ID_REGISTAR} type="button" variant="outline" size="sm" onClick={() => { setConfirmacao(null); setAberto(true); }} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.prazos.registar")}</Button>
        )}
      </div>
      <p role="status" data-testid="prazos-confirmacao" className={cn(confirmacao && "mt-2 text-sm font-medium text-emerald-700 dark:text-emerald-300")}>{confirmacao}</p>
      {aberto && <FormularioPrazo ativo={ativo} hoje={hoje} fornecedores={fornecedores} aoFechar={fechar} aoGuardar={aoGuardar} />}
      {prazos.length === 0 && ultimos.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t("ativos.prazos.vazio")}</p>
      ) : (
        <>
          <ul className="mt-2 divide-y">
            {ultimos.map((p) => {
              const estado = estadoDoPrazo(p.proximoEm, hoje);
              return (
                <li key={p.tipo} data-testid={`prazo-ultimo-${p.tipo}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                  <span className="font-medium">{t(`ativos.prazo.${p.tipo}`)}</span>
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-muted-foreground">
                    <DatasDoPrazo p={p} />
                    <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", TOM_ESTADO[estado])}>{t(`ativos.prazo.estado.${estado}`)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {prazos.length > 0 && (
            <div className="mt-4">
              <h4 className={TITULO_SECCAO}>{t("ativos.prazos.historico")}</h4>
              <ul className="mt-1 divide-y">
                {prazos.map((p) => (
                  <li key={p.id} className="space-y-0.5 py-2 text-sm">
                    <p className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-medium">{t(`ativos.prazo.${p.tipo}`)}</span>
                      <span className="flex flex-wrap gap-x-3 text-muted-foreground"><DatasDoPrazo p={p} /></span>
                    </p>
                    {p.nota && <p className="break-words text-muted-foreground">{p.nota}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
