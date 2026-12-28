// A fatura de uma cobrança no TOConline: o que se passa com ela, emitir (com o teste sem valor fiscal e a confirmação) e o que fazer quando
// não se sabe se saiu. Uma fatura emitida fica certificada e não se apaga: por isso se mostra tudo antes, e nunca se repete sozinha.
import { useState } from "react";
import { Link } from "react-router-dom";
import { FileCheck2, FileDown, FlaskConical, Loader2, Receipt } from "lucide-react";
import { Input } from "@/components/ui/input";
import { mensagemErro } from "@/hooks/bms/useBms";
import { ErroToconline, useDadosFatura, useDestrancarFatura, useEmitirFatura, usePdfFatura, useTestarFatura } from "@/hooks/bms/useToconlineBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoSecundario, Campo, Carregando, Dados, Pastilhas, TOM } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { diaMes, type Cobranca } from "./regrasCobrancas";
import { EMPRESA_TOC, estadoDoDocumento, numeroFechado, podeEmitir, porConfirmar, type DocumentoToc, type EstadoToc } from "./regrasToconline";

/** Na janela da cobrança: o número, o estado e o que se pode fazer. */
export function BlocoFatura({ cobranca: c, doc, toc, emitir, resolver, erro }: { cobranca: Cobranca; doc: DocumentoToc | undefined; toc: EstadoToc | null; emitir: () => void; resolver: () => void; erro: (t: string | null) => void }) {
  const pdf = usePdfFatura(), s = estadoDoDocumento(doc, hoje()), pode = podeEmitir(c, doc, toc), saiu = numeroFechado(doc) && doc!.estado === "emitido";
  if (!s && !pode) return null;
  return (
    <section aria-label="Fatura no TOConline" className="space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4">
      <div className="flex items-start gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[s?.tom ?? "azul"])}>{saiu ? <FileCheck2 className="h-5 w-5" aria-hidden="true" /> : <Receipt className="h-5 w-5" aria-hidden="true" />}</span>
        <div className="min-w-0 flex-1"><p className="break-words font-bold">{saiu ? `Fatura ${doc!.numero}` : doc?.estado === "emitido" ? "No TOConline" : "Fatura do TOConline"}</p><p className="break-words text-sm text-muted-foreground">{s?.texto ?? "Esta cobrança ainda não tem fatura."}</p></div>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {pode ? <BotaoSecundario type="button" onClick={emitir} className="max-sm:w-full"><Receipt className="h-4 w-4" aria-hidden="true" />{doc?.estado === "erro" ? "Tentar outra vez" : "Emitir a fatura"}</BotaoSecundario> : null}
        {doc?.estado === "a_emitir" && toc?.pode ? <BotaoSecundario type="button" onClick={resolver} className="max-sm:w-full">Já fui ver</BotaoSecundario> : null}
        {porConfirmar(doc) && toc?.pode ? <BotaoSecundario type="button" onClick={resolver} className="max-sm:w-full">Corrigir o número</BotaoSecundario> : null}
        {doc?.estado === "emitido" && doc.erp_id && doc.numero && toc?.pode ? <BotaoSecundario type="button" disabled={pdf.isPending} onClick={() => { erro(null); pdf.mutate({ id: c.id, numero: doc.numero! }, { onError: (x) => erro(mensagemErro(x)) }); }} className="max-sm:w-full">{pdf.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileDown className="h-4 w-4" aria-hidden="true" />}{pdf.isPending ? "A ir buscar…" : "Guardar o PDF"}</BotaoSecundario> : null}
      </div>
    </section>
  );
}

export interface Duvida { texto: string; /** Já se escreveu um número, e está a corrigir-se. */ corrigir?: boolean; /** Saiu com este número e a Olyvia não o guardou. */ numero?: string }

export function JanelaEmitirFatura({ cobranca: c, nome, fechar, voltar, duvida }: { cobranca: Cobranca; nome: string; fechar: () => void; voltar: () => void; duvida: (d: Duvida) => void }) {
  const q = useDadosFatura(c.id), testar = useTestarFatura(), emitir = useEmitirFatura(), [erro, setErro] = useState<string | null>(null), [confirmar, setConfirmar] = useState(false);
  const d = q.data, total = Number(d?.total ?? c.total), t = testar.data, taxa = Number(d?.iva_taxa ?? 0);
  // o mais certo é o que se vê aqui: se mudar enquanto a janela está aberta, volta-se a confirmar (o servidor também confere o total)
  function submeter() {
    setErro(null);
    if (!d || d.falta) return;
    if (!confirmar) return setConfirmar(true);
    emitir.mutate({ id: c.id, total }, { onSuccess: voltar, onError: (x) => {
      const texto = mensagemErro(x);
      if (x instanceof ErroToconline && (x.codigo === "duvida" || x.codigo === "saiu")) return duvida({ texto, numero: x.numero });
      setConfirmar(false); setErro(texto); void q.refetch();
    } });
  }
  if (confirmar && d) {
    return (
      <JanelaForm titulo={`Emitir a fatura de ${dinheiro(total)}?`} etiqueta={nome} descricao="Fica certificada no TOConline e não se apaga. Para a corrigir, só com uma nota de crédito." erro={erro} aGravar={emitir.isPending} aoSubmeter={submeter} fechar={() => { if (!emitir.isPending) fechar(); }} voltar={() => setConfirmar(false)} gravarRotulo="Sim, emitir">
        <div className={cn("rounded-3xl px-5 py-4 text-center", TOM.azul)}><p className="break-words text-lg font-bold">{d.cliente.nome}</p><p className="text-sm font-semibold tabular-nums">NIF {d.cliente.nif}</p><p className="mt-2 text-4xl font-bold tabular-nums">{dinheiro(total)}</p></div>
        {emitir.isPending ? <p role="status" className="px-1 text-sm font-semibold">A emitir. Não feches esta janela.</p> : null}
      </JanelaForm>
    );
  }
  return (
    <JanelaForm titulo="Emitir a fatura" etiqueta={nome} descricao={`Sai em nome da ${EMPRESA_TOC}.`} erro={erro} aGravar={testar.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar} semGravar={!d || !!d.falta} gravarRotulo="Continuar">
      {q.error ? <p role="alert" className="text-sm font-semibold text-destructive">{mensagemErro(q.error)}</p> : !d ? <Carregando texto="A preparar a fatura…" /> : (
        <>
          {d.falta ? <div className={cn("space-y-3 rounded-3xl px-5 py-4", TOM.aviso)}><p className="font-semibold">{d.falta}</p><Link to={`/bmg/clientes/${d.cliente_id}`} className="inline-flex min-h-11 items-center rounded-full bg-card px-5 text-[15px] font-bold text-foreground">Abrir a ficha do cliente</Link></div> : null}
          <Dados linhas={[
            { rotulo: "Cliente", valor: d.cliente.nome }, { rotulo: "NIF", valor: d.cliente.nif }, { rotulo: "Morada", valor: d.cliente.morada }, { rotulo: "Paga até", valor: diaMes(d.vencimento) },
            { rotulo: "O que diz a fatura", valor: d.linha }, { rotulo: "Valor sem IVA", valor: dinheiro(Number(d.valor)) },
          ]} />
          <p className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground"><span className="text-sm font-semibold">Total {taxa ? `com IVA a ${taxa}%` : "sem IVA"}</span><span className="text-3xl font-bold tabular-nums">{dinheiro(total)}</span></p>
          {d.falta ? null : (
            <div className="space-y-2">
              <BotaoSecundario type="button" disabled={testar.isPending} onClick={() => { setErro(null); testar.mutate(c.id, { onError: (x) => setErro(mensagemErro(x)) }); }} className="max-sm:w-full">{testar.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FlaskConical className="h-4 w-4" aria-hidden="true" />}{testar.isPending ? "A testar…" : "Testar sem emitir"}</BotaoSecundario>
              {t ? (
                <div role="status" className={cn("space-y-1 rounded-3xl px-4 py-3 text-sm", TOM[t.bate && t.apagado ? "ok" : "alerta"])}>
                  <p className="font-bold">{t.bate ? `O TOConline fez a mesma conta: ${dinheiro(t.total)}.` : `O TOConline fez ${dinheiro(t.total)} e aqui estão ${dinheiro(t.esperado)}. Não emitas antes de perceber porquê.`}</p>
                  <p>{t.apagado ? "Foi só um rascunho e já se apagou. Não saiu nenhuma fatura." : `Não saiu nenhuma fatura, mas o rascunho ${t.rascunho} ficou por apagar. Apaga-o no TOConline.`}</p>
                  {t.clienteExiste === false ? <p>Este cliente ainda não tem ficha no TOConline. Pode ter ficado criada com este teste.</p> : null}
                </div>
              ) : <p className="px-1 text-sm text-muted-foreground">O teste cria um rascunho no TOConline, confere o total e apaga-o. Se o cliente ainda não existir lá, a ficha dele pode ficar criada.</p>}
            </div>
          )}
        </>
      )}
    </JanelaForm>
  );
}

/** Não se sabe se a fatura saiu, ou saiu e não ficou guardada: só quem for ver ao TOConline o pode dizer. */
export function JanelaDuvidaFatura({ cobranca: c, nome, duvida, fechar, voltar }: { cobranca: Cobranca; nome: string; duvida: Duvida | null; fechar: () => void; voltar: () => void }) {
  const resolver = useDestrancarFatura(), [saiu, setSaiu] = useState<"sim" | "nao">("sim"), [numero, setNumero] = useState(duvida?.numero ?? ""), [erro, setErro] = useState<string | null>(null), certa = !!duvida?.numero && !duvida.corrigir;
  function submeter() {
    if (saiu === "sim" && !numero.trim()) return setErro("Escreve o número que está na fatura.");
    setErro(null);
    resolver.mutate({ id: c.id, numero: saiu === "sim" ? numero.trim() : null }, { onSuccess: voltar, onError: (x) => setErro(mensagemErro(x)) });
  }
  return (
    <JanelaForm titulo={duvida?.corrigir ? "Corrigir o número da fatura" : certa ? "A fatura saiu" : "A fatura chegou a sair?"} etiqueta={nome} descricao={duvida?.texto ?? "O TOConline não respondeu a tempo. A Olyvia não emite outra enquanto não souberes."} erro={erro} aGravar={resolver.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar} gravarRotulo={saiu === "sim" ? "Guardar o número" : "Não saiu"}>
      <p className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>Entra no TOConline, abre as faturas de venda e procura uma de <strong className="whitespace-nowrap">{dinheiro(Number(c.total))}</strong> para <strong>{nome}</strong>.{duvida?.corrigir ? null : " Só se pode responder dois minutos depois do pedido. A Olyvia também a procura sozinha, de 10 em 10 minutos."}</p>
      {certa ? null : <Pastilhas rotulo="A fatura saiu?" valor={saiu} aoMudar={(x) => { setSaiu(x); setErro(null); }} opcoes={[{ id: "sim", nome: "Está lá" }, { id: "nao", nome: "Não está lá" }]} />}
      {saiu === "sim" ? <Campo id="df-numero" rotulo="Número da fatura"><Input id="df-numero" maxLength={80} value={numero} onChange={(x) => setNumero(x.target.value)} placeholder="Ex.: FT 2026/15" className="h-11" /></Campo> : <p className="px-1 text-[15px]">Confirma bem. Se estiver lá e disseres que não, o cliente pode ficar com duas faturas.</p>}
    </JanelaForm>
  );
}
