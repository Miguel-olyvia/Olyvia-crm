// Falar com um cliente a partir de uma janela: ligar, ou mandar a mensagem que já vem escrita (copiar, WhatsApp ou email).
import { useState } from "react";
import { Copy, Mail, MessageCircle, Phone } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { BotaoSecundario, Campo } from "../pecas";
import { telefoneLimpo } from "./regrasPercurso";

export function MensagemPronta({ nome, telefone, email, assunto, texto, mudar }: { nome: string | null; telefone: string | null; email: string | null; assunto: string; texto: string; mudar: (t: string) => void }) {
  const [copiado, setCopiado] = useState<"sim" | "nao" | null>(null);
  const tel = telefoneLimpo(telefone), mensagem = encodeURIComponent(texto);
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado("sim"); } catch { setCopiado("nao"); }
  }
  return (
    <>
      {tel ? <BotaoSecundario asChild className="h-14 w-full text-base"><a href={`tel:${tel}`}><Phone className="h-5 w-5" aria-hidden="true" />Ligar{nome ? ` a ${nome.trim().split(/\s+/)[0]}` : ""}</a></BotaoSecundario> : null}
      <Campo id="mp-texto" rotulo={tel ? "Ou uma mensagem" : "A mensagem"}>
        <Textarea id="mp-texto" value={texto} onChange={(e) => { mudar(e.target.value); setCopiado(null); }} rows={6} />
      </Campo>
      <div className="grid gap-2 sm:grid-cols-3">
        <BotaoSecundario type="button" onClick={() => void copiar()}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === "sim" ? "Copiada" : copiado === "nao" ? "Copia à mão" : "Copiar"}</BotaoSecundario>
        <BotaoSecundario asChild><a href={`https://wa.me/${tel ? tel.slice(1) : ""}?text=${mensagem}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</a></BotaoSecundario>
        <BotaoSecundario asChild><a href={`mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(assunto)}&body=${mensagem}`}><Mail className="h-4 w-4" aria-hidden="true" />Email</a></BotaoSecundario>
      </div>
    </>
  );
}
