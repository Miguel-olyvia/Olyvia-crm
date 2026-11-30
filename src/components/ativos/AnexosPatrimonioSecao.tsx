/**
 * «Documentos e fotos» no detalhe de um ativo, de uma licença ou de uma linha de comunicações (P6): a lista (tipo, nome, tamanho e data), «Abrir» (um URL assinado de curta
 * duração, pedido à Edge Function: nunca há ligação directa ao ficheiro), «Remover» (em duas etapas) e, a quem edita, o envio de um ficheiro de um tipo escolhido.
 *
 * Quem decide é a base: a lista só traz o que o utilizador pode ver (a fatura e o contrato só com `ativos.custos.view`; o termo e a participação só com a permissão de RH com que o
 * ativo mostra a pessoa) e só se escreve com a permissão de editar o alvo. `anexos` nulo quer dizer que a base não mandou a lista (base antiga): a secção não aparece, nunca vazia a
 * prometer o que não existe. Os erros aparecem traduzidos.
 *
 * A secção recomeça por alvo (`key`): o ficheiro escolhido para um ativo nunca se envia ao ativo que se abre a seguir. Há UM só aviso de estado (`role="status"`), sempre montado: o
 * «enviado», o «a enviar» e o «removido» substituem-se uns aos outros. Depois de remover o foco vai para o título da secção (o botão carregado desaparece); se a remoção falha,
 * volta ao «Remover» desse documento.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useAnexosPatrimonio } from "@/hooks/ativos/useAnexosPatrimonio";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { EnviarAnexoPatrimonio } from "./EnviarAnexoPatrimonio";
import { chaveDoErroAnexo, formatarDataAnexo, formatarTamanho, tiposDisponiveis, type AlvoAnexo, type AnexoPatrimonio, type TipoAnexo } from "./lib/anexos";

interface Props {
  alvo: AlvoAnexo;
  alvoId: string;
  /** A lista lida pela base; `null` ou ausente: a base não a mandou. */
  anexos: readonly AnexoPatrimonio[] | null | undefined;
  /** Quem edita o alvo (ativos.edit, ativos.licencas.edit ou ativos.linhas.edit): só ele envia e remove. */
  podeEditar: boolean;
  /** `ativos.custos.view`: sem ele não se oferece a fatura nem o contrato. */
  podeVerCustos: boolean;
}

type PedidoFoco = "confirmar" | "remover" | null;

function LinhaDoAnexo({ anexo, podeEditar, ocupado, aoAbrir, aoRemover }: {
  anexo: AnexoPatrimonio; podeEditar: boolean; ocupado: boolean; aoAbrir: (a: AnexoPatrimonio) => void; aoRemover: (a: AnexoPatrimonio) => Promise<boolean>;
}) {
  const { t, language } = useTranslation();
  const [aConfirmar, setAConfirmar] = useState(false);
  const botaoRemover = useRef<HTMLButtonElement>(null);
  const botaoConfirmar = useRef<HTMLButtonElement>(null);
  // O botão que se carregou desaparece ao trocar de etapa: o foco passa ao que o substitui (nunca se perde no corpo da página). Um botão desligado (a remoção a correr) não recebe
  // foco: o pedido espera que volte a estar ligado.
  const [pedidoFoco, setPedidoFoco] = useState<PedidoFoco>(null);
  useEffect(() => {
    if (!pedidoFoco) return;
    const alvo = pedidoFoco === "confirmar" ? botaoConfirmar.current : botaoRemover.current;
    if (!alvo || alvo.disabled) return;
    alvo.focus();
    setPedidoFoco(null);
  }, [pedidoFoco, aConfirmar, ocupado]);
  const detalhe = [anexo.nomeOriginal, formatarTamanho(anexo.tamanho, language), anexo.criadoEm ? formatarDataAnexo(anexo.criadoEm, language) : null].filter(Boolean).join(" · ");
  const confirmarRemocao = async () => {
    setAConfirmar(false);
    // Se correu, o foco é da secção (o título); se falhou, volta ao «Remover» deste documento.
    if (!(await aoRemover(anexo))) setPedidoFoco("remover");
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
      <div className="min-w-0">
        <span className="block text-sm font-medium">{t(`ativos.anexos.tipo.${anexo.tipo}`)}</span>
        <span className="block break-words text-xs text-muted-foreground">{detalhe}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={ocupado} aria-label={t("ativos.anexos.abrirNome", { nome: anexo.nomeOriginal })} onClick={() => aoAbrir(anexo)} className={cn("min-h-11", FOCO)}>
          {t("ativos.anexos.abrir")}
        </Button>
        {podeEditar && !aConfirmar && (
          <Button ref={botaoRemover} type="button" variant="ghost" size="sm" disabled={ocupado} aria-label={t("ativos.anexos.removerNome", { nome: anexo.nomeOriginal })} onClick={() => { setPedidoFoco("confirmar"); setAConfirmar(true); }} className={cn("min-h-11", FOCO)}>
            {t("ativos.anexos.remover")}
          </Button>
        )}
        {podeEditar && aConfirmar && (
          <>
            <Button ref={botaoConfirmar} type="button" variant="destructive" size="sm" disabled={ocupado} aria-label={t("ativos.anexos.confirmarRemoverNome", { nome: anexo.nomeOriginal })} onClick={() => void confirmarRemocao()} className={cn("min-h-11", FOCO)}>
              {t("ativos.anexos.confirmarRemover")}
            </Button>
            <Button type="button" variant="ghost" size="sm" aria-label={t("ativos.anexos.cancelarRemoverNome", { nome: anexo.nomeOriginal })} onClick={() => { setPedidoFoco("remover"); setAConfirmar(false); }} className={cn("min-h-11", FOCO)}>
              {t("ativos.anexos.cancelarRemover")}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function AnexosDoAlvo({ alvo, alvoId, anexos, podeEditar, podeVerCustos }: Props) {
  const { t } = useTranslation();
  const { ver, remover } = useAnexosPatrimonio();
  const tipos = tiposDisponiveis(alvo, podeVerCustos);
  const [tipoEscolhido, setTipoEscolhido] = useState<TipoAnexo>(() => tipos.find((x) => x === "outro") ?? tipos[0] ?? "outro");
  // Se a permissão de custos mudar (o tipo escolhido deixa de se oferecer), o tipo reajusta-se a um que ainda se oferece: a base recusaria a fatura com `sem_permissao`.
  const tipo = tipos.includes(tipoEscolhido) ? tipoEscolhido : (tipos.find((x) => x === "outro") ?? tipos[0] ?? "outro");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const idBase = `anexos-${alvo}-${alvoId}`;

  if (!anexos) return null;

  const executar = async (accao: () => Promise<{ ok: boolean; codigo: string | null }>, aoCorrer?: () => void): Promise<boolean> => {
    if (ocupado) return false;
    setOcupado(true);
    setErro(null);
    setAviso(null);
    let correu = false;
    try {
      const r = await accao();
      correu = r.ok;
      if (r.ok) aoCorrer?.();
      else setErro(t(chaveDoErroAnexo(r.codigo)));
    } finally {
      setOcupado(false);
    }
    return correu;
  };

  const removerAnexo = async (x: AnexoPatrimonio): Promise<boolean> => {
    const correu = await executar(() => remover(x.id), () => setAviso(t("ativos.anexos.removido")));
    // A linha sai da lista e o botão que se carregou desaparece: o foco vai para o título da secção.
    if (correu) titulo.current?.focus();
    return correu;
  };

  return (
    <section aria-labelledby={`${idBase}-titulo`} className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
      <h3 ref={titulo} id={`${idBase}-titulo`} tabIndex={-1} className={TITULO_SECCAO}>{t("ativos.anexos.titulo")}</h3>
      {anexos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("ativos.anexos.vazio")}</p>
      ) : (
        <ul aria-label={t("ativos.anexos.lista")} className="space-y-2">
          {anexos.map((a) => (
            <LinhaDoAnexo
              key={a.id} anexo={a} podeEditar={podeEditar} ocupado={ocupado}
              aoAbrir={(x) => void executar(() => ver(x.id))}
              aoRemover={removerAnexo}
            />
          ))}
        </ul>
      )}
      {/* O único aviso de estado da secção, sempre montado: o texto entra e sai, o elemento fica (um aviso inserido já com texto nem sempre se anuncia). */}
      <p role="status" className={aviso ? "text-sm text-muted-foreground" : "sr-only"}>{aviso}</p>
      {erro && <AvisoAtivo tom="erro" role="alert">{erro}</AvisoAtivo>}
      {podeEditar && (
        <div className="space-y-3 border-t pt-3">
          <div className="space-y-1.5">
            <label htmlFor={`${idBase}-tipo`} className="block text-sm font-medium">{t("ativos.anexos.tipoLabel")}</label>
            <NativeSelect
              id={`${idBase}-tipo`} value={tipo} onValueChange={(v) => setTipoEscolhido(v as TipoAnexo)}
              options={tipos.map((x) => ({ value: x, label: t(`ativos.anexos.tipo.${x}`) }))}
            />
          </div>
          <EnviarAnexoPatrimonio
            alvo={alvo} alvoId={alvoId} tipo={tipo} idCampo={`${idBase}-ficheiro`}
            rotulo={t("ativos.anexos.ficheiroLabel")} rotuloBotao={t("ativos.anexos.enviar")} aoMensagem={setAviso}
          />
        </div>
      )}
    </section>
  );
}

/** A secção recomeça por alvo: a troca de ativo, de licença ou de linha sem desmontar nunca leva o estado (tipo, erro, ficheiro escolhido) para o outro. */
export function AnexosPatrimonioSecao(props: Props) {
  return <AnexosDoAlvo key={props.alvoId} {...props} />;
}
