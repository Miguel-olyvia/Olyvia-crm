// BMG-Services (fase 3): os diálogos das ações de um contrato — ativar, renovar, denunciar, retirar a denúncia, terminar, atualização
// anual e anular uma atualização. Todas confirmam antes de gravar; as irreversíveis (terminar, denunciar, anular) com o botão
// destrutivo. As regras de datas mostradas são as do servidor (que volta a verificar e responde com a mensagem dele).
import { useState } from "react";
import { Info, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import {
  useAnularAtualizacao, useAtivarContrato, useAtualizarContrato, useDenunciarContrato, useRenovarContrato, useRetirarDenuncia, useTerminarContrato,
} from "@/hooks/bmg/useContratos";
import type { AtualizacaoContrato, Contrato, IndiceAtualizacao } from "@/hooks/bmg/tiposF3";
import { fData, fEur } from "../pecas";
import { DialogoAcao } from "./DialogoAcao";
import { ROTULO_INDICE, fPct, hojeIso, somarMeses } from "./regrasContratos";

export type AcaoContrato = "ativar" | "renovar" | "denunciar" | "retirar" | "terminar" | "atualizar";

const nomeContrato = (c: Contrato) => `${c.numero} · ${c.edificio_nome ?? "Edifício"} · ${c.servico_nome}`;
const ehData = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

function DialogoAtivar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const ativar = useAtivarContrato();
  return (
    <DialogoAcao titulo="Ativar o contrato?" acao="Ativar contrato" ocupado={ativar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => ativar.mutateAsync(c.id)}
      descricao={<><p>{nomeContrato(c)}</p><p>O cliente assinou: a proposta passa a ativo e entra nas avenças a partir de {fData(c.inicio)}.</p></>} />
  );
}

function DialogoRenovar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const renovar = useRenovarContrato();
  const [nota, setNota] = useState("");
  const nova = somarMeses(c.renovacao, c.duracao_meses);
  return (
    <DialogoAcao titulo="Renovar o contrato?" acao="Renovar" ocupado={renovar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => renovar.mutateAsync({ id: c.id, nota: nota.trim() || null })}
      descricao={<><p>{nomeContrato(c)}</p><p>Mais um ciclo de {c.duracao_meses} meses: a renovação passa de {fData(c.renovacao)} para {fData(nova)}.</p></>}>
      <Campo rotulo="Nota (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoDenunciar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const denunciar = useDenunciarContrato();
  const [data, setData] = useState(hojeIso());
  const [por, setPor] = useState<"cliente" | "bmg">("cliente");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  const dentro = !c.renovacao_automatica || (!!c.denuncia_ate && ehData(data) && data <= c.denuncia_ate);
  const fim = dentro ? somarMeses(c.renovacao, 0) : somarMeses(c.renovacao, c.duracao_meses);
  const fimTxt = fim ? fData(diaAnterior(fim)) : "—";
  return (
    <DialogoAcao destrutiva titulo="Registar a denúncia?" acao="Registar denúncia" ocupado={denunciar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        if (!ehData(data) || data > hojeIso() || data < c.inicio) { setErro("A data da comunicação escrita é obrigatória, não pode ser futura nem anterior ao início."); throw new Error("validação"); }
        setErro(undefined);
        return denunciar.mutateAsync({ id: c.id, comunicada_em: data, por, motivo: motivo.trim() || null });
      }}
      descricao={<><p>{nomeContrato(c)}</p><p>A denúncia é feita por escrito{c.renovacao_automatica && c.denuncia_ate ? `, até ${fData(c.denuncia_ate)} (${c.aviso_denuncia_dias} dias antes da renovação)` : ""}.</p></>}>
      <Campo rotulo="Data da comunicação escrita" erro={erro}>{(p) => <Input {...p} type="date" max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} />}</Campo>
      <Campo rotulo="Denunciado por">
        {(p) => <NativeSelect {...p} value={por} onValueChange={(v) => setPor(v as "cliente" | "bmg")}
          options={[{ value: "cliente", label: "Cliente" }, { value: "bmg", label: "BMG-Services" }]} />}
      </Campo>
      <Campo rotulo="Motivo (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
      <div className="sm:col-span-2">
        <Alerta tom={dentro ? "info" : "warn"} icone={dentro ? Info : TriangleAlert}>
          {dentro
            ? <>Dentro do prazo: o contrato termina a <strong>{fimTxt}</strong>, na véspera da renovação.</>
            : <>Fora do prazo: o contrato renova mais um ciclo e termina a <strong>{fimTxt}</strong>.</>}
        </Alerta>
      </div>
    </DialogoAcao>
  );
}

function DialogoRetirar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const retirar = useRetirarDenuncia();
  const [nota, setNota] = useState("");
  return (
    <DialogoAcao titulo="Retirar a denúncia?" acao="Retirar denúncia" ocupado={retirar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => retirar.mutateAsync({ id: c.id, nota: nota.trim() || null })}
      descricao={<><p>{nomeContrato(c)}</p><p>O cliente voltou atrás: o contrato volta a ativo e deixa de terminar a {fData(c.fim_em)}.</p></>}>
      <Campo rotulo="Nota (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoTerminar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const terminar = useTerminarContrato();
  const [fim, setFim] = useState(hojeIso());
  const [motivo, setMotivo] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  return (
    <DialogoAcao destrutiva titulo="Terminar o contrato?" acao="Terminar contrato" ocupado={terminar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        if (!ehData(fim) || fim > hojeIso()) e.fim = "O fim é hoje ou numa data passada (para terminar no futuro, use a denúncia).";
        if (!motivo.trim()) e.motivo = "O motivo é obrigatório.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        return terminar.mutateAsync({ id: c.id, fim_em: fim, motivo: motivo.trim() });
      }}
      descricao={<><p>{nomeContrato(c)}</p><p>Não se desfaz: um contrato terminado já não se altera. As avenças por faturar depois do fim ficam anuladas.</p></>}>
      <Campo rotulo="Último dia do contrato" erro={erros.fim}>{(p) => <Input {...p} type="date" max={hojeIso()} value={fim} onChange={(e) => setFim(e.target.value)} />}</Campo>
      <Campo rotulo="Motivo" erro={erros.motivo} largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: proposta recusada, revogação por acordo" />}</Campo>
    </DialogoAcao>
  );
}

function DialogoAtualizar({ c, aoFechar }: { c: Contrato; aoFechar: () => void }) {
  const atualizar = useAtualizarContrato();
  const [indice, setIndice] = useState<IndiceAtualizacao>(c.atualizacao_indice);
  const [pct, setPct] = useState(c.atualizacao_pct_prevista != null ? String(c.atualizacao_pct_prevista) : "");
  const [efeito, setEfeito] = useState(c.renovacao);
  const [comunicada, setComunicada] = useState(hojeIso());
  const [ref, setRef] = useState("");
  const [nota, setNota] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const p = Number(pct.replace(",", "."));
  const novo = pct.trim() && Number.isFinite(p) ? Math.round(Number(c.valor_mensal) * (1 + p / 100) * 100) / 100 : null;
  return (
    <DialogoAcao titulo="Atualização anual" acao="Registar atualização" ocupado={atualizar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        if (!pct.trim() || !Number.isFinite(p) || p < -5 || p > 20) e.pct = "Entre -5 e 20 %.";
        if (!ehData(efeito)) e.efeito = "Indique a data de efeito.";
        if (!ehData(comunicada)) e.comunicada = "Indique a data da comunicação escrita.";
        else if (ehData(efeito) && comunicada > efeito) e.comunicada = "A comunicação é antes (ou no dia) do efeito.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        return atualizar.mutateAsync({ id: c.id, indice, pct: p, data_efeito: efeito, comunicada_em: comunicada, comunicada_ref: ref.trim() || null, nota: nota.trim() || null });
      }}
      descricao={<><p>{nomeContrato(c)}</p><p>Só por índice (CCT, SMN ou IPC INE), comunicada por escrito, uma por cada 12 meses e nunca sobre meses já faturados.</p></>}>
      <Campo rotulo="Índice">
        {(q) => <NativeSelect {...q} value={indice} onValueChange={(v) => setIndice(v as IndiceAtualizacao)}
          options={(Object.keys(ROTULO_INDICE) as IndiceAtualizacao[]).map((k) => ({ value: k, label: ROTULO_INDICE[k] }))} />}
      </Campo>
      <Campo rotulo="Percentagem (%)" erro={erros.pct} ajuda={novo != null ? `${fEur(c.valor_mensal)} → ${fEur(novo)} por mês` : undefined}>
        {(q) => <Input {...q} type="number" inputMode="decimal" step="0.01" min={-5} max={20} value={pct} onChange={(e) => setPct(e.target.value)} />}
      </Campo>
      <Campo rotulo="Data de efeito" erro={erros.efeito}>{(q) => <Input {...q} type="date" value={efeito} onChange={(e) => setEfeito(e.target.value)} />}</Campo>
      <Campo rotulo="Comunicada ao cliente em" erro={erros.comunicada}>{(q) => <Input {...q} type="date" value={comunicada} onChange={(e) => setComunicada(e.target.value)} />}</Campo>
      <Campo rotulo="Referência da comunicação (opcional)" largo>{(q) => <Input {...q} maxLength={200} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Ex.: carta registada, email de 02/01" />}</Campo>
      <Campo rotulo="Nota (opcional)" largo>{(q) => <Textarea {...q} rows={2} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function DialogoAnularAtualizacao({ a, aoFechar }: { a: AtualizacaoContrato; aoFechar: () => void }) {
  const anular = useAnularAtualizacao();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao destrutiva titulo="Anular a atualização?" acao="Anular atualização" ocupado={anular.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        if (!motivo.trim()) { setErro("O motivo é obrigatório."); throw new Error("validação"); }
        return anular.mutateAsync({ id: a.id, motivo: motivo.trim() });
      }}
      descricao={<p>{ROTULO_INDICE[a.indice] ?? a.indice} de {fPct(a.pct)} a partir de {fData(a.data_efeito)} ({fEur(a.valor_anterior)} → {fEur(a.valor_novo)}). As avenças por faturar voltam ao valor anterior; não se anula se já houver avenças faturadas com este valor.</p>}>
      <Campo rotulo="Motivo" erro={erro} largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function DialogoContrato({ acao, c, aoFechar }: { acao: AcaoContrato; c: Contrato; aoFechar: () => void }) {
  switch (acao) {
    case "ativar": return <DialogoAtivar c={c} aoFechar={aoFechar} />;
    case "renovar": return <DialogoRenovar c={c} aoFechar={aoFechar} />;
    case "denunciar": return <DialogoDenunciar c={c} aoFechar={aoFechar} />;
    case "retirar": return <DialogoRetirar c={c} aoFechar={aoFechar} />;
    case "terminar": return <DialogoTerminar c={c} aoFechar={aoFechar} />;
    case "atualizar": return <DialogoAtualizar c={c} aoFechar={aoFechar} />;
  }
}

/** «YYYY-MM-DD» do dia anterior. */
function diaAnterior(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return hojeIso(d);
}
