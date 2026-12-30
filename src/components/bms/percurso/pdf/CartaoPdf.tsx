// «Proposta em PDF»: escolhe-se em nome de que empresa sai e descarrega-se. O gerador só se carrega aqui, quando se pede.
import { useState } from "react";
import { FileDown } from "lucide-react";
import { mensagemErro, useCliente } from "@/hooks/bms/useBms";
import { lerReferencia, usePropostaEnviada } from "@/hooks/bms/usePdfBms";
import type { Cliente, Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, CARTAO, Pastilhas, TOM } from "../../pecas";
import { diaLisboa } from "../../tarefas/regrasTarefas";
import { ultimoDia } from "../orcamento/unico";
import { eUnica } from "../regrasPercurso";
import { EMISSORES, emissorDe, nomeDoFicheiro, type ClientePdf, type EmissorId, type PropostaPdf } from "./regrasPdf";

/** Quem recebe: a ficha do cliente e, no que faltar, o contacto da lead. */
// eslint-disable-next-line react-refresh/only-export-components
export const clientePdf = (nome: string, c: Pick<Cliente, "nif" | "morada_faturacao" | "contacto_telefone" | "contacto_email"> | null | undefined, n: Pick<Negocio, "contacto_telefone" | "contacto_email">): ClientePdf =>
  ({ nome, nif: c?.nif, morada: c?.morada_faturacao, telefone: c?.contacto_telefone || n.contacto_telefone, email: c?.contacto_email || n.contacto_email });

function guardarFicheiro(b: Blob, nome: string) {
  const url = URL.createObjectURL(b), a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** `referencia`: a da proposta já enviada. Sem ela, pede-se à base a deste negócio no momento de descarregar. `falta`: o que ainda não deixa esta proposta sair. */
export function CartaoPdf({ negocioId, proposta, referencia, falta }: { negocioId: string; proposta: Omit<PropostaPdf, "referencia">; referencia?: string | null; falta?: string | null }) {
  const [quem, setQuem] = useState<EmissorId | null>(null), [ref, setRef] = useState(referencia ?? null), [estado, setEstado] = useState<"" | "a_fazer" | "minuta" | "feito">(""), [erro, setErro] = useState<string | null>(null);
  const emissor = quem ?? emissorDe(proposta.linhas);
  async function descarregar() {
    setErro(null); setEstado("a_fazer");
    try {
      const [{ fazerPdf }, r] = await Promise.all([import("./FolhaPdf"), referencia ?? lerReferencia(negocioId)]);
      const p: PropostaPdf = { ...proposta, referencia: r };
      guardarFicheiro(await fazerPdf(p, emissor), nomeDoFicheiro(p));
      setRef(r); setEstado(r ? "feito" : "minuta");
    } catch (e) { setErro(`Não foi possível fazer o PDF. ${mensagemErro(e)}`); setEstado(""); }
  }
  return (
    <section aria-label="Proposta em PDF" className={cn(CARTAO, "space-y-4 p-5")}>
      <div className="flex items-center gap-3">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM.azul)}><FileDown className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0"><h3 className="text-lg font-bold leading-tight">Proposta em PDF</h3><p className="text-sm text-muted-foreground">{ref ? `Referência ${ref}` : "A referência é dada quando descarregas."}</p></div>
      </div>
      <div className="space-y-2"><p className="text-sm font-semibold">Em nome de</p><Pastilhas rotulo="Em nome de" valor={emissor} aoMudar={setQuem} opcoes={EMISSORES.map((e) => ({ id: e.id, nome: e.curto }))} className="w-full" /></div>
      {falta ? <p className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.aviso)}>{falta}</p> : null}
      {erro ? <p role="alert" className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.alerta)}>{erro}</p> : null}
      <BotaoPrincipal type="button" className="w-full" disabled={estado === "a_fazer" || !!falta} onClick={() => void descarregar()}><FileDown className="h-4 w-4" aria-hidden="true" />{estado === "a_fazer" ? "A fazer o PDF…" : "Descarregar PDF"}</BotaoPrincipal>
      <p role="status" className="text-center text-sm text-muted-foreground empty:hidden">{estado === "feito" ? "Descarregado." : estado === "minuta" ? "Saiu como minuta: falta correr o SQL «BMG 65» para ter referência." : ""}</p>
    </section>
  );
}

/** O PDF de uma proposta que já seguiu, tal como seguiu. */
export function PdfDaEnviada({ negocio: n, propostaId }: { negocio: Negocio; propostaId: string }) {
  const q = usePropostaEnviada(propostaId), c = useCliente(q.data?.cliente_id), p = q.data;
  if (q.isLoading || c.isLoading) return null;
  if (q.error || c.error || !p) return <p role="alert" className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.alerta)}>Não foi possível ler a proposta para o PDF. {mensagemErro(q.error ?? c.error)}</p>;
  const uma = eUnica(p.periodicidade);
  return (
    <CartaoPdf
      negocioId={n.id} referencia={p.referencia ?? null}
      proposta={{
        data: diaLisboa(p.created_at), titulo: p.titulo, cliente: clientePdf(c.data?.nome ?? n.titulo, c.data, n), edificio: null, linhas: p.linhas, documento: p.documento, mensagem: p.mensagem, condicoes: p.condicoes,
        valor: { valor_mes: Number(p.valor_mes), meses: p.meses, iva_taxa: Number(p.iva_taxa), periodicidade: p.periodicidade, duracao_meses: p.duracao_meses, data_inicio: p.data_inicio, validade: p.validade, data_fim: uma && p.trabalho ? ultimoDia({ dia: p.data_inicio, fds: p.trabalho.fds, equipas: p.trabalho.equipas }) : null },
      }}
    />
  );
}
