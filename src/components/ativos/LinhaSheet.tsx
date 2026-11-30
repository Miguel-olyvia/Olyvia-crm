/**
 * «Registar linha» e «Editar linha» (painel lateral), só pelas RPC do desenho: `rpc_linha_gravar`. O formulário valida como a base (`validarLinha`) e um erro da base fica
 * no campo certo (o ATV75, o ATV76 e o ATV77 dizem a chave) ou, se não é de um campo, no aviso de baixo. O número escreve-se de qualquer forma («912 345 678», «+351912345678»,
 * «00351…») e segue JÁ normalizado: a base guarda sempre em E.164, e uma linha com o mesmo número ativo é recusada (ATV76). Ao registar segue o que está preenchido; ao
 * editar só segue o que mudou (o que se apaga vai a `null`), e sem nenhuma alteração não chama a base. Nada aqui guarda o PIN nem o PUK do cartão (o aviso diz-o). A
 * mensalidade e a moeda só aparecem a quem tem `ativos.custos.view`, o operador só a quem pode escolher fornecedores (`suppliers.view` ou `ativos.edit`) e o aparelho
 * só a quem tem `ativos.view`: a base também o exige. A linha só se cancela pelo botão próprio do detalhe; aqui o estado é ativa ou suspensa.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CamposTocadosProvider, CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLinhaMutacoes } from "@/hooks/ativos/useLinhaMutacoes";
import { useLinhasOpcoes } from "@/hooks/ativos/useLinhas";
import { usePatrimonioOpcoes } from "@/hooks/ativos/usePatrimonioOpcoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoNumero } from "./CampoNumero";
import { SeletorAparelho, type EstadoAparelhos } from "./SeletorAparelho";
import { SeletorFornecedor, type EstadoFornecedores } from "./SeletorFornecedor";
import {
  argumentosDaLinha, camposDaLinha, camposEscondidosDaLinha, ESTADOS_LINHA_EDITAVEIS, formatarNumero, LINHA_VAZIA, MOEDAS_LINHA, normalizarNumero, TIPOS_LINHA, validarLinha,
  type CampoLinha, type CamposLinha, type ErrosLinha, type LinhaLida, type OpcoesLinhas,
} from "./lib/linhas";
import type { OpcoesPatrimonio } from "./lib/tipos";

export interface AvisoLinhaGuardada {
  /** O número formatado (o que a página diz). */
  numero: string;
  edicao: boolean;
}

interface Props {
  aberto: boolean;
  /** A linha a editar (a lida por inteiro); `null` = registar. */
  linha: LinhaLida | null;
  /** A base só manda a mensalidade a quem a pode ver; sem isto o campo nem aparece. */
  podeVerCustos: boolean;
  /** Sem `suppliers.view` nem `ativos.edit` não há operador. */
  podeVerFornecedores: boolean;
  /** Sem `ativos.view` não há aparelho. */
  podeVerAparelhos: boolean;
  aoFechar: () => void;
  /** Ao fechar o painel, devolve o foco a quem o abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: o número e se foi uma edição (a página diz «registada» ou «atualizada»). */
  aoGuardar?: (aviso: AvisoLinhaGuardada) => void;
}

const ID = {
  numero: "lin-numero", tipo: "lin-tipo", operadorId: "lin-operador", plano: "lin-plano", dadosGb: "lin-dados", dadosIlimitados: "lin-ilimitados", mensalidade: "lin-mensalidade",
  moeda: "lin-moeda", fidelizacaoAte: "lin-fidelizacao", estado: "lin-estado", aparelhoId: "lin-aparelho", notas: "lin-notas",
} as const satisfies Record<CampoLinha, string>;

const SECCAO = "space-y-4";
const TITULO = "text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";

interface CampoListaProps {
  campo: CampoLinha;
  rotulo: string;
  valor: string;
  opcoes: readonly { value: string; label: string }[];
  /** O texto da opção vazia; sem ele o campo só aceita uma das opções. */
  vazio?: string;
  obrigatorio?: boolean;
  erro?: string | null;
  aoMudar: (v: string) => void;
}

/** Uma lista nativa com a etiqueta e o erro ligados (funciona bem no telemóvel). */
function CampoLista({ campo, rotulo, valor, opcoes, vazio, obrigatorio, erro, aoMudar }: CampoListaProps) {
  const id = ID[campo];
  return (
    <Envolvente id={id} label={rotulo} erro={erro} obrigatorio={obrigatorio}>
      <NativeSelect
        id={id} value={valor} required={obrigatorio} aria-required={obrigatorio || undefined} aria-invalid={erro ? true : undefined}
        aria-describedby={descricaoDoCampo(id, { erro })} className={cn("min-h-11", erro && "border-destructive", FOCO)} onValueChange={aoMudar}
        options={[...(vazio !== undefined ? [{ value: "", label: vazio }] : []), ...opcoes]}
      />
    </Envolvente>
  );
}

interface FormularioProps {
  linha: LinhaLida | null;
  podeVerCustos: boolean;
  podeVerFornecedores: boolean;
  podeVerAparelhos: boolean;
  opcoesPatrimonio: OpcoesPatrimonio | null;
  estadoFornecedores: EstadoFornecedores;
  opcoesLinhas: OpcoesLinhas | null;
  estadoAparelhos: EstadoAparelhos;
  aoFechar: () => void;
  aoGuardar?: Props["aoGuardar"];
  /** Avisa o painel de que há uma gravação a meio (o painel não fecha enquanto durar). */
  aoOcupado: (ocupado: boolean) => void;
}

function Formulario({
  linha, podeVerCustos, podeVerFornecedores, podeVerAparelhos, opcoesPatrimonio, estadoFornecedores, opcoesLinhas, estadoAparelhos, aoFechar, aoGuardar, aoOcupado,
}: FormularioProps) {
  const { t } = useTranslation();
  const { gravar } = useLinhaMutacoes();
  const edicao = linha !== null;
  const inicial = linha ? camposDaLinha(linha) : null;
  const [campos, setCampos] = useState<CamposLinha>(() => inicial ?? LINHA_VAZIA);
  const [erros, setErros] = useState<ErrosLinha>({});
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

  const mudar = (parcial: Partial<CamposLinha>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    // Mexer num campo tira-lhe o erro (os outros ficam até se tentar de novo).
    setErros((e) => {
      const seguinte = { ...e };
      for (const k of Object.keys(parcial) as CampoLinha[]) delete seguinte[k];
      return seguinte;
    });
    setAviso(null);
  };

  // As mensagens que a base deu (já traduzidas) ficam como estão; as chaves das validações do ecrã traduzem-se.
  const traduzirErro = (e: string): string => (e.startsWith("ativos.lin.val.") ? t(e) : e);
  const permissoes = { podeVerCustos, podeVerFornecedores, podeVerAparelhos };
  const escondidos = camposEscondidosDaLinha(campos, permissoes);

  const guardar = async () => {
    if (ocupado.current) return;
    const encontrados = validarLinha(campos);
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
    const dados = argumentosDaLinha(campos, inicial, permissoes);
    // Sem nenhuma alteração não há nada a gravar.
    if (edicao && Object.keys(dados).length === 0) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await gravar(linha?.id ?? null, dados);
      if (r.ok) {
        aoGuardar?.({ numero: formatarNumero(normalizarNumero(campos.numero) ?? campos.numero.trim()), edicao });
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
      aoOcupado(false);
    }
  };

  const erroDe = (c: CampoLinha): string | null => {
    const e = erros[c];
    return e ? traduzirErro(e) : null;
  };
  const aparelhoAtual = linha?.aparelhoId ? { id: linha.aparelhoId, codigo: linha.aparelhoCodigo, nome: linha.aparelhoNome ?? linha.aparelhoId } : null;

  return (
    <CamposTocadosProvider onTocar={() => {}} rotuloObrigatorio={t("ativos.campo.obrigatorio")}>
      <form ref={formulario} className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void guardar(); }}>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8 sm:py-6">
          <section aria-labelledby="lin-sec-linha" className={SECCAO}>
            <h3 id="lin-sec-linha" className={TITULO}>{t("ativos.lin.sec.linha")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoTexto id={ID.numero} label={t("ativos.lin.campo.numero")} valor={campos.numero} obrigatorio ajuda={t("ativos.lin.campo.numeroAjuda")} erro={erroDe("numero")} onChange={(v) => mudar({ numero: v })} />
              <CampoLista
                campo="tipo" rotulo={t("ativos.lin.campo.tipo")} valor={campos.tipo} obrigatorio erro={erroDe("tipo")} vazio={t("ativos.lin.escolher")}
                opcoes={TIPOS_LINHA.map((x) => ({ value: x, label: t(`ativos.lin.tipo.${x}`) }))} aoMudar={(v) => mudar({ tipo: v as CamposLinha["tipo"] })}
              />
              {podeVerFornecedores && (
                <SeletorFornecedor
                  id={ID.operadorId} rotulo={t("ativos.lin.campo.operador")} valor={campos.operadorId} aoMudar={(v) => mudar({ operadorId: v })}
                  fornecedores={opcoesPatrimonio?.fornecedores ?? []} atual={linha?.operadorId ? { id: linha.operadorId, nome: linha.operadorNome, apagado: false } : null}
                  erro={erroDe("operadorId")} estado={estadoFornecedores}
                />
              )}
              <CampoTexto id={ID.plano} label={t("ativos.lin.campo.plano")} valor={campos.plano} erro={erroDe("plano")} onChange={(v) => mudar({ plano: v })} />
              {edicao && (
                <CampoLista
                  campo="estado" rotulo={t("ativos.lin.campo.estado")} valor={campos.estado} erro={erroDe("estado")}
                  opcoes={ESTADOS_LINHA_EDITAVEIS.map((x) => ({ value: x, label: t(`ativos.lin.estado.${x}`) }))} aoMudar={(v) => mudar({ estado: v as CamposLinha["estado"] })}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="lin-sec-dados" className={SECCAO}>
            <h3 id="lin-sec-dados" className={TITULO}>{t(podeVerCustos ? "ativos.lin.sec.dados" : "ativos.lin.sec.dadosSemCusto")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 self-end">
                <label htmlFor={ID.dadosIlimitados} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                  <input
                    id={ID.dadosIlimitados} type="checkbox" checked={campos.dadosIlimitados} className={cn("h-5 w-5 shrink-0", FOCO)}
                    // Dados ilimitados não têm limite: o que estava escrito sai com o campo.
                    onChange={(e) => mudar({ dadosIlimitados: e.target.checked, ...(e.target.checked ? { dadosGb: "" } : {}) })}
                  />
                  {t("ativos.lin.campo.dadosIlimitados")}
                </label>
              </div>
              {!campos.dadosIlimitados && (
                <CampoNumero id={ID.dadosGb} label={t("ativos.lin.campo.dadosGb")} valor={campos.dadosGb} erro={erroDe("dadosGb")} onChange={(v) => mudar({ dadosGb: v })} />
              )}
              <CampoTexto id={ID.fidelizacaoAte} label={t("ativos.lin.campo.fidelizacao")} tipo="date" valor={campos.fidelizacaoAte} erro={erroDe("fidelizacaoAte")} onChange={(v) => mudar({ fidelizacaoAte: v })} />
              {podeVerCustos && (
                <CampoNumero id={ID.mensalidade} label={t("ativos.lin.campo.mensalidade")} valor={campos.mensalidade} erro={erroDe("mensalidade")} onChange={(v) => mudar({ mensalidade: v })} />
              )}
              {podeVerCustos && (
                <CampoLista
                  campo="moeda" rotulo={t("ativos.lin.campo.moeda")} valor={campos.moeda} erro={erroDe("moeda")}
                  opcoes={MOEDAS_LINHA.map((x) => ({ value: x, label: x }))} aoMudar={(v) => mudar({ moeda: v as CamposLinha["moeda"] })}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="lin-sec-aparelho" className={SECCAO}>
            <h3 id="lin-sec-aparelho" className={TITULO}>{t("ativos.lin.sec.aparelhoNotas")}</h3>
            {podeVerAparelhos && (
              <SeletorAparelho
                id={ID.aparelhoId} valor={campos.aparelhoId} aoMudar={(v) => mudar({ aparelhoId: v })} aparelhos={opcoesLinhas?.aparelhos ?? []} atual={aparelhoAtual}
                erro={erroDe("aparelhoId")} estado={estadoAparelhos}
              />
            )}
            <CampoTexto id={ID.notas} label={t("ativos.lin.campo.notas")} valor={campos.notas} ajuda={t("ativos.lin.campo.notasAjuda")} erro={erroDe("notas")} onChange={(v) => mudar({ notas: v })} />
          </section>

          <div ref={zonaDoAviso}>{aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}</div>
        </div>

        <SheetFooter className="gap-2 border-t bg-background px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:gap-3 sm:space-x-0 sm:px-8">
          <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11 rounded-xl px-5", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
          <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl px-6 font-semibold", FOCO)}>{t("ativos.lin.sheet.guardar")}</Button>
        </SheetFooter>
      </form>
    </CamposTocadosProvider>
  );
}

export function LinhaSheet({ aberto, linha, podeVerCustos, podeVerFornecedores, podeVerAparelhos, aoFechar, aoFecharFoco, aoGuardar }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o painel não fecha (nem por Escape, nem fora, nem no X): a resposta, o erro no campo e o aviso de «guardado» perdiam-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  const { opcoes: opcoesLinhas, aCarregar: aparelhosACarregar, falhou: aparelhosFalharam } = useLinhasOpcoes(aberto);
  // A lista de operadores é a dos fornecedores do património (`rpc_patrimonio_opcoes`, que exige `ativos.view`): quem pode ver fornecedores mas não ativos recebe uma
  // recusa, e o campo di-lo («falta a permissão») em vez de uma falha.
  const { opcoes: opcoesPatrimonio, aCarregar, falhou, recusado } = usePatrimonioOpcoes(aberto && podeVerFornecedores);
  const estadoFornecedores: EstadoFornecedores = aCarregar ? "carregar" : recusado ? "semLista" : falhou ? "falhou" : "ok";
  const estadoAparelhos: EstadoAparelhos = aparelhosACarregar ? "carregar" : aparelhosFalharam ? "falhou" : "ok";
  return (
    <Sheet open={aberto} onOpenChange={(v) => !v && !aGravar && aoFechar()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[720px]" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <SheetHeader className="space-y-0 border-b px-4 py-5 pr-12 text-left sm:px-8">
          <div className="flex items-start gap-4">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/20 dark:text-violet-300">
              <Smartphone className="h-6 w-6" />
            </span>
            <div className="min-w-0 space-y-1">
              <SheetTitle className="text-2xl font-bold tracking-tight">{t(linha ? "ativos.lin.sheet.tituloEditar" : "ativos.lin.sheet.tituloNovo")}</SheetTitle>
              <SheetDescription>{t(linha ? "ativos.lin.sheet.ajudaEditar" : "ativos.lin.sheet.ajudaNovo")}</SheetDescription>
            </div>
          </div>
        </SheetHeader>
        {/* Um formulário por linha: os campos recomeçam sempre limpos. */}
        <Formulario
          key={linha?.id ?? "nova"} linha={linha} podeVerCustos={podeVerCustos} podeVerFornecedores={podeVerFornecedores} podeVerAparelhos={podeVerAparelhos}
          opcoesPatrimonio={opcoesPatrimonio} estadoFornecedores={estadoFornecedores} opcoesLinhas={opcoesLinhas} estadoAparelhos={estadoAparelhos}
          aoFechar={aoFechar} aoGuardar={aoGuardar} aoOcupado={setAGravar}
        />
      </SheetContent>
    </Sheet>
  );
}
