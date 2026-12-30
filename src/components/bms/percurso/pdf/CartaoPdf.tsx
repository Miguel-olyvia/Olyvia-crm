// «Proposta em PDF»: acertam-se os dados do cliente e descarrega-se. O gerador só se carrega aqui, quando se pede.
import { useId, useState } from "react";
import { ChevronDown, FileDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useCliente, useGravarCliente } from "@/hooks/bms/useBms";
import { lerReferencia, usePropostaEnviada } from "@/hooks/bms/usePdfBms";
import type { Cliente, Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Campo, TOM } from "../../pecas";
import { diaLisboa } from "../../tarefas/regrasTarefas";
import { ultimoDia } from "../orcamento/unico";
import { eUnica } from "../regrasPercurso";
import { nomeDoFicheiro, paraFicha, type ClientePdf, type PropostaPdf } from "./regrasPdf";

/** Quem recebe: a ficha do cliente e, no que faltar, o contacto da lead. */
// eslint-disable-next-line react-refresh/only-export-components
export const clientePdf = (nome: string, c: Pick<Cliente, "nif" | "morada_faturacao" | "contacto_nome" | "contacto_telefone" | "contacto_email"> | null | undefined, n: Pick<Negocio, "contacto_nome" | "contacto_telefone" | "contacto_email">): ClientePdf =>
  ({ nome, contacto: c?.contacto_nome || n.contacto_nome, nif: c?.nif, morada: c?.morada_faturacao, telefone: c?.contacto_telefone || n.contacto_telefone, email: c?.contacto_email || n.contacto_email });

function guardarFicheiro(b: Blob, nome: string) {
  const url = URL.createObjectURL(b), a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** `referencia`: a da proposta já enviada. Sem ela, pede-se à base a deste negócio no momento de descarregar. `falta`: o que ainda não deixa esta proposta sair. */
export function CartaoPdf({ negocioId, proposta, referencia, falta, guardarCliente, naFicha }: { /** Fica com os dados que se escreveram. */ guardarCliente: (c: ClientePdf) => Promise<unknown>; /** Já há ficha deste cliente. */ naFicha: boolean; negocioId: string; proposta: Omit<PropostaPdf, "referencia">; referencia?: string | null; falta?: string | null }) {
  const [ref, setRef] = useState(referencia ?? null), [estado, setEstado] = useState<"" | "a_fazer" | "minuta" | "feito">(""), [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState<ClientePdf | null>(null), cliente = novo ?? proposta.cliente;
  async function descarregar() {
    setErro(null); setEstado("a_fazer");
    try {
      const [{ fazerPdf }, r] = await Promise.all([import("./FolhaPdf"), referencia ?? lerReferencia(negocioId)]);
      const p: PropostaPdf = { ...proposta, cliente, referencia: r };
      guardarFicheiro(await fazerPdf(p), nomeDoFicheiro(p));
      setRef(r); setEstado(r ? "feito" : "minuta");
    } catch (e) { setErro(`Não foi possível fazer o PDF. ${mensagemErro(e)}`); setEstado(""); }
  }
  return (
    <section aria-label="Proposta em PDF" className={cn(CARTAO, "space-y-4 p-5")}>
      <div className="flex items-center gap-3">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM.azul)}><FileDown className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0"><h3 className="text-lg font-bold leading-tight">Proposta em PDF</h3><p className="text-sm text-muted-foreground">{ref ? `Referência ${ref}` : "A referência é dada quando descarregas."}</p></div>
      </div>
      <DadosDoCliente c={cliente} mudar={setNovo} mudou={!!novo} naFicha={naFicha} guardar={async () => { await guardarCliente(cliente); setNovo(null); }} />
      {falta ? <p className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.aviso)}>{falta}</p> : null}
      {erro ? <p role="alert" className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.alerta)}>{erro}</p> : null}
      <BotaoPrincipal type="button" className="w-full" disabled={estado === "a_fazer" || !!falta} onClick={() => void descarregar()}><FileDown className="h-4 w-4" aria-hidden="true" />{estado === "a_fazer" ? "A fazer o PDF…" : "Descarregar PDF"}</BotaoPrincipal>
      <p role="status" className="text-center text-sm text-muted-foreground empty:hidden">{estado === "feito" ? "Descarregado." : estado === "minuta" ? "Saiu como minuta: falta correr o SQL «BMG 65» para ter referência." : ""}</p>
    </section>
  );
}

const CAMPOS = [["contacto", "Pessoa de contacto", "text"], ["nif", "NIF", "text"], ["telefone", "Telefone", "tel"], ["email", "Email", "email"]] as const;
function DadosDoCliente({ c, mudar, mudou, naFicha, guardar }: { c: ClientePdf; mudar: (c: ClientePdf) => void; mudou: boolean; naFicha: boolean; guardar: () => Promise<void> }) {
  const id = useId(), [aberto, setAberto] = useState(false), [aGravar, setAGravar] = useState(false), [erro, setErro] = useState<string | null>(null), [feito, setFeito] = useState(false), semNome = !c.nome.trim();
  const escrever = (d: Partial<ClientePdf>) => { setErro(null); setFeito(false); mudar({ ...c, ...d }); };
  const faltam = [["a morada", c.morada], ["o NIF", c.nif]].filter(([, v]) => !v?.trim()).map(([n]) => n);
  return (
    <div className="rounded-3xl bg-[hsl(var(--cartao-dentro))]">
      <button type="button" aria-expanded={aberto} aria-controls={id} onClick={() => setAberto(!aberto)} className="flex min-h-14 w-full items-center gap-3 rounded-3xl px-5 py-3 text-left">
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Dados do cliente</span><span className="block break-words text-sm text-muted-foreground">{c.nome || "Sem nome"}{faltam.length ? `. Falta ${faltam.join(" e ")}` : ""}</span></span>
        <span className="shrink-0 text-sm font-bold text-primary">{aberto ? "Fechar" : "Alterar"}</span><ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300", aberto && "rotate-180")} aria-hidden="true" />
      </button>
      {aberto ? (
        <div id={id} className="bms-entra space-y-4 px-5 pb-5">
          <Campo id={`${id}n`} rotulo="Nome"><Input id={`${id}n`} value={c.nome} maxLength={200} onChange={(e) => escrever({ nome: e.target.value })} className="h-11 bg-card" /></Campo>
          <Campo id={`${id}m`} rotulo="Morada"><Textarea id={`${id}m`} rows={2} value={c.morada ?? ""} maxLength={400} onChange={(e) => escrever({ morada: e.target.value })} className="bg-card" /></Campo>
          <div className="grid gap-4 sm:grid-cols-2">{CAMPOS.map(([k, nome, tipo]) => <Campo key={k} id={id + k} rotulo={nome}><Input id={id + k} type={tipo} inputMode={k === "nif" ? "numeric" : undefined} maxLength={k === "telefone" ? 40 : k === "nif" ? 20 : 200} value={c[k] ?? ""} onChange={(e) => escrever({ [k]: e.target.value })} className="h-11 bg-card" /></Campo>)}</div>
          {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <BotaoSecundario type="button" disabled={!mudou || semNome || aGravar} onClick={() => { setAGravar(true); setErro(null); guardar().then(() => setFeito(true), (e) => setErro(`Não foi possível guardar. ${mensagemErro(e)}`)).finally(() => setAGravar(false)); }}>{aGravar ? "A guardar…" : "Guardar os dados"}</BotaoSecundario>
            <p role="status" className="min-w-0 flex-1 text-sm text-muted-foreground">{semNome ? "Escreve o nome do cliente." : feito ? "Guardado." : naFicha ? "Ficam na ficha do cliente. O PDF já sai com o que escreveres." : "Ficam neste orçamento, e passam para a ficha quando enviares."}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** O PDF de uma proposta que já seguiu, tal como seguiu. */
export function PdfDaEnviada({ negocio: n, propostaId }: { negocio: Negocio; propostaId: string }) {
  const q = usePropostaEnviada(propostaId), c = useCliente(q.data?.cliente_id), gravar = useGravarCliente(), p = q.data;
  if (q.isLoading || c.isLoading) return null;
  if (q.error || c.error || !p) return <p role="alert" className={cn("rounded-3xl px-5 py-3 text-sm font-semibold", TOM.alerta)}>Não foi possível ler a proposta para o PDF. {mensagemErro(q.error ?? c.error)}</p>;
  const uma = eUnica(p.periodicidade);
  return (
    <CartaoPdf
      negocioId={n.id} referencia={p.referencia ?? null} naFicha guardarCliente={(x) => gravar.mutateAsync({ id: p.cliente_id, dados: paraFicha(x) })}
      proposta={{
        data: diaLisboa(p.created_at), titulo: p.titulo, cliente: clientePdf(c.data?.nome ?? n.titulo, c.data, n), edificio: null, linhas: p.linhas, documento: p.documento, mensagem: p.mensagem, condicoes: p.condicoes,
        valor: { valor_mes: Number(p.valor_mes), meses: p.meses, iva_taxa: Number(p.iva_taxa), periodicidade: p.periodicidade, duracao_meses: p.duracao_meses, data_inicio: p.data_inicio, validade: p.validade, data_fim: uma && p.trabalho ? ultimoDia({ dia: p.data_inicio, fds: p.trabalho.fds, equipas: p.trabalho.equipas }) : null },
      }}
    />
  );
}
