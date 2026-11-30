/**
 * «Registar licença» e «Editar licença» (painel lateral), só pelas RPC do desenho: `rpc_licenca_gravar`. O formulário valida como a base (`validarLicenca`) e um
 * erro da base fica no campo certo (ATV67 diz a chave) ou, se não é de um campo, no aviso de baixo. Ao registar segue o que está preenchido; ao editar só segue o que
 * mudou (o que se apaga vai a `null`), e sem nenhuma alteração não chama a base. O campo «Onde está guardada a credencial» guarda só a REFERÊNCIA ao cofre, nunca a
 * palavra-passe nem a chave de produto (o aviso diz-o e a chave recusa-se no próprio campo e na base). O custo e a moeda só aparecem a quem tem
 * `ativos.custos.view`, e o fornecedor e o revendedor só a quem os pode escolher (`suppliers.view` ou `ativos.edit`): a base também o exige.
 * Com lugares em uso o modelo não se muda (a base recusa-o): o campo fica à vista mas desligado, com a razão.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CamposTocadosProvider, CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLicencaMutacoes } from "@/hooks/ativos/useLicencaMutacoes";
import { useLicencasOpcoes } from "@/hooks/ativos/useLicencas";
import { usePatrimonioOpcoes } from "@/hooks/ativos/usePatrimonioOpcoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoNumero } from "./CampoNumero";
import { SeletorFornecedor, type EstadoFornecedores } from "./SeletorFornecedor";
import {
  argumentosDaLicenca, camposDaLicenca, camposEscondidosDaLicenca, LICENCA_VAZIA, MEIOS_PAGAMENTO, MODELOS_LICENCA, MOEDAS_LICENCA, PERIODICIDADES_LICENCA, temLugares, validarLicenca,
  type CampoLicenca, type CamposLicenca, type ErrosLicenca, type LicencaLida, type OpcoesLicencas,
} from "./lib/licencas";
import type { OpcoesPatrimonio } from "./lib/tipos";

export interface AvisoLicencaGuardada {
  produto: string;
  edicao: boolean;
}

interface Props {
  aberto: boolean;
  /** A licença a editar (a lida por inteiro, com a referência ao cofre); `null` = registar. */
  licenca: LicencaLida | null;
  /** A base só manda o custo a quem o pode ver; sem isto o campo nem aparece. */
  podeVerCustos: boolean;
  /** Sem `suppliers.view` nem `ativos.edit` não há fornecedor nem revendedor. */
  podeVerFornecedores: boolean;
  aoFechar: () => void;
  /** Ao fechar o painel, devolve o foco a quem o abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: o produto e se foi uma edição (a página diz «registada» ou «atualizada»). */
  aoGuardar?: (aviso: AvisoLicencaGuardada) => void;
}

const ID = {
  produto: "lic-produto", fabricante: "lic-fabricante", modelo: "lic-modelo", lugares: "lic-lugares", custoUnitario: "lic-custo", moeda: "lic-moeda",
  periodicidade: "lic-periodicidade", proximaRenovacao: "lic-renovacao", renovacaoAutomatica: "lic-automatica", meioPagamento: "lic-meio",
  responsavelUserId: "lic-responsavel", fornecedorId: "lic-fornecedor", revendedorId: "lic-revendedor", cofreReferencia: "lic-cofre", notas: "lic-notas",
} as const satisfies Record<CampoLicenca, string>;

const SECCAO = "space-y-4";
const TITULO = "text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";

interface CampoListaProps {
  campo: CampoLicenca;
  rotulo: string;
  valor: string;
  opcoes: readonly { value: string; label: string }[];
  /** O texto da opção vazia; sem ele o campo só aceita uma das opções. */
  vazio?: string;
  obrigatorio?: boolean;
  desligado?: boolean;
  /** A lista ainda está a chegar. */
  aCarregar?: boolean;
  erro?: string | null;
  ajuda?: string;
  aoMudar: (v: string) => void;
}

/** Uma lista nativa com a etiqueta, o erro e a ajuda ligados (funciona bem no telemóvel). */
function CampoLista({ campo, rotulo, valor, opcoes, vazio, obrigatorio, desligado, aCarregar, erro, ajuda, aoMudar }: CampoListaProps) {
  const id = ID[campo];
  return (
    <Envolvente id={id} label={rotulo} erro={erro} ajuda={ajuda} obrigatorio={obrigatorio}>
      <NativeSelect
        id={id} value={valor} disabled={desligado} required={obrigatorio} aria-required={obrigatorio || undefined} aria-invalid={erro ? true : undefined}
        aria-busy={aCarregar ? true : undefined}
        aria-describedby={descricaoDoCampo(id, { ajuda, erro })} className={cn("min-h-11", erro && "border-destructive", FOCO)} onValueChange={aoMudar}
        options={[...(vazio !== undefined ? [{ value: "", label: vazio }] : []), ...opcoes]}
      />
    </Envolvente>
  );
}

interface FormularioProps {
  licenca: LicencaLida | null;
  podeVerCustos: boolean;
  podeVerFornecedores: boolean;
  opcoesPatrimonio: OpcoesPatrimonio | null;
  estadoFornecedores: EstadoFornecedores;
  opcoesLicencas: OpcoesLicencas | null;
  /** Os responsáveis ainda estão a chegar, ou a leitura terminou sem lista. */
  responsaveisACarregar: boolean;
  responsaveisFalharam: boolean;
  aoFechar: () => void;
  aoGuardar?: Props["aoGuardar"];
}

function Formulario({
  licenca, podeVerCustos, podeVerFornecedores, opcoesPatrimonio, estadoFornecedores, opcoesLicencas, responsaveisACarregar, responsaveisFalharam, aoFechar, aoGuardar,
}: FormularioProps) {
  const { t } = useTranslation();
  const { gravar } = useLicencaMutacoes();
  const edicao = licenca !== null;
  const inicial = licenca ? camposDaLicenca(licenca) : null;
  const [campos, setCampos] = useState<CamposLicenca>(() => inicial ?? LICENCA_VAZIA);
  const [erros, setErros] = useState<ErrosLicenca>({});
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

  const mudar = (parcial: Partial<CamposLicenca>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    // Mexer num campo tira-lhe o erro (os outros ficam até se tentar de novo).
    setErros((e) => {
      const seguinte = { ...e };
      for (const k of Object.keys(parcial) as CampoLicenca[]) delete seguinte[k];
      return seguinte;
    });
    setAviso(null);
  };

  const modelo = campos.modelo;
  const comLugares = modelo !== "" && temLugares(modelo);
  const porUso = campos.periodicidade === "por_uso";
  const lugaresEmUso = licenca?.emUso ?? 0;
  // Com lugares em uso o modelo não se muda (a base recusa-o com ATV67).
  const modeloBloqueado = edicao && lugaresEmUso > 0;
  const chaveCusto = modelo === "" ? "ativos.lic.campo.custo" : comLugares ? "ativos.lic.campo.custoLugar" : "ativos.lic.campo.custoTotal";

  // As mensagens que a base deu (já traduzidas) ficam como estão; as chaves das validações do ecrã traduzem-se.
  const traduzirErro = (e: string): string => (e.startsWith("ativos.lic.val.") ? t(e) : e);
  const escondidos = camposEscondidosDaLicenca(campos, { podeVerCustos, podeVerFornecedores });

  const guardar = async () => {
    if (ocupado.current) return;
    const encontrados = validarLicenca(campos);
    setAviso(null);
    if (Object.keys(encontrados).length > 0) {
      setErros(encontrados);
      // Um erro num campo que não se vê não tem onde aparecer: vai para o aviso geral.
      const dosEscondidos = escondidos.flatMap((c) => (encontrados[c] ? [traduzirErro(encontrados[c])] : []));
      if (dosEscondidos.length > 0) setAviso(dosEscondidos.join(" "));
      setTentativa((n) => n + 1);
      return;
    }
    setErros({});
    const dados = argumentosDaLicenca(campos, inicial, { podeVerCustos, podeVerFornecedores });
    // Sem nenhuma alteração não há nada a gravar.
    if (edicao && Object.keys(dados).length === 0) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    try {
      const r = await gravar(licenca?.id ?? null, dados);
      if (r.ok) {
        aoGuardar?.({ produto: campos.produto.trim(), edicao });
        aoFechar();
        return;
      }
      const mensagem = r.mensagem ?? t("ativos.erro.generico");
      if (r.campo && !escondidos.includes(r.campo)) {
        setErros({ [r.campo]: mensagem });
        setTentativa((n) => n + 1);
      } else setAviso(mensagem);
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  const erroDe = (c: CampoLicenca): string | null => {
    const e = erros[c];
    return e ? traduzirErro(e) : null;
  };
  const responsaveis = (opcoesLicencas?.responsaveis ?? []).map((r) => ({ value: r.id, label: r.nome }));
  // Se o responsável atual saiu da lista (já não é membro), mantém-se à vista para a ligação não se perder ao gravar.
  if (licenca?.responsavelUserId && !responsaveis.some((r) => r.value === licenca.responsavelUserId)) {
    responsaveis.push({ value: licenca.responsavelUserId, label: licenca.responsavelNome ?? licenca.responsavelUserId });
  }

  return (
    <CamposTocadosProvider onTocar={() => {}} rotuloObrigatorio={t("ativos.campo.obrigatorio")}>
      <form ref={formulario} className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void guardar(); }}>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8 sm:py-6">
          <section aria-labelledby="lic-sec-produto" className={SECCAO}>
            <h3 id="lic-sec-produto" className={TITULO}>{t("ativos.lic.sec.produto")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoTexto id={ID.produto} label={t("ativos.lic.campo.produto")} valor={campos.produto} obrigatorio erro={erroDe("produto")} onChange={(v) => mudar({ produto: v })} />
              <CampoTexto id={ID.fabricante} label={t("ativos.lic.campo.fabricante")} valor={campos.fabricante} erro={erroDe("fabricante")} onChange={(v) => mudar({ fabricante: v })} />
              <CampoLista
                campo="modelo" rotulo={t("ativos.lic.campo.modelo")} valor={campos.modelo} obrigatorio desligado={modeloBloqueado} erro={erroDe("modelo")}
                ajuda={modeloBloqueado ? t("ativos.lic.campo.modeloBloqueado") : undefined} vazio={t("ativos.lic.escolher")}
                opcoes={MODELOS_LICENCA.map((m) => ({ value: m, label: t(`ativos.lic.modelo.${m}`) }))}
                // Os modelos sem lugares escondem o campo: o que lá estava escrito sai com ele (senão ficava um erro num campo que não se vê).
                aoMudar={(v) => mudar({ modelo: v as CamposLicenca["modelo"], ...(v !== "" && !temLugares(v as CamposLicenca["modelo"]) ? { lugares: "" } : {}) })}
              />
              {comLugares && (
                <CampoNumero
                  id={ID.lugares} label={t("ativos.lic.campo.lugares")} valor={campos.lugares} modo="numeric" obrigatorio erro={erroDe("lugares")}
                  ajuda={lugaresEmUso > 0 ? t("ativos.lic.campo.lugaresEmUso", { n: lugaresEmUso }) : undefined} onChange={(v) => mudar({ lugares: v })}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="lic-sec-pagamento" className={SECCAO}>
            <h3 id="lic-sec-pagamento" className={TITULO}>{t("ativos.lic.sec.pagamento")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoLista
                campo="periodicidade" rotulo={t("ativos.lic.campo.periodicidade")} valor={campos.periodicidade} obrigatorio erro={erroDe("periodicidade")} vazio={t("ativos.lic.escolher")}
                opcoes={PERIODICIDADES_LICENCA.map((p) => ({ value: p, label: t(`ativos.lic.periodicidade.${p}`) }))}
                aoMudar={(v) => mudar({ periodicidade: v as CamposLicenca["periodicidade"], ...(v === "por_uso" ? { renovacaoAutomatica: false, proximaRenovacao: "" } : {}) })}
              />
              {podeVerCustos && (
                <CampoNumero id={ID.custoUnitario} label={t(chaveCusto)} valor={campos.custoUnitario} erro={erroDe("custoUnitario")} onChange={(v) => mudar({ custoUnitario: v })} />
              )}
              {podeVerCustos && (
                <CampoLista
                  campo="moeda" rotulo={t("ativos.lic.campo.moeda")} valor={campos.moeda} erro={erroDe("moeda")}
                  opcoes={MOEDAS_LICENCA.map((m) => ({ value: m, label: m }))} aoMudar={(v) => mudar({ moeda: v as CamposLicenca["moeda"] })}
                />
              )}
              <CampoLista
                campo="meioPagamento" rotulo={t("ativos.lic.campo.meio")} valor={campos.meioPagamento} erro={erroDe("meioPagamento")} vazio={t("ativos.lic.campo.meioNenhum")}
                opcoes={MEIOS_PAGAMENTO.map((m) => ({ value: m, label: t(`ativos.lic.meio.${m}`) }))} aoMudar={(v) => mudar({ meioPagamento: v as CamposLicenca["meioPagamento"] })}
              />
              {!porUso && (
                <CampoTexto
                  id={ID.proximaRenovacao} label={t("ativos.lic.campo.renovacao")} tipo="date" valor={campos.proximaRenovacao} erro={erroDe("proximaRenovacao")}
                  onChange={(v) => mudar({ proximaRenovacao: v })}
                />
              )}
              {!porUso && (
                <div className="space-y-1.5 self-end">
                  <label htmlFor={ID.renovacaoAutomatica} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                    <input
                      id={ID.renovacaoAutomatica} type="checkbox" checked={campos.renovacaoAutomatica} className={cn("h-5 w-5 shrink-0", FOCO)}
                      aria-invalid={erros.renovacaoAutomatica ? true : undefined} aria-describedby={descricaoDoCampo(ID.renovacaoAutomatica, { ajuda: t("ativos.lic.campo.automaticaAjuda"), erro: erroDe("renovacaoAutomatica") })}
                      onChange={(e) => mudar({ renovacaoAutomatica: e.target.checked })}
                    />
                    {t("ativos.lic.campo.automatica")}
                  </label>
                  {erroDe("renovacaoAutomatica")
                    ? <p id={`${ID.renovacaoAutomatica}-erro`} className="text-xs text-destructive">{erroDe("renovacaoAutomatica")}</p>
                    : <p id={`${ID.renovacaoAutomatica}-ajuda`} className="text-xs text-muted-foreground">{t("ativos.lic.campo.automaticaAjuda")}</p>}
                </div>
              )}
            </div>
          </section>

          <section aria-labelledby="lic-sec-quem" className={SECCAO}>
            <h3 id="lic-sec-quem" className={TITULO}>{t("ativos.lic.sec.quem")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoLista
                campo="responsavelUserId" rotulo={t("ativos.lic.campo.responsavel")} valor={campos.responsavelUserId} erro={erroDe("responsavelUserId")} vazio={t("ativos.lic.campo.semResponsavel")}
                opcoes={responsaveis} aoMudar={(v) => mudar({ responsavelUserId: v })} aCarregar={responsaveisACarregar}
                ajuda={responsaveisACarregar ? t("ativos.lic.responsavel.aCarregar") : responsaveisFalharam ? t("ativos.lic.responsavel.falhou") : undefined}
              />
              {podeVerFornecedores && (
                <SeletorFornecedor
                  id={ID.fornecedorId} valor={campos.fornecedorId} aoMudar={(v) => mudar({ fornecedorId: v })} fornecedores={opcoesPatrimonio?.fornecedores ?? []}
                  atual={licenca?.fornecedorId ? { id: licenca.fornecedorId, nome: licenca.fornecedorNome, apagado: false } : null} erro={erroDe("fornecedorId")} estado={estadoFornecedores}
                />
              )}
              {podeVerFornecedores && (
                <SeletorFornecedor
                  id={ID.revendedorId} rotulo={t("ativos.lic.campo.revendedor")} valor={campos.revendedorId} aoMudar={(v) => mudar({ revendedorId: v })}
                  fornecedores={opcoesPatrimonio?.fornecedores ?? []} atual={licenca?.revendedorId ? { id: licenca.revendedorId, nome: licenca.revendedorNome, apagado: false } : null}
                  erro={erroDe("revendedorId")} estado={estadoFornecedores}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="lic-sec-cofre" className={SECCAO}>
            <h3 id="lic-sec-cofre" className={TITULO}>{t("ativos.lic.sec.cofre")}</h3>
            <CampoTexto
              id={ID.cofreReferencia} label={t("ativos.lic.campo.cofre")} valor={campos.cofreReferencia} ajuda={t("ativos.lic.campo.cofreAjuda")} erro={erroDe("cofreReferencia")}
              onChange={(v) => mudar({ cofreReferencia: v })}
            />
            <CampoTexto id={ID.notas} label={t("ativos.lic.campo.notas")} valor={campos.notas} erro={erroDe("notas")} onChange={(v) => mudar({ notas: v })} />
          </section>

          <div ref={zonaDoAviso}>{aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}</div>
        </div>

        <SheetFooter className="gap-2 border-t bg-background px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:gap-3 sm:space-x-0 sm:px-8">
          <Button type="button" variant="outline" onClick={aoFechar} className={cn("min-h-11 rounded-xl px-5", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
          <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl px-6 font-semibold", FOCO)}>{t("ativos.lic.sheet.guardar")}</Button>
        </SheetFooter>
      </form>
    </CamposTocadosProvider>
  );
}

export function LicencaSheet({ aberto, licenca, podeVerCustos, podeVerFornecedores, aoFechar, aoFecharFoco, aoGuardar }: Props) {
  const { t } = useTranslation();
  const { opcoes: opcoesLicencas, aCarregar: responsaveisACarregar, falhou: responsaveisFalharam } = useLicencasOpcoes(aberto);
  // A lista de fornecedores é a do património (`rpc_patrimonio_opcoes`, que exige `ativos.view`): quem pode ver fornecedores mas não ativos recebe uma recusa,
  // e o campo di-lo («falta a permissão») em vez de uma falha.
  const { opcoes: opcoesPatrimonio, aCarregar, falhou, recusado } = usePatrimonioOpcoes(aberto && podeVerFornecedores);
  const estadoFornecedores: EstadoFornecedores = aCarregar ? "carregar" : recusado ? "semLista" : falhou ? "falhou" : "ok";
  return (
    <Sheet open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[720px]" onCloseAutoFocus={aoFecharFoco}>
        <SheetHeader className="space-y-0 border-b px-4 py-5 pr-12 text-left sm:px-8">
          <div className="flex items-start gap-4">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/20 dark:text-violet-300">
              <KeyRound className="h-6 w-6" />
            </span>
            <div className="min-w-0 space-y-1">
              <SheetTitle className="text-2xl font-bold tracking-tight">{t(licenca ? "ativos.lic.sheet.tituloEditar" : "ativos.lic.sheet.tituloNovo")}</SheetTitle>
              <SheetDescription>{t(licenca ? "ativos.lic.sheet.ajudaEditar" : "ativos.lic.sheet.ajudaNovo")}</SheetDescription>
            </div>
          </div>
        </SheetHeader>
        {/* Um formulário por licença: os campos recomeçam sempre limpos. */}
        <Formulario
          key={licenca?.id ?? "nova"} licenca={licenca} podeVerCustos={podeVerCustos} podeVerFornecedores={podeVerFornecedores} opcoesPatrimonio={opcoesPatrimonio}
          estadoFornecedores={estadoFornecedores} opcoesLicencas={opcoesLicencas} responsaveisACarregar={responsaveisACarregar} responsaveisFalharam={responsaveisFalharam}
          aoFechar={aoFechar} aoGuardar={aoGuardar}
        />
      </SheetContent>
    </Sheet>
  );
}
