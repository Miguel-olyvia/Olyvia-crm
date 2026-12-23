// A janela «Registar no RH» do Comando: a falta dita passa a registo do RH, com as horas do horário da pessoa. Só grava ao confirmar.
// Um dia que o RH recuse fica na janela com a razão; os que entraram saem da lista.
import { useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useRegistarFalta } from "@/hooks/bmg/useComando";
import { MOTIVOS_FALTA, dividir, erroDosPeriodos, periodosParaRh, type PeriodoFalta } from "./faltaRh";
import { contar, primeiro, textoDia, type DiaAusente, type FaltaDita, type PessoaComando } from "./regrasComando";

interface Linha extends PeriodoFalta { id: number; fora: boolean; recusa: string | null }

export function RegistarFalta({ pessoa, falta, rh, hoje, aoFechar, aoRegistar }: { pessoa: PessoaComando; falta: FaltaDita; rh: readonly DiaAusente[]; hoje: string; aoFechar: () => void; /** Ficou tudo no RH. */ aoRegistar: () => void }) {
  const [proposta] = useState(() => periodosParaRh(pessoa, falta, rh));
  const [linhas, setLinhas] = useState<Linha[]>(() => proposta.linhas.map((l, id) => ({ ...l, id, fora: false, recusa: null })));
  const [motivo, setMotivo] = useState(""), [erro, setErro] = useState("");
  const { registar, ocupado } = useRegistarFalta();
  const nome = primeiro(pessoa.nome), marcadas = linhas.filter((l) => !l.fora);
  const mudar = (id: number, m: Partial<Linha>) => { setErro(""); setLinhas((x) => x.map((l) => (l.id === id ? { ...l, ...m } : l))); };
  const gravar = async () => {
    const e = erroDosPeriodos(marcadas, motivo);
    if (e) return setErro(e);
    // cada metade de uma noite é uma linha: se só uma for recusada, repetir não volta a gravar a outra
    const partes: Linha[] = marcadas.flatMap((l) => dividir(l).map((x, k) => ({ ...l, ...x, id: l.id * 2 + k })));
    const r = await registar(pessoa, partes, motivo);
    if (!r) return;
    if (!r.recusas.size) return aoRegistar();
    setLinhas([...linhas.filter((l) => l.fora).map((l) => ({ ...l, id: l.id * 2, recusa: null })), ...partes.filter((l) => r.recusas.has(l.id)).map((l) => ({ ...l, recusa: r.recusas.get(l.id) ?? null }))].sort((a, b) => a.id - b.id));
    setErro(r.feitas ? `${contar(r.feitas, "registo ficou", "registos ficaram")} no RH. O que falta está em cima, com a razão.` : "O RH não aceitou o registo. A razão está em cima.");
  };
  return (
    <Sheet open onOpenChange={(o) => { if (!o && !ocupado) aoFechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-lg">
        <form className="bmg-mod cmd-folha" noValidate onSubmit={(e) => { e.preventDefault(); void gravar(); }}>
          <SheetHeader><SheetTitle>Registar a falta de {nome} no RH</SheetTitle><SheetDescription>Fica sem justificação até o RH a tratar. Férias e baixas longas pedem-se no RH.</SheetDescription></SheetHeader>
          {proposta.semHorario ? <p className="cmd-aviso"><AlertTriangle className="h-4 w-4 flex-none" aria-hidden="true" />{nome} não tem horário no RH: escreva as horas em que devia trabalhar.</p> : null}
          {linhas.length ? (
            <ul className="cmd-itens" aria-label="Dias em falta">{linhas.map((l) => { const d = textoDia(l.dia, hoje); return (
              <li key={l.id} className="cmd-item" data-fora={l.fora || undefined}>
                <label className="cmd-visto"><input type="checkbox" checked={!l.fora} onChange={(e) => mudar(l.id, { fora: !e.target.checked })} aria-label={`Registar ${d}`} /></label>
                <div><b className="cmd-item-t">{d}</b>
                  <div className="cmd-troca">
                    <input type="time" value={l.inicio} disabled={l.fora} onChange={(e) => mudar(l.id, { inicio: e.target.value })} aria-label={`Início, ${d}`} /><span>às</span>
                    <input type="time" value={l.fim} disabled={l.fora} onChange={(e) => mudar(l.id, { fim: e.target.value })} aria-label={`Fim, ${d}`} />
                  </div>
                  {l.recusa ? <p className="cmd-mau">Não ficou: {l.recusa}.</p> : l.inicio && l.fim && l.fim < l.inicio ? <p className="cmd-sub">Passa da meia-noite: fica em dois registos.</p> : null}</div>
              </li>); })}</ul>
          ) : <p className="cmd-sub">Não há nada para registar: {nome} está de folga nesses dias, ou o RH já os tem.</p>}
          {linhas.length ? (
            <label className="cmd-campo"><span>Motivo</span>
              <select value={motivo} onChange={(e) => { setMotivo(e.target.value); setErro(""); }}><option value="">Escolha o motivo</option>{MOTIVOS_FALTA.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></label>
          ) : null}
          <p className="cmd-mau" role="alert">{erro}</p>
          <footer className="cmd-pe">
            <button type="button" className="cmd-btn" disabled={ocupado} onClick={aoFechar}>{linhas.length ? "Cancelar" : "Fechar"}</button>
            {linhas.length ? <button type="submit" className="cmd-btn pri" disabled={ocupado || !marcadas.length}><Check className="h-4 w-4" aria-hidden="true" />{ocupado ? "A registar…" : "Registar no RH"}</button> : null}
          </footer>
        </form>
      </SheetContent>
    </Sheet>
  );
}
