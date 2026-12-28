// As janelas das cobranças: tratar de uma (recebemos, lembrar, não entrou, anular), criar uma à mão e ligar um contrato em papel.
import { useState } from "react";
import { BellRing, CircleSlash, Undo2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useClientes } from "@/hooks/bms/useBms";
import { useCriarCobranca, useLigarCobranca, useMudarCobranca, type AcaoCobranca } from "@/hooks/bms/useCobrancasBms";
import { useComoPagar, useConfirmarPagamento } from "@/hooks/bms/usePercursoBms";
import { useDocumentosToc, useEstadoToc } from "@/hooks/bms/useToconlineBms";
import { numeroOuNulo, ouNulo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoSecundario, Campo, Etiqueta, Pastilhas, TOM } from "../pecas";
import { MensagemPronta } from "../percurso/MensagemPronta";
import { PERIODICIDADES, cadaQuanto, comIva, dinheiro, diaUtilDaquiA, milhares, type Periodicidade } from "../percurso/regrasPercurso";
import { diaMes, estadoDaCobranca, mesesDaPeriodicidade, periodoDaCobranca, proximoPeriodo, situacaoDaCobranca, textoDoPagamento, validarCobranca, type Cobranca, type ContratoCobrado, type FormCobranca } from "./regrasCobrancas";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { BlocoFatura, JanelaDuvidaFatura, JanelaEmitirFatura, type Duvida } from "./FaturaToconline";
import { numeroFechado, podeAnular, porConfirmar } from "./regrasToconline";

const TAXAS = [{ value: "23", label: "23%" }, { value: "6", label: "6%" }, { value: "0", label: "Sem IVA" }];

/** `primeiro`: é o pagamento que põe o contrato a andar. Confirmá-lo começa o serviço, e não se anula por aqui. */
export function JanelaCobranca({ cobranca: c, nome, primeiro, fechar, comecou }: { cobranca: Cobranca; nome: string; primeiro: boolean; fechar: () => void; comecou?: (clienteId: string) => void }) {
  const confirmar = useConfirmarPagamento(), mudar = useMudarCobranca();
  const [vista, setVista] = useState<"tratar" | "lembrar" | "anular" | "emitir" | "duvida">("tratar"), [documento, setDocumento] = useState(c.documento ?? ""), [motivo, setMotivo] = useState(""), [erro, setErro] = useState<string | null>(null);
  const docs = useDocumentosToc(), toc = useEstadoToc(), doc = docs.data?.find((x) => x.fatura_id === c.id), fechado = numeroFechado(doc), [duvida, setDuvida] = useState<Duvida | null>(null);
  const dia = hoje(), s = situacaoDaCobranca(c, dia), e = estadoDaCobranca(c, dia), aGravar = confirmar.isPending || mudar.isPending;
  const falhou = (x: unknown) => setErro(mensagemErro(x));
  function agir(acao: AcaoCobranca, texto?: string | null) {
    setErro(null);
    mudar.mutate({ id: c.id, acao, texto }, { onSuccess: fechar, onError: falhou });
  }
  function receber() {
    setErro(null);
    confirmar.mutate({ faturaId: c.id, documento: fechado ? null : ouNulo(documento), mensal: !primeiro }, { onSuccess: (id) => { fechar(); if (primeiro) comecou?.(id); }, onError: falhou });
  }
  const tratar = () => { setErro(null); setDuvida(null); setVista("tratar"); void docs.refetch(); };
  if (vista === "emitir") return <JanelaEmitirFatura cobranca={c} nome={nome} fechar={fechar} voltar={tratar} duvida={(x) => { setDuvida(x); setVista("duvida"); void docs.refetch(); }} />;
  if (vista === "duvida") return <JanelaDuvidaFatura cobranca={c} nome={nome} duvida={duvida} fechar={fechar} voltar={tratar} />;
  if (vista === "lembrar") return <JanelaLembrarPagamento cobranca={c} nome={nome} erro={erro} aGravar={aGravar} fechar={fechar} voltar={() => { setErro(null); setVista("tratar"); }} feito={() => agir("lembrei")} />;
  if (vista === "anular") {
    return (
      <JanelaForm titulo="Anular esta cobrança?" etiqueta={nome} descricao="Deixa de aparecer ao cliente e não volta a ser criada. Se já emitiste a fatura no TOConline, trata lá da nota de crédito." erro={erro} aGravar={aGravar} fechar={fechar} voltar={() => { setErro(null); setVista("tratar"); }}
        aoSubmeter={() => (motivo.trim() ? agir("anular", motivo.trim()) : setErro("Escreve porque se anula."))} gravarRotulo="Anular a cobrança">
        <Campo id="cb-motivo" rotulo="Porquê?"><Textarea id="cb-motivo" rows={3} maxLength={500} value={motivo} onChange={(x) => setMotivo(x.target.value)} placeholder="Ex.: ficou combinado oferecer este mês." autoFocus /></Campo>
      </JanelaForm>
    );
  }
  const aberta = c.estado === "preparada", mudouDoc = !fechado && documento.trim() !== (c.documento ?? "");
  return (
    <JanelaForm
      titulo={s === "avisada" ? "O dinheiro entrou?" : c.descricao} etiqueta={nome} descricao={s === "avisada" ? c.descricao : periodoDaCobranca(c)}
      figura={<Predio semente={c.cliente_id} humor={s === "atraso" ? "assim" : "feliz"} className="h-14" />} erro={erro} aGravar={aGravar} fechar={fechar}
      semGravar={c.estado === "anulada" || (!aberta && !mudouDoc)} aoSubmeter={() => (aberta ? receber() : agir("documento", documento))} gravarRotulo={aberta ? "Sim, recebemos" : "Guardar"}
      acaoExtra={c.estado === "paga" && !primeiro ? <BotaoLigeiro type="button" disabled={aGravar} onClick={() => agir("repor")}><Undo2 className="h-4 w-4" aria-hidden="true" />Afinal não entrou</BotaoLigeiro>
        : aberta && !primeiro && podeAnular(doc) ? <BotaoLigeiro type="button" disabled={aGravar} onClick={() => { setErro(null); setVista("anular"); }}><CircleSlash className="h-4 w-4" aria-hidden="true" />Anular</BotaoLigeiro> : undefined}
    >
      <div className={cn("rounded-3xl px-5 py-4 text-center", TOM[e.tom])}>
        <p className="text-4xl font-bold tabular-nums">{dinheiro(Number(c.total))}</p>
        <p className="mt-1 text-sm font-semibold">{e.texto}</p>
        <p className="mt-1 text-sm">{dinheiro(Number(c.valor))}{Number(c.iva_taxa) > 0 ? ` mais IVA a ${Number(c.iva_taxa)}%` : ", sem IVA"} · {periodoDaCobranca(c)}</p>
      </div>
      {c.estado === "anulada" ? <p className="px-1 text-[15px]">Anulada{c.anulada_em ? ` a ${diaMes(diaLisboa(c.anulada_em))}` : ""}: {c.motivo_anulacao}</p> : null}
      {primeiro && aberta ? <p className="px-1 text-sm text-muted-foreground">É o primeiro pagamento: ao confirmar, o contrato fica ativo e o serviço começa. Para desistir, termina o contrato na ficha do cliente.</p> : null}
      <BlocoFatura cobranca={c} doc={doc} toc={toc.data?.estado ?? null} emitir={() => { setErro(null); setVista("emitir"); }} resolver={() => { setErro(null); setDuvida(porConfirmar(doc) ? { texto: "O TOConline ainda não confirmou este número.", numero: doc!.numero ?? "", corrigir: true } : null); setVista("duvida"); }} erro={setErro} />
      {docs.error && !docs.data ? <p role="alert" className="px-1 text-sm font-semibold text-destructive">Não se conseguiu ver a fatura do TOConline. {mensagemErro(docs.error)}</p> : null}
      {c.estado !== "anulada" && !fechado ? (
        <Campo id="cb-doc" rotulo="Número da fatura do TOConline (opcional)" ajuda="Aparece ao cliente nos documentos dele."><Input id="cb-doc" maxLength={80} value={documento} onChange={(x) => setDocumento(x.target.value)} className="h-11" /></Campo>
      ) : null}
      {aberta ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {s === "avisada" ? <BotaoSecundario type="button" onClick={() => agir("nao_entrou")}>Ainda não entrou</BotaoSecundario> : <BotaoSecundario type="button" onClick={() => { setErro(null); setVista("lembrar"); }}><BellRing className="h-4 w-4" aria-hidden="true" />Lembrar o cliente</BotaoSecundario>}
            {mudouDoc ? <BotaoSecundario type="button" onClick={() => agir("documento", documento)}>Guardar só o número</BotaoSecundario> : null}
          </div>
          {c.lembrada_em ? <p className="px-1 text-sm text-muted-foreground">{c.lembretes === 1 ? "Já se lembrou uma vez" : `Já se lembrou ${c.lembretes} vezes`}, a última a {diaMes(diaLisboa(c.lembrada_em))}.</p> : null}
        </div>
      ) : null}
    </JanelaForm>
  );
}

function JanelaLembrarPagamento({ cobranca: c, nome, erro, aGravar, fechar, voltar, feito }: { cobranca: Cobranca; nome: string; erro: string | null; aGravar: boolean; fechar: () => void; voltar: () => void; feito: () => void }) {
  const clientes = useClientes(), como = useComoPagar(), k = clientes.data?.find((x) => x.id === c.cliente_id), [escrito, setTexto] = useState<string | null>(null);
  const texto = escrito ?? textoDoPagamento(k?.contacto_nome ?? null, c, hoje(), como.data ?? null);
  return (
    <JanelaForm titulo="Lembrar o pagamento" etiqueta={nome} descricao={`${dinheiro(Number(c.total))} · ${estadoDaCobranca(c, hoje()).texto}`} figura={<Predio semente={c.cliente_id} humor="assim" className="h-14" />}
      erro={erro} aGravar={aGravar} aoSubmeter={feito} fechar={fechar} voltar={voltar} gravarRotulo="Já lembrei">
      <MensagemPronta nome={k?.contacto_nome ?? null} telefone={k?.contacto_telefone ?? null} email={k?.contacto_email ?? null} assunto={`Pagamento: ${c.descricao}`} texto={texto} mudar={setTexto} />
    </JanelaForm>
  );
}

export function JanelaNovaCobranca({ clienteId, fechar }: { clienteId?: string; fechar: () => void }) {
  const clientes = useClientes(), criar = useCriarCobranca(), dia = hoje();
  const [f, setF] = useState<FormCobranca>({ cliente_id: clienteId ?? "", descricao: "", valor: "", iva_taxa: "23", vencimento: diaUtilDaquiA(dia, 6) }), [erro, setErro] = useState<string | null>(null);
  const por = <K extends keyof FormCobranca>(k: K, v: string) => setF((x) => ({ ...x, [k]: v })), valor = numeroOuNulo(milhares(f.valor)), taxa = Number(f.iva_taxa);
  function submeter() {
    const p = validarCobranca(f, valor, dia);
    setErro(p);
    if (!p) criar.mutate({ cliente_id: f.cliente_id, descricao: f.descricao.trim(), valor: valor!, iva_taxa: taxa, vencimento: f.vencimento }, { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) });
  }
  return (
    <JanelaForm titulo="Nova cobrança" descricao="As avenças e os trabalhos extra aceites entram sozinhos. Aqui é para o resto." erro={erro ?? (clientes.error ? "Não foi possível ler os clientes." : null)} aGravar={criar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Criar a cobrança">
      <Campo id="nc-cliente" rotulo="Cliente"><NativeSelect id="nc-cliente" value={f.cliente_id} onValueChange={(v) => por("cliente_id", v)} options={[{ value: "", label: clientes.isLoading ? "A carregar…" : "Escolhe" }, ...(clientes.data ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" /></Campo>
      <Campo id="nc-desc" rotulo="O que se está a cobrar"><Input id="nc-desc" maxLength={300} value={f.descricao} onChange={(e) => por("descricao", e.target.value)} placeholder="Ex.: limpeza depois da obra" className="h-11" /></Campo>
      <div className="grid grid-cols-2 gap-4">
        <Campo id="nc-valor" rotulo="Valor sem IVA (€)"><Input id="nc-valor" inputMode="decimal" value={f.valor} onChange={(e) => por("valor", e.target.value)} className="h-11" /></Campo>
        <Campo id="nc-iva" rotulo="IVA"><NativeSelect id="nc-iva" value={f.iva_taxa} onValueChange={(v) => por("iva_taxa", v)} options={TAXAS} className="h-11" /></Campo>
      </div>
      <Campo id="nc-ate" rotulo="Paga até"><Input id="nc-ate" type="date" min={dia} value={f.vencimento} onChange={(e) => por("vencimento", e.target.value)} className="h-11" /></Campo>
      {valor && valor > 0 ? <p aria-live="polite" className="flex items-baseline justify-between gap-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground"><span className="text-sm font-semibold">O cliente paga</span><span className="text-3xl font-bold tabular-nums">{dinheiro(comIva(valor, taxa))}</span></p> : null}
    </JanelaForm>
  );
}

/** Um contrato em papel não sabe até onde já foi pago: escolhe-se o dia por onde se começa. */
export function JanelaLigarCobranca({ contrato: k, nome, fechar }: { contrato: ContratoCobrado; nome: string; fechar: () => void }) {
  const ligar = useLigarCobranca(), dia = hoje(), sabida = PERIODICIDADES.find((p) => p.meses === mesesDaPeriodicidade(k.periodicidade_pagamento))?.id ?? null;
  const [per, setPer] = useState<Periodicidade>(sabida ?? "Mensal"), [escolhido, setDesde] = useState<string | null>(null), [taxa, setTaxa] = useState(String(k.iva_taxa ?? 23)), [erro, setErro] = useState<string | null>(null);
  const meses = PERIODICIDADES.find((p) => p.id === per)!.meses, desde = escolhido ?? proximoPeriodo(k.data_inicio, meses, dia);
  function submeter() {
    const p = !desde ? "Escolhe o dia." : desde < k.data_inicio ? "O contrato ainda não tinha começado nesse dia." : k.data_fim && desde > k.data_fim ? "Nesse dia o contrato já acabou." : null;
    setErro(p);
    if (!p) ligar.mutate({ contratoId: k.id, desde, iva_taxa: Number(taxa), periodicidade: per }, { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) });
  }
  return (
    <JanelaForm titulo="Cobrar esta avença" etiqueta={nome} descricao={k.titulo} erro={erro} aGravar={ligar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Ligar" figura={<Predio semente={k.cliente_id} humor="feliz" className="h-14" />}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground">
        <span className="text-sm font-semibold">O cliente paga {cadaQuanto(per)}</span>
        <span className="text-3xl font-bold tabular-nums">{dinheiro(comIva(Number(k.valor_avenca), Number(taxa)))}</span>
        <span className="w-full text-sm">{dinheiro(Number(k.valor_avenca))}{taxa === "0" ? ", sem IVA" : ` mais IVA a ${taxa}%`}</span>
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">De quanto em quanto tempo</Etiqueta>
        <Pastilhas rotulo="De quanto em quanto tempo" valor={per} aoMudar={setPer} opcoes={PERIODICIDADES} className="w-full" />
        {!sabida && k.periodicidade_pagamento ? <p className="px-1 text-sm text-muted-foreground">No contrato está «{k.periodicidade_pagamento}». Escolhe a que corresponde.</p> : null}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Campo id="lc-desde" rotulo="Cobrar a partir de"><Input id="lc-desde" type="date" min={k.data_inicio} value={desde} onChange={(e) => setDesde(e.target.value)} className="h-11" /></Campo>
        <Campo id="lc-iva" rotulo="IVA"><NativeSelect id="lc-iva" value={taxa} onValueChange={setTaxa} options={TAXAS} className="h-11" /></Campo>
      </div>
      <p className="px-1 text-sm text-muted-foreground">Cada pagamento aparece dez dias antes do período começar. {desde && desde < dia ? "Os períodos que já passaram desde esse dia também entram." : ""}</p>
    </JanelaForm>
  );
}
