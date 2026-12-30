// «Juntar serviço», na ficha de quem já é cliente: onde é, o que é, e se é todos os meses ou uma só vez. O resto é o levantamento e o
// orçamento do Pipeline, abertos aqui mesmo.
import { useState } from "react";
import { Building2, CalendarSync, Check, Plus, Zap } from "lucide-react";
import { useGravarNegocio } from "@/hooks/bms/useBms";
import { SERVICOS, type Cliente, type Edificio, type Negocio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ASPETO_SERVICO, EscolhaCartoes, Etiqueta, TOM } from "../pecas";
import { EscolherQuem } from "../premios/EscolherQuem";
import { JanelaForm } from "./JanelaForm";
import { tituloDoServico } from "./regrasContratos";

const OPCOES = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));
/** Acima disto, procura-se o edifício pelo nome. */
const POUCOS = 6;

export function JanelaJuntarServico({ cliente, edificios, fechar, criado }: { cliente: Cliente; edificios: readonly Edificio[]; fechar: () => void; criado: (n: Negocio, unico: boolean) => void }) {
  const gravar = useGravarNegocio(), [servicos, setServicos] = useState<Servico[]>([]), [unico, setUnico] = useState(false), [erro, setErro] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(edificios.length === 1 ? edificios[0]!.id : null), edificio = edificios.find((e) => e.id === escolhido) ?? null;
  async function submeter() {
    const falta = edificios.length && !edificio ? "Escolhe o edifício." : !servicos.length ? "Escolhe pelo menos um serviço." : null;
    setErro(falta);
    if (falta) return;
    try {
      const n = await gravar.mutateAsync({ calado: true, dados: { titulo: tituloDoServico(servicos, edificio?.nome ?? cliente.nome), cliente_id: cliente.id, ...(edificio ? { edificio_id: edificio.id } : {}), servicos, fase: "orcamento", contacto_nome: cliente.contacto_nome, contacto_email: cliente.contacto_email, contacto_telefone: cliente.contacto_telefone } });
      criado(n, unico);
    } catch { /* o aviso do erro já apareceu */ }
  }
  const pilha = "bms-mola inline-flex min-h-12 max-w-full items-center gap-2 rounded-full px-5 text-left text-[15px] font-bold";
  return (
    <JanelaForm
      etiqueta={cliente.nome} titulo="Juntar serviço" fechar={fechar} aGravar={gravar.isPending} erro={erro} gravarRotulo="Continuar" aoSubmeter={submeter}
      figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.menta)}><Plus className="h-7 w-7" aria-hidden="true" /></span>}
    >
      {edificios.length > POUCOS ? (
        <EscolherQuem rotulo="Onde?" obrigatorio Icone={Building2} procurar="Nome do edifício" nada="Nenhum edifício com esse nome." pessoas={edificios.map((e) => ({ id: e.id, nome: e.nome, empresa: e.morada ?? "" }))} valor={escolhido} aoMudar={(id) => { setEscolhido(id); setErro(null); }} />
      ) : edificios.length > 1 ? (
        <div className="space-y-2">
          <Etiqueta className="pl-1 text-sm text-foreground">Onde?</Etiqueta>
          <div role="group" aria-label="Onde?" className="flex flex-wrap gap-2">
            {edificios.map((e) => { const sim = e.id === escolhido; return <button key={e.id} type="button" aria-pressed={sim} onClick={() => { setEscolhido(e.id); setErro(null); }} className={cn(pilha, sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] hover:bg-muted")}>{sim ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />}<span className="min-w-0 break-words py-2">{e.nome}</span></button>; })}
          </div>
        </div>
      ) : edificio ? <p className="flex items-center gap-2 pl-1 text-[15px] font-semibold"><Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 break-words">{edificio.nome}</span></p> : null}
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">O que é preciso?</Etiqueta>
        <EscolhaCartoes rotulo="O que é preciso?" opcoes={OPCOES} escolhido={(s: Servico) => servicos.includes(s)} aoTocar={(s) => { setErro(null); setServicos((l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s])); }} />
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Quando se faz?</Etiqueta>
        <div role="group" aria-label="Quando se faz?" className="grid gap-2 sm:grid-cols-2">
          {([[false, "Todos os meses", "Paga-se por mês", CalendarSync], [true, "Uma só vez", "Um trabalho à parte", Zap]] as const).map(([v, nome, texto, Icone]) => (
            <button key={nome} type="button" aria-pressed={unico === v} onClick={() => setUnico(v)} className={cn("bms-mola flex min-h-16 items-center gap-3 rounded-3xl px-4 py-3 text-left", unico === v ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] hover:bg-muted")}>
              <Icone className="h-5 w-5 shrink-0" aria-hidden="true" /><span><span className="block font-bold">{nome}</span><span className={cn("block text-sm", unico !== v && "text-muted-foreground")}>{texto}</span></span>
            </button>
          ))}
        </div>
      </div>
    </JanelaForm>
  );
}
