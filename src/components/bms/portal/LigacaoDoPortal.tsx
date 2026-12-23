// Na ficha do cliente (equipa): dar ao cliente o portal só dele. A ligação abre todos os edifícios, alertas e documentos desse
// cliente, sem conta. Por segurança o código só se vê quando se cria; criar outra desliga a anterior.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Eye, Mail, MessageCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useCriarPortal, useDesligarPortal, useLigacaoDoPortal } from "@/hooks/bms/useLigacaoPortalBms";
import type { Cliente } from "@/lib/bms/tipos";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Carregando } from "../pecas";
import { Predio } from "../Predio";
import { ligacaoDoPortal, telefoneLimpo } from "../percurso/regrasPercurso";
import { diaLisboa } from "../tarefas/regrasTarefas";

/** A ligação acabada de criar, pronta a copiar ou a enviar. Quem envia é a pessoa: aqui só se abre a mensagem já escrita. */
export function PartilharLigacao({ url, texto, assunto, telefone, email, quem }: { url: string; texto: string; assunto: string; telefone: string | null; email: string | null; /** O que pode fazer quem tiver a ligação. */ quem?: string }) {
  const [copiado, setCopiado] = useState<"sim" | "nao" | null>(null), tel = telefoneLimpo(telefone);
  const copiar = async () => { try { await navigator.clipboard.writeText(url); setCopiado("sim"); } catch { setCopiado("nao"); } };
  return (
    <div className={`${CARTAO} ph-no-capture bms-entra space-y-3 p-5`}>
      <Input aria-label="Ligação do portal" readOnly value={url} onFocus={(e) => e.target.select()} className="h-11" />
      <div className="grid gap-2 sm:grid-cols-3">
        <BotaoSecundario type="button" onClick={() => void copiar()}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === "sim" ? "Copiada" : copiado === "nao" ? "Copia à mão" : "Copiar"}</BotaoSecundario>
        <BotaoSecundario asChild><a href={`https://wa.me/${tel ? tel.slice(1) : ""}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</a></BotaoSecundario>
        <BotaoSecundario asChild><a href={`mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(texto)}`}><Mail className="h-4 w-4" aria-hidden="true" />Email</a></BotaoSecundario>
      </div>
      <p className="text-sm text-muted-foreground">Guarda-a ou envia-a já: por segurança, não volta a aparecer aqui. {quem ?? "Quem a tiver vê os dados deste cliente."}</p>
    </div>
  );
}

export function LigacaoDoPortal({ cliente: c, fechar }: { cliente: Cliente; fechar: () => void }) {
  const atual = useLigacaoDoPortal(c.id), criar = useCriarPortal(), desligar = useDesligarPortal();
  const [url, setUrl] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), [certo, setCerto] = useState(false);
  const viva = atual.data?.ligacao ?? null, primeiro = c.contacto_nome?.trim().split(/\s+/)[0];
  const texto = url ? `Olá${primeiro ? ` ${primeiro}` : ""}, este é o seu portal da BMG Services. Tem lá os seus edifícios em 3D, os alertas e os documentos: ${url}` : "";
  const falha = (e: unknown) => setErro(mensagemErro(e));
  const gerar = () => { setErro(null); criar.mutate(c.id, { onSuccess: (codigo) => { setUrl(ligacaoDoPortal(window.location.origin, codigo)); setCerto(false); }, onError: falha }); };
  return (
    <JanelaForm titulo="O portal do cliente" etiqueta={c.nome} descricao="Os edifícios em 3D, os alertas, os documentos e os pedidos deste cliente. Abre no telemóvel, sem conta e sem palavra-passe."
      figura={<Predio semente={c.id} humor="feliz" className="h-14" />} semGravar erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar}>
      {atual.isLoading ? <Carregando /> : atual.data?.semSql ? (
        <p className={`${CARTAO} p-5 text-sm`}>Esta base ainda não tem o portal do cliente. Falta correr o «BMG 5».</p>
      ) : url ? (
        <PartilharLigacao url={url} texto={texto} assunto="O seu portal da BMG Services" telefone={c.contacto_telefone} email={c.contacto_email} />
      ) : (
        <div className={`${CARTAO} space-y-3 p-5`}>
          {atual.error ? <p role="alert" className="text-sm text-destructive">{mensagemErro(atual.error)}</p> : null}
          {viva ? <p className="text-sm">O cliente tem uma ligação criada a {dataPorExtenso(diaLisboa(viva.created_at))}. {viva.ultima_visita_em ? `Entrou pela última vez a ${dataPorExtenso(diaLisboa(viva.ultima_visita_em))}.` : "Ainda não entrou."}</p> : null}
          <BotaoPrincipal type="button" onClick={gerar} disabled={criar.isPending || !!atual.error} className="w-full">{criar.isPending ? "A criar…" : viva ? "Criar uma ligação nova" : "Dar o portal ao cliente"}</BotaoPrincipal>
          {viva ? <p className="text-sm text-muted-foreground">Criar outra faz a antiga deixar de abrir.</p> : null}
          {viva ? certo
            ? <BotaoSecundario type="button" className="w-full text-destructive" disabled={desligar.isPending} onClick={() => desligar.mutate(c.id, { onSuccess: () => setCerto(false), onError: falha })}>{desligar.isPending ? "A desligar…" : "Sim, desligar já"}</BotaoSecundario>
            : <BotaoLigeiro type="button" className="w-full" onClick={() => setCerto(true)}>Desligar o portal deste cliente</BotaoLigeiro> : null}
        </div>
      )}
      <BotaoLigeiro asChild className="w-full"><Link to={`/bmg/portal/${c.id}`}><Eye className="h-4 w-4" aria-hidden="true" />Ver como o cliente</Link></BotaoLigeiro>
    </JanelaForm>
  );
}
