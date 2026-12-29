// Escrever um contacto à mão, ver um da lista e mudar o limite de créditos do mês.
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useGravarFrio, useLimiteApollo, useTirarFrio, type Chegadas, type DadosFrio } from "@/hooks/bms/useColdCallsBms";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, BotaoSecundario, Campo } from "../pecas";
import { Contacto } from "./Contacto";
import type { EstadoFrios, Frio, ResultadoFrio } from "./regrasColdCalls";

const faltaNo = (d: DadosFrio, novo: boolean): string | null => (!d.nome.trim() ? "Falta o nome." : novo && !d.telefone.trim() ? "Falta o telefone." : d.telefone.trim() && d.telefone.replace(/\D/g, "").length < 9 ? "O telefone não parece certo." : d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()) ? "O email não parece certo." : null);
export function JanelaEditarFrio({ frio, fechar, voltar }: { frio: Frio | null; fechar: () => void; voltar?: () => void }) {
  const id = useId(), gravar = useGravarFrio(), tirar = useTirarFrio(), [tentou, setTentou] = useState(false), [certeza, setCerteza] = useState(false);
  const [d, setD] = useState<DadosFrio>({ nome: frio?.nome ?? "", empresa: frio?.empresa ?? "", cargo: frio?.cargo ?? "", telefone: frio?.telefone ?? "", email: frio?.email ?? "", notas: frio?.notas ?? "" }), falta = faltaNo(d, !frio);
  const campo = (k: keyof DadosFrio, rotulo: string, tipo = "text") => <Campo id={id + k} rotulo={rotulo}><Input id={id + k} type={tipo} autoComplete="off" maxLength={k === "telefone" ? 40 : 200} value={d[k]} onChange={(e) => setD((a) => ({ ...a, [k]: e.target.value }))} className="h-12" /></Campo>;
  if (frio && certeza) return <JanelaForm titulo={frio.nome} fechar={fechar} voltar={() => setCerteza(false)} erro={null} aGravar={tirar.isPending} gravarRotulo="Tirar da lista" aoSubmeter={() => tirar.mutateAsync({ id: frio.id }).then(fechar, () => undefined)}><p className="text-[15px]">Sai da lista. Se a pessoa pediu para não ser contactada, volta atrás e regista «Não voltar a ligar».</p></JanelaForm>;
  return (
    <JanelaForm titulo={frio ? "Corrigir o contacto" : "Novo contacto"} fechar={fechar} voltar={voltar} aGravar={gravar.isPending} erro={tentou ? falta : null} acaoExtra={frio ? <BotaoLigeiro type="button" className="text-destructive" onClick={() => setCerteza(true)}>Tirar da lista</BotaoLigeiro> : undefined}
      aoSubmeter={() => { setTentou(true); if (!falta) return gravar.mutateAsync({ id: frio?.id ?? null, dados: d }).then(voltar ?? fechar, () => undefined); }}>
      {campo("nome", "Nome")}
      <div className="grid gap-4 sm:grid-cols-2">{campo("telefone", "Telefone", "tel")}{campo("email", "Email", "email")}{campo("empresa", "Empresa")}{campo("cargo", "Cargo")}</div>
      <Campo id={`${id}o`} rotulo="Notas"><Textarea id={`${id}o`} rows={3} maxLength={2000} value={d.notas} onChange={(e) => setD((a) => ({ ...a, notas: e.target.value }))} /></Campo>
    </JanelaForm>
  );
}

export function JanelaFrio({ f, estado, chegadas, fechar, feito }: { f: Frio; estado: EstadoFrios | undefined; chegadas: Chegadas; fechar: () => void; feito: (r: ResultadoFrio) => void }) {
  const [editar, setEditar] = useState(false);
  if (editar) return <JanelaEditarFrio frio={f} fechar={fechar} voltar={() => setEditar(false)} />;
  return (
    <JanelaForm titulo={f.nome} fechar={fechar} erro={null} aGravar={false} semGravar larga aoSubmeter={() => undefined} acaoExtra={f.estado === "nao_ligar" ? undefined : <BotaoSecundario type="button" onClick={() => setEditar(true)}>Corrigir</BotaoSecundario>}>
      <Contacto f={f} estado={estado} chegadas={chegadas} feito={feito} nivel={null} />
    </JanelaForm>
  );
}

export function JanelaLimite({ estado, fechar }: { estado: EstadoFrios; fechar: () => void }) {
  const id = useId(), gravar = useLimiteApollo(), [v, setV] = useState(String(estado.limite)), n = /^\d{1,6}$/.test(v.trim()) && Number(v) <= 100_000 ? Number(v) : null, [tentou, setTentou] = useState(false);
  return (
    <JanelaForm titulo="Créditos do Apollo" descricao="Quando se chega ao limite, a app deixa de pedir contactos até ao mês seguinte." fechar={fechar} aGravar={gravar.isPending} erro={tentou && n === null ? "Escreve um número até 100 000." : null} aoSubmeter={() => { setTentou(true); if (n !== null) return gravar.mutateAsync({ limite: n }).then(fechar, () => undefined); }}>
      <Campo id={id} rotulo="Máximo por mês" ajuda={`Já se gastaram ${estado.gastos} este mês.`}><Input id={id} inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} className="h-12 text-lg font-bold" /></Campo>
    </JanelaForm>
  );
}
