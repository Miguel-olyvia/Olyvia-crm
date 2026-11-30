/**
 * O kit de peças de uma ferramenta, no detalhe do ativo (P3). Mostra as peças (a quantidade e, a quem vê custos, o valor; uma peça que é um ativo
 * mostra o nome e o código dele) e, a quem pode editar E ver custos, deixa substituir a lista inteira: a base guarda a lista toda de uma vez, e
 * quem não vê os valores apagá-los-ia ao gravar. Uma peça com número de série, ou acima do valor de corte da organização, não é uma linha de
 * texto: é um ativo, e tem de vir ligada a um (o ecrã diz-o antes de enviar; a base recusa com ATV64). Os erros da base saem traduzidos.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { euros } from "@/components/rh-exemplo/custo/formato";
import { Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useAtivoDetalhesMutacoes } from "@/hooks/ativos/useAtivoDetalhesMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoNumero } from "./CampoNumero";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { MAX_PECAS, pecaVazia, pecasEditaveis, pecasParaEnviar, validarPecas, valorDoKit, type ErroPeca, type PecaEditavel } from "./lib/kitPecas";
import type { Ativo } from "./lib/tipos";

interface Props {
  /** O ativo (uma ferramenta), com o kit lido por `rpc_ativo_ler`. */
  ativo: Ativo;
  podeEditar: boolean;
  /** Tem `ativos.custos.view`: vê e escreve os valores, e sem isto não edita o kit. */
  podeVerCustos: boolean;
  /** O valor de corte da organização (euros): uma peça acima dele, ou com número de série, é um ativo. */
  valorCorte: number;
  /** Os ativos a que uma peça se pode ligar (os da organização, em vigor); o próprio ativo não conta. */
  candidatos: readonly Ativo[];
  /** Depois de gravar. */
  aoGuardar?: () => void;
}

const ID_EDITAR = "kit-editar";
const ID_ADICIONAR = "kit-adicionar";

const nomeDoAtivo = (a: Ativo): string => (a.codigo ? `${a.nome} (${a.codigo})` : a.nome);

function LinhaDaPeca({
  peca, n, erro, candidatos, ligadaA, podeVerCustos, corte, aoMudar, aoRemover,
}: {
  peca: PecaEditavel; n: number; erro: ErroPeca | undefined; candidatos: readonly Ativo[]; ligadaA: { id: string; texto: string } | null;
  podeVerCustos: boolean; corte: string; aoMudar: (parcial: Partial<PecaEditavel>) => void; aoRemover: () => void;
}) {
  const { t } = useTranslation();
  const msg = (chave: string | undefined): string | null => (chave ? t(chave, { corte }) : null);
  const ligada = peca.pecaAtivoId !== "";
  const idBase = `kit-${peca.chave}`;
  const opcoes = [{ value: "", label: t("ativos.kit.ligacaoNenhum") }, ...candidatos.map((a) => ({ value: a.id, label: nomeDoAtivo(a) }))];
  // Uma peça já ligada a um ativo que a lista não traz (desativado, por exemplo): fica na lista para a ligação não se perder.
  if (ligada && !candidatos.some((a) => a.id === peca.pecaAtivoId)) opcoes.push({ value: peca.pecaAtivoId, label: ligadaA?.texto ?? peca.pecaAtivoId });
  const erroLigacao = msg(erro?.ligacao);
  return (
    <li className="space-y-3 rounded-xl border p-3" data-testid={`kit-linha-${n}`}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
        <Envolvente id={`${idBase}-desc`} label={t("ativos.kit.pecaDescricao", { n })} erro={msg(erro?.descricao)}>
          <input
            id={`${idBase}-desc`} type="text" value={peca.descricao} autoComplete="off" onChange={(e) => aoMudar({ descricao: e.target.value })}
            aria-invalid={erro?.descricao ? true : undefined} aria-describedby={descricaoDoCampo(`${idBase}-desc`, { erro: msg(erro?.descricao) })}
            className={cn("flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm", erro?.descricao && "border-destructive", FOCO)}
          />
        </Envolvente>
        <CampoNumero
          id={`${idBase}-qtd`} label={t("ativos.kit.pecaQuantidade", { n })} modo="numeric" valor={peca.quantidade}
          onChange={(v) => aoMudar({ quantidade: v })} erro={msg(erro?.quantidade)}
        />
      </div>
      {!ligada && (
        <div className="grid gap-3 sm:grid-cols-2">
          {podeVerCustos && (
            <CampoNumero id={`${idBase}-valor`} label={t("ativos.kit.pecaValor", { n })} valor={peca.valor} onChange={(v) => aoMudar({ valor: v })} erro={msg(erro?.valor)} />
          )}
          <Envolvente id={`${idBase}-serie`} label={t("ativos.kit.pecaSerie", { n })}>
            <input
              id={`${idBase}-serie`} type="text" value={peca.numSerie} autoComplete="off" onChange={(e) => aoMudar({ numSerie: e.target.value })}
              className={cn("flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm", FOCO)}
            />
          </Envolvente>
        </div>
      )}
      <Envolvente id={`${idBase}-ativo`} label={t("ativos.kit.pecaLigacao", { n })} erro={erroLigacao}>
        <NativeSelect
          id={`${idBase}-ativo`} value={peca.pecaAtivoId} options={opcoes} onValueChange={(v) => aoMudar({ pecaAtivoId: v })}
          aria-invalid={erroLigacao ? true : undefined} aria-describedby={descricaoDoCampo(`${idBase}-ativo`, { erro: erroLigacao })}
          className={cn("min-h-11", erroLigacao && "border-destructive", FOCO)}
        />
      </Envolvente>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={aoRemover} aria-label={t("ativos.kit.pecaRemover", { n })} className={cn("min-h-11 gap-1.5", FOCO)}>
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          {t("ativos.kit.pecaRemover", { n })}
        </Button>
      </div>
    </li>
  );
}

function Leitura({ ativo, podeVerCustos }: { ativo: Ativo; podeVerCustos: boolean }) {
  const { t } = useTranslation();
  const pecas = ativo.kitPecas ?? [];
  if (pecas.length === 0) return <p className="mt-2 text-sm text-muted-foreground">{t("ativos.kit.vazio")}</p>;
  const total = podeVerCustos ? valorDoKit(pecas) : null;
  return (
    <>
      <ul className="mt-2 divide-y">
        {pecas.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
            <span className="min-w-0 break-words font-medium">{t("ativos.kit.quantidadeDe", { n: p.quantidade, descricao: p.descricao })}</span>
            <span className="min-w-0 break-words text-muted-foreground">
              {p.pecaAtivoId
                ? t("ativos.kit.ligadaA", { nome: [p.pecaNome, p.pecaCodigo].filter(Boolean).join(" · ") || p.pecaAtivoId })
                : podeVerCustos && p.valor !== null ? <span className="tabular-nums">{euros(p.valor, "—")}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {total !== null && <p className="mt-2 text-xs text-muted-foreground tabular-nums">{t("ativos.kit.valorTotal", { valor: euros(total, "—") })}</p>}
    </>
  );
}

export function KitPecasSecao({ ativo, podeEditar, podeVerCustos, valorCorte, candidatos, aoGuardar }: Props) {
  const { t } = useTranslation();
  const { gravarKit } = useAtivoDetalhesMutacoes();
  const [editando, setEditando] = useState(false);
  const [pecas, setPecas] = useState<PecaEditavel[]>([]);
  const [erros, setErros] = useState<Record<string, ErroPeca>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  // O foco vai para onde a pessoa estava a trabalhar: ao abrir, à primeira peça; ao acrescentar, à peça nova; ao remover, à seguinte; ao fechar, ao
  // botão que abriu. O pedido é o id do elemento; o objeto novo a cada pedido faz o efeito correr mesmo para o mesmo id.
  const [foco, setFoco] = useState<{ id: string } | null>(null);
  const [confirmacao, setConfirmacao] = useState<string | null>(null);
  useEffect(() => {
    if (foco) document.getElementById(foco.id)?.focus();
  }, [foco]);
  // Um clique a seguir a outro, antes de a base responder, não envia duas vezes (o estado só muda no render seguinte).
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  const corte = euros(valorCorte, "—");
  const podeMexer = podeEditar && podeVerCustos;
  const elegiveis = candidatos.filter((a) => a.id !== ativo.id && a.estado === "ativo");
  const ligadas = new Map((ativo.kitPecas ?? []).filter((p) => p.pecaAtivoId).map((p) => [p.pecaAtivoId as string, { id: p.pecaAtivoId as string, texto: [p.pecaNome, p.pecaCodigo].filter(Boolean).join(" · ") }]));

  const abrir = () => {
    const iniciais = pecasEditaveis(ativo.kitPecas ?? []);
    setPecas(iniciais);
    setErros({});
    setAviso(null);
    setConfirmacao(null);
    setEditando(true);
    setFoco({ id: iniciais.length > 0 ? `kit-${iniciais[0].chave}-desc` : ID_ADICIONAR });
  };
  const cancelar = () => { setEditando(false); setErros({}); setAviso(null); setFoco({ id: ID_EDITAR }); };
  const adicionar = () => {
    const nova = pecaVazia();
    setPecas((l) => [...l, nova]);
    setFoco({ id: `kit-${nova.chave}-desc` });
  };
  const remover = (chave: string) => {
    const i = pecas.findIndex((p) => p.chave === chave);
    const seguinte = i >= 0 ? pecas[i + 1] : undefined;
    setPecas((l) => l.filter((x) => x.chave !== chave));
    setFoco({ id: seguinte ? `kit-${seguinte.chave}-desc` : ID_ADICIONAR });
  };
  const mudarPeca = (chave: string, parcial: Partial<PecaEditavel>) => setPecas((l) => l.map((p) => (p.chave === chave ? { ...p, ...parcial } : p)));

  const guardar = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (ocupado.current) return;
    setAviso(null);
    if (pecas.length > MAX_PECAS) { setAviso(t("ativos.val.pecasMaximo")); return; }
    const invalidos = validarPecas(pecas, valorCorte, podeVerCustos);
    setErros(invalidos);
    if (Object.keys(invalidos).length > 0) {
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    try {
      const resultado = await gravarKit(ativo.id, pecasParaEnviar(pecas));
      if (resultado.ok) {
        setEditando(false);
        setConfirmacao(t("ativos.kit.guardado"));
        setFoco({ id: ID_EDITAR });
        aoGuardar?.();
      } else {
        setAviso(resultado.mensagem ?? t("ativos.erro.generico"));
      }
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  return (
    <section aria-labelledby="ativo-kit-titulo" className="rounded-2xl border bg-card p-4 sm:p-5" data-testid="detalhe-kit">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ativo-kit-titulo" className={TITULO_SECCAO}>{t("ativos.kit.titulo")}</h3>
        {podeMexer && !editando && (
          <Button id={ID_EDITAR} type="button" variant="outline" size="sm" onClick={abrir} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.kit.editar")}</Button>
        )}
      </div>
      {/* Sempre no ecrã (vazio até haver o que dizer): um leitor de ecrã só anuncia o que muda numa região que já existia. */}
      <p role="status" data-testid="kit-confirmacao" className={cn(confirmacao && "mt-2 text-sm font-medium text-emerald-700 dark:text-emerald-300")}>{confirmacao}</p>
      {podeEditar && !podeVerCustos && <p className="mt-2 text-xs text-muted-foreground">{t("ativos.kit.semCustosEditar")}</p>}
      {!editando ? (
        <Leitura ativo={ativo} podeVerCustos={podeVerCustos} />
      ) : (
        <form ref={formulario} noValidate onSubmit={(e) => void guardar(e)} className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">{t("ativos.kit.ajuda", { corte })}</p>
          <ul className="space-y-3">
            {pecas.map((p, i) => (
              <LinhaDaPeca
                key={p.chave} peca={p} n={i + 1} erro={erros[p.chave]} candidatos={elegiveis} ligadaA={ligadas.get(p.pecaAtivoId) ?? null}
                podeVerCustos={podeVerCustos} corte={corte} aoMudar={(parcial) => mudarPeca(p.chave, parcial)}
                aoRemover={() => remover(p.chave)}
              />
            ))}
          </ul>
          <Button
            id={ID_ADICIONAR} type="button" variant="outline" size="sm" disabled={pecas.length >= MAX_PECAS} onClick={adicionar}
            className={cn("min-h-11 gap-1.5 rounded-xl", FOCO)}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            {t("ativos.kit.adicionar")}
          </Button>
          {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={cancelar} disabled={aGuardar} className={cn("min-h-11 rounded-xl px-5", FOCO)}>{t("ativos.kit.cancelar")}</Button>
            <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl px-6 font-semibold", FOCO)}>{t("ativos.kit.guardar")}</Button>
          </div>
        </form>
      )}
    </section>
  );
}
