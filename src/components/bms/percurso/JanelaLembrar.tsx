// O cliente tem a proposta (ou o contrato) há dias e não disse nada: liga-se ou manda-se uma mensagem já escrita, e volta a aparecer
// três dias úteis depois se ele continuar sem responder. O dia fica em `proximo_contacto`, o mesmo das chamadas.
import { useState } from "react";
import { Copy, Mail, MessageCircle, Phone } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useGravarNegocio } from "@/hooks/bms/useBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import type { Negocio } from "@/lib/bms/tipos";
import { toast } from "@/hooks/use-toast";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoSecundario, Campo } from "../pecas";
import { haDias } from "../regrasFluxo";
import { tituloDia } from "../tarefas/regrasTarefas";
import { diaUtilDaquiA, telefoneLimpo, textoDoLembrete } from "./regrasPercurso";

export function JanelaLembrar({ negocio: n, situacao: s, fechar, outraLigacao }: { negocio: Negocio; situacao: SituacaoVenda; fechar: () => void; outraLigacao: () => void }) {
  const gravar = useGravarNegocio();
  const assinar = s.contrato === "por_assinar";
  const [texto, setTexto] = useState(() => textoDoLembrete(n.contacto_nome, assinar ? "assinar" : "responder"));
  const [copiado, setCopiado] = useState<"sim" | "nao" | null>(null), [erro, setErro] = useState<string | null>(null);
  const tel = telefoneLimpo(n.contacto_telefone), mensagem = encodeURIComponent(texto);
  function feito() {
    const volta = diaUtilDaquiA(hoje(), 3);
    setErro(null);
    gravar.mutate({ id: n.id, calado: true, dados: { proximo_contacto: volta } }, {
      onSuccess: () => { toast({ title: "Fica anotado", description: `Se não responder, volta a aparecer: ${tituloDia(volta, hoje()).toLowerCase()}.` }); fechar(); },
      onError: (e) => setErro(mensagemErro(e)),
    });
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado("sim"); } catch { setCopiado("nao"); }
  }
  return (
    <JanelaForm
      titulo={assinar ? "Falta o cliente assinar" : "O cliente ainda não respondeu"} etiqueta={n.titulo}
      descricao={`${assinar ? "Aceitou" : "Tem a proposta"} ${haDias(s.desde, hoje())}. Uma palavra tua costuma chegar.`}
      figura={<Predio semente={n.id} humor="assim" className="h-14" />} erro={erro} aGravar={gravar.isPending} aoSubmeter={feito} fechar={fechar} gravarRotulo="Já lembrei"
      acaoExtra={<BotaoLigeiro type="button" onClick={outraLigacao}>Não tem a ligação?</BotaoLigeiro>}
    >
      {tel ? <BotaoSecundario asChild className="h-14 w-full text-base"><a href={`tel:${tel}`}><Phone className="h-5 w-5" aria-hidden="true" />Ligar{n.contacto_nome ? ` a ${n.contacto_nome.trim().split(/\s+/)[0]}` : ""}</a></BotaoSecundario> : null}
      <Campo id="lb-texto" rotulo={tel ? "Ou uma mensagem" : "A mensagem"}>
        <Textarea id="lb-texto" value={texto} onChange={(e) => { setTexto(e.target.value); setCopiado(null); }} rows={5} />
      </Campo>
      <div className="grid gap-2 sm:grid-cols-3">
        <BotaoSecundario type="button" onClick={() => void copiar()}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === "sim" ? "Copiada" : copiado === "nao" ? "Copia à mão" : "Copiar"}</BotaoSecundario>
        <BotaoSecundario asChild><a href={`https://wa.me/${tel ? tel.slice(1) : ""}?text=${mensagem}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</a></BotaoSecundario>
        <BotaoSecundario asChild><a href={`mailto:${encodeURIComponent(n.contacto_email ?? "")}?subject=${encodeURIComponent(n.titulo)}&body=${mensagem}`}><Mail className="h-4 w-4" aria-hidden="true" />Email</a></BotaoSecundario>
      </div>
    </JanelaForm>
  );
}
