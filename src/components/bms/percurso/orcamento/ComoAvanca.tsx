// O fim do orçamento de quem já é cliente: vai para o portal, como sempre, ou já está combinado e começa a contar.
import { Handshake, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useGravarTrouxe, useTrouxe } from "@/hooks/bms/useTrouxeBms";
import { cn } from "@/lib/utils";
import { Campo } from "../../pecas";
import { EscolherQuem } from "../../premios/EscolherQuem";
import { dataPorExtenso } from "../../contratos/regrasContratos";

export function ComoAvanca({ negocioId, combinado, mudar, quem, escrever, contacto, inicio, unico, ajuste, podeCombinar }: {
  negocioId: string; combinado: boolean; mudar: (v: boolean) => void; /** Quem, do lado do cliente, disse que sim. */ quem: string; escrever: (v: string) => void; contacto: string | null; inicio: string; unico: boolean; /** Muda uma avença que já existe. */ ajuste: boolean; /** A base já sabe guardar um serviço combinado. */ podeCombinar: boolean;
}) {
  const trouxe = useTrouxe(), gravar = useGravarTrouxe(), escrita = trouxe.data?.escritas.find((e) => e.negocio_id === negocioId);
  const valor = gravar.isPending ? gravar.variables!.quem : escrita?.quem_id ?? null;
  return (
    <section aria-label="Como avança" className="space-y-4">
      {podeCombinar ? <>
        <h3 className="text-center text-2xl font-bold leading-tight">Como avança?</h3>
        <div role="group" aria-label="Como avança" className="grid gap-3 sm:grid-cols-2">
          {([[false, "Enviar para o portal", "O cliente lê, aceita e assina.", Send], [true, "Já está combinado", "Começa sem assinatura no portal.", Handshake]] as const).map(([v, nome, texto, Icone]) => (
            <button key={nome} type="button" aria-pressed={combinado === v} onClick={() => mudar(v)} className={cn("bms-mola flex min-h-20 items-center gap-4 rounded-[1.75rem] px-5 py-4 text-left", combinado === v ? "bg-primary text-primary-foreground" : "bg-card shadow-cartao")}>
              <Icone className="h-6 w-6 shrink-0" aria-hidden="true" /><span><span className="block text-lg font-bold leading-tight">{nome}</span><span className={cn("block text-sm", combinado !== v && "text-muted-foreground")}>{texto}</span></span>
            </button>
          ))}
        </div>
      </> : null}
      {combinado ? (
        <div className="bms-entra space-y-4 rounded-[1.75rem] bg-card p-5 shadow-cartao">
          <Campo id="ca-quem" rotulo="Quem disse que sim, do lado do cliente?"><Input id="ca-quem" autoComplete="off" maxLength={200} value={quem} onChange={(e) => escrever(e.target.value)} className="h-12" /></Campo>
          {contacto && quem.trim() !== contacto ? <button type="button" onClick={() => escrever(contacto)} className="bms-mola min-h-11 rounded-full bg-[hsl(var(--cartao-dentro))] px-5 text-sm font-bold hover:bg-muted">Foi {contacto}</button> : null}
          <ul className="list-disc space-y-1 pl-5 text-[15px] marker:text-primary">
            <li>{unico ? <>O trabalho fica marcado para {dataPorExtenso(inicio)}.</> : <>Conta a partir de {dataPorExtenso(inicio)}.</>}</li>
            {ajuste ? <li>O contrato de agora acaba na véspera, e as rotinas passam para o novo.</li> : null}
            <li>O pagamento aparece em «Cobranças».</li>
          </ul>
        </div>
      ) : null}
      {trouxe.data ? <div className="rounded-[1.75rem] bg-card p-5 shadow-cartao"><EscolherQuem rotulo="Quem conseguiu isto" ajuda={ajuste ? "Conta para os prémios, só pelo que se paga a mais." : "Conta para os prémios."} pessoas={trouxe.data.pessoas} valor={valor} nomeGravado={escrita?.quem} aoMudar={(q) => gravar.mutate({ negocio: negocioId, quem: q })} /></div> : null}
    </section>
  );
}
