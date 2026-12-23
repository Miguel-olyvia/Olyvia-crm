// O cliente tem a proposta (ou o contrato) há dias e não disse nada: liga-se ou manda-se uma mensagem já escrita, e volta a aparecer
// três dias úteis depois se ele continuar sem responder. O dia fica em `proximo_contacto`, o mesmo das chamadas.
import { useState } from "react";
import { mensagemErro, useGravarNegocio } from "@/hooks/bms/useBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import type { Negocio } from "@/lib/bms/tipos";
import { toast } from "@/hooks/use-toast";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoLigeiro } from "../pecas";
import { haDias } from "../regrasFluxo";
import { tituloDia } from "../tarefas/regrasTarefas";
import { MensagemPronta } from "./MensagemPronta";
import { diaUtilDaquiA, textoDoLembrete } from "./regrasPercurso";

export function JanelaLembrar({ negocio: n, situacao: s, fechar, outraLigacao }: { negocio: Negocio; situacao: SituacaoVenda; fechar: () => void; outraLigacao: () => void }) {
  const gravar = useGravarNegocio();
  const assinar = s.contrato === "por_assinar";
  const [texto, setTexto] = useState(() => textoDoLembrete(n.contacto_nome, assinar ? "assinar" : "responder"));
  const [erro, setErro] = useState<string | null>(null);
  function feito() {
    const volta = diaUtilDaquiA(hoje(), 3);
    setErro(null);
    gravar.mutate({ id: n.id, calado: true, dados: { proximo_contacto: volta } }, {
      onSuccess: () => { toast({ title: "Fica anotado", description: `Se não responder, volta a aparecer: ${tituloDia(volta, hoje()).toLowerCase()}.` }); fechar(); },
      onError: (e) => setErro(mensagemErro(e)),
    });
  }
  return (
    <JanelaForm
      titulo={assinar ? "Falta o cliente assinar" : "O cliente ainda não respondeu"} etiqueta={n.titulo}
      descricao={`${assinar ? "Aceitou" : "Tem a proposta"} ${haDias(s.desde, hoje())}. Uma palavra tua costuma chegar.`}
      figura={<Predio semente={n.id} humor="assim" className="h-14" />} erro={erro} aGravar={gravar.isPending} aoSubmeter={feito} fechar={fechar} gravarRotulo="Já lembrei"
      acaoExtra={<BotaoLigeiro type="button" onClick={outraLigacao}>Não tem a ligação?</BotaoLigeiro>}
    >
      <MensagemPronta nome={n.contacto_nome} telefone={n.contacto_telefone} email={n.contacto_email} assunto={n.titulo} texto={texto} mudar={setTexto} />
    </JanelaForm>
  );
}
