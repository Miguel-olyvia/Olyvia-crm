// As listas de passos: a admissão, o acolhimento e a saída.
import { useState } from "react";
import { Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { cn } from "@/lib/utils";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useAcoesRh, useDaPessoa } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, JanelaTexto, Seccao, Visto } from "../pecasRh";
import { prazoEmPalavras } from "../regrasAvisos";
import { textoCartao, textoConsulta, textoResponsavel, type TextoPronto } from "../textosProntos";
import { ENTRADA_CAMPO, ESCOLHA, type PessoaProcessos } from "./contexto";

type Processo = "admissao" | "acolhimento" | "saida";
export interface Tarefa { id: string; processo: Processo; chave: string; titulo: string; ajuda: string | null; prazo: string | null; ordem: number; estado: "por_fazer" | "feita" | "dispensada"; vinculo_id: string | null }
const NOME: Record<Processo, string> = { admissao: "Antes de começar", acolhimento: "Primeiros dias", saida: "Saída" };

export function Listas({ p, quais }: { p: PessoaProcessos; quais: readonly Processo[] }) {
  const { estado, dados, reler } = useDaPessoa<Tarefa>("pessoas_tarefas_rh", "id, processo, chave, titulo, ajuda, prazo, ordem, estado, vinculo_id", p.id, "ordem", true);
  const { mudar, criar, chamar } = useAcoesRh();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [novo, setNovo] = useState<{ processo: Processo; titulo: string; prazo: string } | null>(null);
  const [texto, setTexto] = useState<{ t: TextoPronto; tarefa: Tarefa } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const podeEditar = p.pode("hr.pessoas.vinculos.edit");
  const hoje = hojeEmLisboa();
  // Quem voltou a entrar tem uma lista por contrato: mostra-se a do contrato em vigor, ou a que houver.
  const doContrato = dados.filter((t) => quais.includes(t.processo) && (t.vinculo_id === null || !p.vinculo || t.vinculo_id === p.vinculo.id));

  const por = async (t: Tarefa, para: Tarefa["estado"]) => {
    setOcupada(t.id);
    await dizer(mudar("pessoas_tarefas_rh", t.id, { estado: para, feita_em: para === "por_fazer" ? null : new Date().toISOString() }), para === "feita" ? "Passo feito" : para === "dispensada" ? "Passo dispensado" : "Passo reaberto");
    setOcupada(null);
  };

  /** Os passos que se resolvem com um email a alguém de fora. */
  const textoDe = (t: Tarefa): TextoPronto | null => (t.chave === "cartao_refeicao" ? textoCartao(p.quem) : t.chave === "acesso" ? textoResponsavel(p.quem, p.vinculo?.data_inicio ?? null) : t.chave === "medicina" && t.processo === "admissao" ? textoConsulta(p.quem, "admissao", p.vinculo?.data_inicio ?? null) : null);

  if (estado !== "pronto") return <Seccao titulo="Passos"><AvisoDeLeitura estado={estado} reler={reler} /></Seccao>;
  return (
    <>
      {doContrato.length === 0 && quais.includes("admissao") ? (
        <Seccao titulo="Passos da entrada" texto="Cria a lista de passos e de documentos desta pessoa.">
          {podeEditar && p.vinculo ? <Button type="button" className={BOTAO} disabled={ocupada !== null} onClick={async () => { setOcupada("preparar"); await dizer(chamar("rpc_hr_admissao_preparar", { p_pessoa_id: p.id }), "Listas criadas"); setOcupada(null); }}>Criar as listas</Button>
            : <p className="text-sm text-muted-foreground">{p.vinculo ? "Ainda não há lista." : "Crie primeiro o contrato, no separador «Contratos»."}</p>}
        </Seccao>
      ) : null}
      {quais.map((q) => {
        const lista = doContrato.filter((t) => t.processo === q);
        if (lista.length === 0) return null;
        const feitos = lista.filter((t) => t.estado !== "por_fazer").length;
        return (
          <Seccao key={q} titulo={NOME[q]} texto={feitos === lista.length ? "Tudo feito." : `${feitos} de ${lista.length} passos feitos`}
            acoes={podeEditar ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setNovo({ processo: q, titulo: "", prazo: "" }); }}><Plus className="h-4 w-4" aria-hidden="true" />Passo</Button> : undefined}>
            <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${(feitos / lista.length) * 100}%` }} /></div>
            <ul className="space-y-1">
              {lista.map((t) => {
                const tarde = t.estado === "por_fazer" && t.prazo !== null && t.prazo < hoje;
                return (
                  <li key={t.id} className="flex items-start gap-3 py-1.5">
                    <Visto feito={t.estado !== "por_fazer"} rotulo={t.titulo} disabled={!podeEditar || ocupada !== null} onClick={() => void por(t, t.estado === "por_fazer" ? "feita" : "por_fazer")} />
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className={cn("text-[15px] font-semibold", t.estado !== "por_fazer" && "text-muted-foreground line-through decoration-1")}>{t.titulo}</p>
                      <p className="text-sm text-muted-foreground">
                        {t.estado === "dispensada" ? "Não se aplica" : t.estado === "feita" ? "Feito" : <><span className={cn(tarde && "font-semibold text-destructive")}>{prazoEmPalavras(t.prazo, hoje)}</span>{t.ajuda ? `. ${t.ajuda}` : ""}</>}
                      </p>
                    </div>
                    {podeEditar && t.estado === "por_fazer" && textoDe(t) ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => setTexto({ t: textoDe(t) as TextoPronto, tarefa: t })}><Mail className="h-4 w-4" aria-hidden="true" />Email</Button> : null}
                    {podeEditar && t.estado === "por_fazer" ? <Button type="button" variant="ghost" className="min-h-11 rounded-full px-3 text-muted-foreground" disabled={ocupada !== null} onClick={() => void por(t, "dispensada")}>Não se aplica</Button> : null}
                  </li>
                );
              })}
            </ul>
          </Seccao>
        );
      })}
      {texto ? <JanelaTexto texto={texto.t} fechar={() => setTexto(null)} enviado={{ rotulo: "Marcar como enviado", fazer: () => dizer(mudar("pessoas_tarefas_rh", texto.tarefa.id, { estado: "feita", feita_em: new Date().toISOString() }), "Passo feito") }} /> : null}
      {novo ? (
        <JanelaForm titulo="Novo passo" descricao={NOME[novo.processo]} erro={erro} aGravar={ocupada === "novo"} fechar={() => setNovo(null)}
          aoSubmeter={async () => {
            if (novo.titulo.trim().length < 2) return setErro("Escreva o passo.");
            setOcupada("novo");
            const r = await criar("pessoas_tarefas_rh", { pessoa_id: p.id, processo: novo.processo, chave: crypto.randomUUID(), titulo: novo.titulo.trim(), prazo: novo.prazo || null, ordem: 999, vinculo_id: p.vinculo?.id ?? null });
            setOcupada(null);
            if (r.erro) setErro(r.erro);
            else setNovo(null);
          }}>
          <Campo id="passo-titulo" rotulo="O que é preciso fazer"><Input id="passo-titulo" className={ENTRADA_CAMPO} maxLength={200} value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} /></Campo>
          <Campo id="passo-prazo" rotulo="Até quando (opcional)"><input id="passo-prazo" type="date" className={ESCOLHA} value={novo.prazo} onChange={(e) => setNovo({ ...novo, prazo: e.target.value })} /></Campo>
        </JanelaForm>
      ) : null}
    </>
  );
}
