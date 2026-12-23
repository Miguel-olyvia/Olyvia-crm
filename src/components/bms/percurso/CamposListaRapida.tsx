// A lista rápida: as áreas e os equipamentos escritos à mão. A equipa usa-a no levantamento e o cliente no portal dele, por isso os
// textos servem aos dois.
import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { DIAS_SEMANA } from "@/lib/bms/tiposOperacao";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { USOS_ESPACO } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, TOM } from "../pecas";
import { EQUIPAMENTOS_COMUNS, POSTOS_COMUNS, type AreaRapida, type EquipamentoRapido, type PostoRapido } from "./regrasLevantamento";

const AREA: AreaRapida = { nome: "", m2: "", uso: "" }, EQUIP: EquipamentoRapido = { nome: "", quantos: "1" };
const POSTO: PostoRapido = { nome: "", quantos: "1", de: "08:00", ate: "17:00", dias: [1, 2, 3, 4, 5] };

// eslint-disable-next-line react-refresh/only-export-components
export function useListaRapida() {
  const [areas, setAreas] = useState<AreaRapida[]>([{ ...AREA }]), [equips, setEquips] = useState<EquipamentoRapido[]>([]), [postos, setPostos] = useState<PostoRapido[]>([]);
  return { areas, setAreas, equips, setEquips, postos, setPostos };
}

/** `semAreas`: porque é que as áreas não se escrevem aqui (já vêm do desenho). `semPostos`: a base do portal ainda não os recebe. */
export function CamposListaRapida({ lista: { areas, setAreas, equips, setEquips, postos, setPostos }, semAreas, semPostos }: { lista: ReturnType<typeof useListaRapida>; semAreas?: string; semPostos?: boolean }) {
  const mudarA = (i: number, m: Partial<AreaRapida>) => setAreas((l) => l.map((a, k) => (k === i ? { ...a, ...m } : a)));
  const mudarE = (i: number, m: Partial<EquipamentoRapido>) => setEquips((l) => l.map((a, k) => (k === i ? { ...a, ...m } : a)));
  const juntar = (nome: string) => setEquips((l) => { const i = l.findIndex((e) => e.nome === nome); return i < 0 ? [...l, { nome, quantos: "1" }] : l.map((e, k) => (k === i ? { ...e, quantos: String((Number(e.quantos) || 0) + 1) } : e)); });
  const tirar = (nome: string, onClick: () => void) => <button type="button" aria-label={`Tirar ${nome || "esta linha"}`} onClick={onClick} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X className="h-4 w-4" aria-hidden="true" /></button>;
  return (
    <>
      <section aria-labelledby="lr-areas" className={cn(CARTAO, "space-y-3 p-4 sm:p-5")}>
        <h3 id="lr-areas" className="text-lg font-bold">Áreas</h3>
        {semAreas ? <p className="text-sm text-muted-foreground">{semAreas}</p> : <><ul className="space-y-3">{areas.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Área ${i + 1}: nome`} placeholder="Ex.: Escritório" value={a.nome} maxLength={200} onChange={(e) => mudarA(i, { nome: e.target.value })} className="h-11 min-w-0 flex-1 basis-40" />
            <span className="relative w-28 shrink-0"><Input aria-label={`Área ${i + 1}: metros quadrados`} inputMode="decimal" placeholder="0" value={a.m2} onChange={(e) => mudarA(i, { m2: e.target.value })} className="h-11 pr-10 text-right" /><span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">m²</span></span>
            <NativeSelect aria-label={`Área ${i + 1}: uso`} value={a.uso} onValueChange={(v) => mudarA(i, { uso: v })} options={[{ value: "", label: "Uso" }, ...USOS_ESPACO.map((u) => ({ value: u, label: u }))]} className="h-11 w-40 max-sm:flex-1" />
            {areas.length > 1 ? tirar(a.nome, () => setAreas((l) => l.filter((_, k) => k !== i))) : null}
          </li>))}</ul>
        <BotaoSecundario type="button" onClick={() => setAreas((l) => [...l, { ...AREA }])}><Plus className="h-4 w-4" aria-hidden="true" />Outra área</BotaoSecundario></>}
      </section>
      <section aria-labelledby="lr-equip" className={cn(CARTAO, "space-y-3 p-4 sm:p-5")}>
        <h3 id="lr-equip" className="text-lg font-bold">Equipamentos</h3>
        <div className="flex flex-wrap gap-2">{EQUIPAMENTOS_COMUNS.map((e) => <button key={e} type="button" onClick={() => juntar(e)} className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", TOM.lilas)}><Plus className="h-4 w-4" aria-hidden="true" />{e}</button>)}</div>
        {equips.length ? <ul className="space-y-2">{equips.map((e, i) => (
          <li key={i} className="flex items-center gap-2">
            <Input aria-label={`Equipamento ${i + 1}: nome`} placeholder="Ex.: Caldeira" value={e.nome} maxLength={190} onChange={(x) => mudarE(i, { nome: x.target.value })} className="h-11 min-w-0 flex-1" />
            <Input aria-label={`Quantos: ${e.nome || `equipamento ${i + 1}`}`} inputMode="numeric" value={e.quantos} onChange={(x) => mudarE(i, { quantos: x.target.value })} className="h-11 w-20 shrink-0 text-center" />
            {tirar(e.nome, () => setEquips((l) => l.filter((_, k) => k !== i)))}
          </li>))}</ul> : null}
        <BotaoSecundario type="button" onClick={() => setEquips((l) => [...l, { ...EQUIP }])}><Plus className="h-4 w-4" aria-hidden="true" />Outro equipamento</BotaoSecundario>
      </section>
      {semPostos ? null : <Postos postos={postos} mudar={setPostos} tirar={tirar} />}
    </>
  );
}

/** O front desk: que postos há, quantos de cada, e a que horas e dias. */
function Postos({ postos, mudar, tirar }: { postos: readonly PostoRapido[]; mudar: (f: (l: PostoRapido[]) => PostoRapido[]) => void; tirar: (nome: string, onClick: () => void) => ReactNode }) {
  const acertar = (i: number, m: Partial<PostoRapido>) => mudar((l) => l.map((p, k) => (k === i ? { ...p, ...m } : p)));
  const ditas = (nome: string) => mudar((l) => { const i = l.findIndex((p) => p.nome === nome); return i < 0 ? [...l, { ...POSTO, nome }] : l.map((p, k) => (k === i ? { ...p, quantos: String((Number(p.quantos) || 0) + 1) } : p)); });
  const pilula = "bms-mola min-h-11 rounded-full text-sm font-bold";
  return (
    <section aria-labelledby="lr-postos" className={cn(CARTAO, "space-y-3 p-4 sm:p-5")}>
      <h3 id="lr-postos" className="text-lg font-bold">Front desk</h3>
      <div className="flex flex-wrap gap-2">{POSTOS_COMUNS.map((p) => <button key={p} type="button" onClick={() => ditas(p)} className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", TOM.lilas)}><Plus className="h-4 w-4" aria-hidden="true" />{p}</button>)}</div>
      {postos.length ? <ul className="space-y-3">{postos.map((p, i) => {
        const nome = p.nome || `posto ${i + 1}`, noite = p.de === p.ate;
        return (
          <li key={i} className="bms-entra space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3">
            <div className="flex items-center gap-2">
              <Input aria-label={`Posto ${i + 1}: nome`} placeholder="Ex.: Receção" value={p.nome} maxLength={190} onChange={(e) => acertar(i, { nome: e.target.value })} className="h-11 min-w-0 flex-1 !bg-card font-bold" />
              <span className="relative w-28 shrink-0"><Input aria-label={`Quantos postos: ${nome}`} inputMode="numeric" value={p.quantos} onChange={(e) => acertar(i, { quantos: e.target.value })} className="h-11 !bg-card pr-16 text-right" /><span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">{p.quantos.trim() === "1" ? "posto" : "postos"}</span></span>
              {tirar(p.nome, () => mudar((l) => l.filter((_, k) => k !== i)))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              {noite ? null : <><span>Das</span><Input type="time" aria-label={`${nome}: hora a que começa`} value={p.de} onChange={(e) => acertar(i, { de: e.target.value })} className="h-11 w-28 !bg-card" /><span>às</span><Input type="time" aria-label={`${nome}: hora a que acaba`} value={p.ate} onChange={(e) => acertar(i, { ate: e.target.value })} className="h-11 w-28 !bg-card" /></>}
              <button type="button" aria-pressed={noite} onClick={() => acertar(i, noite ? { de: POSTO.de, ate: POSTO.ate } : { de: "00:00", ate: "00:00" })} className={cn(pilula, "px-4", noite ? "bg-primary text-primary-foreground" : "bg-card")}>24 horas</button>
            </div>
            <div role="group" aria-label={`${nome}: em que dias`} className="flex gap-1">
              {DIAS_SEMANA.map((d) => { const sim = p.dias.includes(d.id); return <button key={d.id} type="button" aria-label={d.nome} aria-pressed={sim} onClick={() => acertar(i, { dias: sim ? p.dias.filter((x) => x !== d.id) : [...p.dias, d.id].sort((a, b) => a - b) })} className={cn(pilula, "min-w-0 max-w-12 flex-1", sim ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>{d.curto.slice(0, 1)}</button>; })}
            </div>
          </li>);
      })}</ul> : null}
      <BotaoSecundario type="button" onClick={() => mudar((l) => [...l, { ...POSTO }])}><Plus className="h-4 w-4" aria-hidden="true" />Outro posto</BotaoSecundario>
    </section>
  );
}
