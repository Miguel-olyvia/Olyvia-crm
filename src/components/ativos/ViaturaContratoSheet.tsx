/**
 * «Contrato da viatura» (painel lateral), só pelas RPC do desenho: `rpc_viatura_patrimonio_gravar` (`fleet.manage`). O que a Frota não guarda: o código (só se lê: sai do contador da
 * empresa na primeira gravação), o contrato (início, fim, meses, km contratados, manutenção e seguro incluídos), o cartão de combustível (SÓ os 4 últimos dígitos: o número completo nunca
 * se guarda nem sequer se envia), a Via Verde, o GPS (IMEI de 15 dígitos) e o código antigo. O formulário valida como a base (`validarContrato`) e um erro da base fica no campo certo (o
 * ATV82 diz a chave) ou, se não é de um campo, no aviso de baixo. Ao registar segue o que está preenchido; ao editar só segue o que mudou (o que se apaga vai a `null`), e sem nenhuma
 * alteração numa viatura que já tem registo não chama a base. O campo do cartão NÃO corta o que se cola (cortar guardava os 4 primeiros dígitos em vez dos 4 últimos): recusa-o e diz porquê.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Car } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CamposTocadosProvider, CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { useViaturaMutacoes } from "@/hooks/ativos/useViaturaMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoNumero } from "./CampoNumero";
import { argumentosDoContrato, camposDoContrato, CONTRATO_VAZIO, validarContrato, type CampoContrato, type CamposContrato, type ErrosContrato, type ViaturaLista } from "./lib/viaturas";

export interface AvisoContratoGuardado {
  matricula: string;
}

interface Props {
  aberto: boolean;
  /** A viatura a que o contrato pertence; sem ela o painel não abre. */
  viatura: ViaturaLista | null;
  aoFechar: () => void;
  /** Ao fechar o painel, devolve o foco a quem o abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a matrícula (a página diz «guardado»). */
  aoGuardar?: (aviso: AvisoContratoGuardado) => void;
}

const ID = {
  contratoInicio: "via-inicio", contratoFim: "via-fim", contratoMeses: "via-meses", kmContratados: "via-km", manutencaoIncluida: "via-manutencao", seguroIncluido: "via-seguro",
  cartaoUltimos4: "via-cartao", viaVerdeId: "via-via-verde", gpsImei: "via-gps", codigoAntigo: "via-codigo-antigo",
} as const satisfies Record<CampoContrato, string>;

const SECCAO = "space-y-4";
const TITULO = "text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";

interface FormularioProps {
  viatura: ViaturaLista;
  aoFechar: () => void;
  aoGuardar?: Props["aoGuardar"];
  /** Avisa o painel de que há uma gravação a meio (o painel não fecha enquanto durar). */
  aoOcupado: (ocupado: boolean) => void;
}

function Formulario({ viatura, aoFechar, aoGuardar, aoOcupado }: FormularioProps) {
  const { t } = useTranslation();
  const { gravar } = useViaturaMutacoes();
  // Uma viatura sem registo (sem código) escreve-se como um registo novo: o que está preenchido vai todo.
  const inicial = viatura.temRegisto ? camposDoContrato(viatura) : null;
  const [campos, setCampos] = useState<CamposContrato>(() => (inicial ?? CONTRATO_VAZIO));
  const [erros, setErros] = useState<ErrosContrato>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  // Um clique a seguir a outro, antes de a base responder, não envia duas vezes (o estado só muda no render seguinte).
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  const zonaDoAviso = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tentativa > 0) formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tentativa]);
  // O aviso fica no fim do painel: ao aparecer, vem à vista (senão o «Guardar» parecia não fazer nada).
  useEffect(() => {
    if (aviso) zonaDoAviso.current?.scrollIntoView?.({ block: "nearest" });
  }, [aviso]);

  const mudar = (parcial: Partial<CamposContrato>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    // Mexer num campo tira-lhe o erro (os outros ficam até se tentar de novo).
    setErros((e) => {
      const seguinte = { ...e };
      for (const k of Object.keys(parcial) as CampoContrato[]) delete seguinte[k];
      return seguinte;
    });
    setAviso(null);
  };

  // As mensagens que a base deu (já traduzidas) ficam como estão; as chaves das validações do ecrã traduzem-se.
  const traduzirErro = (e: string): string => (e.startsWith("ativos.via.val.") ? t(e) : e);
  const erroDe = (c: CampoContrato): string | null => {
    const e = erros[c];
    return e ? traduzirErro(e) : null;
  };

  const guardar = async () => {
    if (ocupado.current) return;
    const encontrados = validarContrato(campos);
    setAviso(null);
    if (Object.keys(encontrados).length > 0) {
      setErros(encontrados);
      setTentativa((n) => n + 1);
      return;
    }
    setErros({});
    const dados = argumentosDoContrato(campos, inicial, { podeGerir: true });
    // Sem nenhuma alteração numa viatura que já tem registo não há nada a gravar (sem registo, gravar vazio cria o registo e dá o código).
    if (inicial !== null && Object.keys(dados).length === 0) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await gravar(viatura.id, dados);
      if (r.ok) {
        aoGuardar?.({ matricula: viatura.matricula });
        aoFechar();
        return;
      }
      const mensagem = r.mensagem ?? t("ativos.erro.generico");
      if (r.campo) {
        setErros({ [r.campo]: mensagem });
        setTentativa((n) => n + 1);
      } else setAviso(mensagem);
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  return (
    <CamposTocadosProvider onTocar={() => {}} rotuloObrigatorio={t("ativos.campo.obrigatorio")}>
      <form ref={formulario} className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void guardar(); }}>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8 sm:py-6">
          <section aria-labelledby="via-sec-codigo" className={SECCAO}>
            <h3 id="via-sec-codigo" className={TITULO}>{t("ativos.via.sec.codigo")}</h3>
            {viatura.codigo ? <p className="text-base font-semibold tabular-nums">{viatura.codigo}</p> : <p className="text-sm text-muted-foreground">{t("ativos.via.codigo.aoGuardar")}</p>}
            <p className="text-xs text-muted-foreground">{t("ativos.via.codigo.ajuda")}</p>
            <CampoTexto id={ID.codigoAntigo} label={t("ativos.via.campo.codigoAntigo")} valor={campos.codigoAntigo} erro={erroDe("codigoAntigo")} onChange={(v) => mudar({ codigoAntigo: v })} />
          </section>

          <section aria-labelledby="via-sec-contrato" className={SECCAO}>
            <h3 id="via-sec-contrato" className={TITULO}>{t("ativos.via.sec.contrato")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoTexto id={ID.contratoInicio} label={t("ativos.via.campo.inicio")} tipo="date" valor={campos.contratoInicio} erro={erroDe("contratoInicio")} onChange={(v) => mudar({ contratoInicio: v })} />
              <CampoTexto id={ID.contratoFim} label={t("ativos.via.campo.fim")} tipo="date" valor={campos.contratoFim} erro={erroDe("contratoFim")} onChange={(v) => mudar({ contratoFim: v })} />
              <CampoNumero id={ID.contratoMeses} label={t("ativos.via.campo.meses")} modo="numeric" valor={campos.contratoMeses} erro={erroDe("contratoMeses")} onChange={(v) => mudar({ contratoMeses: v })} />
              <CampoNumero id={ID.kmContratados} label={t("ativos.via.campo.km")} modo="numeric" valor={campos.kmContratados} erro={erroDe("kmContratados")} onChange={(v) => mudar({ kmContratados: v })} />
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              <label htmlFor={ID.manutencaoIncluida} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                <input
                  id={ID.manutencaoIncluida} type="checkbox" checked={campos.manutencaoIncluida} className={cn("h-5 w-5 shrink-0", FOCO)}
                  onChange={(e) => mudar({ manutencaoIncluida: e.target.checked })}
                />
                {t("ativos.via.campo.manutencao")}
              </label>
              <label htmlFor={ID.seguroIncluido} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                <input
                  id={ID.seguroIncluido} type="checkbox" checked={campos.seguroIncluido} className={cn("h-5 w-5 shrink-0", FOCO)}
                  onChange={(e) => mudar({ seguroIncluido: e.target.checked })}
                />
                {t("ativos.via.campo.seguro")}
              </label>
            </div>
          </section>

          <section aria-labelledby="via-sec-equipamentos" className={SECCAO}>
            <h3 id="via-sec-equipamentos" className={TITULO}>{t("ativos.via.sec.equipamentos")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoNumero
                id={ID.cartaoUltimos4} label={t("ativos.via.campo.cartao")} modo="numeric" valor={campos.cartaoUltimos4} ajuda={t("ativos.via.campo.cartaoAjuda")}
                erro={erroDe("cartaoUltimos4")} onChange={(v) => mudar({ cartaoUltimos4: v })}
              />
              <CampoTexto id={ID.viaVerdeId} label={t("ativos.via.campo.viaVerde")} valor={campos.viaVerdeId} erro={erroDe("viaVerdeId")} onChange={(v) => mudar({ viaVerdeId: v })} />
              <CampoNumero id={ID.gpsImei} label={t("ativos.via.campo.gps")} modo="numeric" valor={campos.gpsImei} erro={erroDe("gpsImei")} onChange={(v) => mudar({ gpsImei: v })} />
            </div>
          </section>

          <div ref={zonaDoAviso}>{aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}</div>
        </div>

        <SheetFooter className="gap-2 border-t bg-background px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:gap-3 sm:space-x-0 sm:px-8">
          <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11 rounded-xl px-5", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
          <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl px-6 font-semibold", FOCO)}>{t("ativos.via.sheet.guardar")}</Button>
        </SheetFooter>
      </form>
    </CamposTocadosProvider>
  );
}

export function ViaturaContratoSheet({ aberto, viatura, aoFechar, aoFecharFoco, aoGuardar }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o painel não fecha (nem por Escape, nem fora, nem no X): a resposta, o erro no campo e o aviso de «guardado» perdiam-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Sheet open={aberto && viatura !== null} onOpenChange={(v) => !v && !aGravar && aoFechar()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[720px]" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <SheetHeader className="space-y-0 border-b px-4 py-5 pr-12 text-left sm:px-8">
          <div className="flex items-start gap-4">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/20 dark:text-violet-300">
              <Car className="h-6 w-6" />
            </span>
            <div className="min-w-0 space-y-1">
              <SheetTitle className="text-2xl font-bold tracking-tight">{t("ativos.via.sheet.titulo", { matricula: viatura?.matricula ?? "" })}</SheetTitle>
              <SheetDescription>{t("ativos.via.sheet.ajuda")}</SheetDescription>
            </div>
          </div>
        </SheetHeader>
        {/* Um formulário por viatura: os campos recomeçam sempre limpos. */}
        {viatura && <Formulario key={viatura.id} viatura={viatura} aoFechar={aoFechar} aoGuardar={aoGuardar} aoOcupado={setAGravar} />}
      </SheetContent>
    </Sheet>
  );
}
