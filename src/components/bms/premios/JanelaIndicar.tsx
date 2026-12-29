// Indicar uma pessoa para a equipa ou um cliente novo: quem é e como se fala com ela. Mais nada.
import { useId, useState } from "react";
import { Building2, UserRound } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useIndicar } from "@/hooks/bms/usePremiosBms";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, Campo, EscolhaCartoes, TOM } from "../pecas";
import { dinheiro, faltaNaIndicacao, textoClienteRegra, totalPessoa, type NovaIndicacao, type RegrasPremios } from "./regrasPremios";

export function JanelaIndicar({ tipo, regras, experimentar, fechar, feito }: { tipo: "pessoa" | "cliente"; regras: RegrasPremios; experimentar?: (d: NovaIndicacao) => void; fechar: () => void; feito: () => void }) {
  const id = useId(), indicar = useIndicar(), pessoa = tipo === "pessoa";
  const [d, setD] = useState<NovaIndicacao>({ tipo, nome: "", empresa: "", telefone: "", email: "", servicos: [], nota: "", autorizou: false }), [tentou, setTentou] = useState(false);
  const mudar = (x: Partial<NovaIndicacao>) => setD((a) => ({ ...a, ...x })), falta = faltaNaIndicacao(d);
  return (
    <JanelaForm
      titulo={pessoa ? "Indicar uma pessoa" : "Indicar um cliente"} fechar={fechar} aGravar={indicar.isPending} erro={tentou ? falta : null} gravarRotulo="Indicar"
      descricao={pessoa ? `Se entrar e ficar um ano, ganhas ${dinheiro(totalPessoa(regras))}.` : regras.cliente_pct == null ? "Ganhas uma parte da mensalidade quando o serviço começar." : `Ganhas ${textoClienteRegra(regras)} quando o serviço começar.`}
      figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", pessoa ? TOM.lilas : TOM.azul)}>{pessoa ? <UserRound className="h-7 w-7" aria-hidden="true" /> : <Building2 className="h-7 w-7" aria-hidden="true" />}</span>}
      aoSubmeter={() => { setTentou(true); if (falta) return; if (experimentar) { experimentar(d); feito(); return; } return indicar.mutateAsync(d).then(feito, () => undefined); }}
    >
      {pessoa ? null : (
        <>
          <Campo id={`${id}e`} rotulo="Empresa ou edifício"><Input id={`${id}e`} value={d.empresa} maxLength={200} onChange={(e) => mudar({ empresa: e.target.value })} className="h-12" /></Campo>
          <div className="space-y-1.5"><p className="pl-1 text-sm font-semibold">De que precisa (se souberes)</p>
            <EscolhaCartoes<Servico> rotulo="Serviços" opcoes={SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }))} escolhido={(s) => d.servicos.includes(s)} aoTocar={(s) => mudar({ servicos: d.servicos.includes(s) ? d.servicos.filter((x) => x !== s) : [...d.servicos, s] })} />
          </div>
        </>
      )}
      <Campo id={`${id}n`} rotulo={pessoa ? "Nome" : "Com quem se fala"}><Input id={`${id}n`} value={d.nome} maxLength={200} autoComplete="off" onChange={(e) => mudar({ nome: e.target.value })} className="h-12" /></Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id={`${id}t`} rotulo="Telefone"><Input id={`${id}t`} type="tel" inputMode="tel" autoComplete="off" maxLength={40} value={d.telefone} onChange={(e) => mudar({ telefone: e.target.value })} className="h-12" /></Campo>
        <Campo id={`${id}m`} rotulo="Email"><Input id={`${id}m`} type="email" inputMode="email" autoComplete="off" maxLength={200} value={d.email} onChange={(e) => mudar({ email: e.target.value })} className="h-12" /></Campo>
      </div>
      <Campo id={`${id}o`} rotulo="Alguma coisa que ajude (opcional)"><Textarea id={`${id}o`} rows={3} maxLength={1000} value={d.nota} onChange={(e) => mudar({ nota: e.target.value })} /></Campo>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px] font-semibold">
        <Checkbox checked={d.autorizou} onCheckedChange={(v) => mudar({ autorizou: v === true })} className="h-6 w-6 shrink-0 rounded-lg" />
        Esta pessoa sabe que vos dei o contacto
      </label>
    </JanelaForm>
  );
}
