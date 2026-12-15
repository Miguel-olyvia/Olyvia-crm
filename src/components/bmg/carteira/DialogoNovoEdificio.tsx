// BMG-Services (fase 1): «Novo edifício» (só na BMGest: o dono do edifício é sempre a BMGest, BMG007 no servidor; e com
// bmg.edificios.editar). Cria com bmg_guardar_edificio, que faz também a ligação «gestor» e os espaços base (caves, r/c, pisos,
// cobertura, máquinas, elevador). Depois abre a ficha do edifício.
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Campo } from "@/components/frota/campos";
import { COBERTURAS, ESTILOS } from "@/components/bmg/maquete/geometria";
import { useGuardarEdificio } from "@/hooks/bmg/useEdificios";

const NIVEIS = ["Standard", "Premium", "Luxury"].map((v) => ({ value: v, label: v }));

export function DialogoNovoEdificio({ org, aoFechar, aoCriar }: { org: string; aoFechar: () => void; aoCriar: (id: string) => void }) {
  const [f, setF] = useState({
    nome: "", morada: "", zona: "", tipo: "", nivel: "Standard", pisos: "5", caves: "1", fracoes: "2", estilo: "pombalino", cobertura: "plana", cor: "#f1d3a8", concierge: false,
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const guardar = useGuardarEdificio();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const inteiro = (v: string, a: number, b: number) => { const n = Number(v); return Number.isInteger(n) && n >= a && n <= b; };

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!f.nome.trim()) e.nome = "O nome é obrigatório.";
    if (!f.morada.trim()) e.morada = "A morada é obrigatória.";
    if (!inteiro(f.pisos, 0, 40)) e.pisos = "Entre 0 e 40.";
    if (!inteiro(f.caves, 0, 6)) e.caves = "Entre 0 e 6.";
    if (!inteiro(f.fracoes, 1, 8)) e.fracoes = "Entre 1 e 8.";
    setErros(e);
    if (Object.keys(e).length) return;
    try {
      const id = await guardar.mutateAsync({
        organization_id: org, nome: f.nome.trim(), morada: f.morada.trim(), zona: f.zona.trim() || null, tipo: f.tipo.trim() || null, nivel: f.nivel,
        pisos: Number(f.pisos), caves: Number(f.caves), fracoes_por_piso: Number(f.fracoes), estilo: f.estilo, cobertura: f.cobertura, cor: f.cor,
        concierge: f.concierge, estado: "em_arranque",
      });
      aoFechar();
      if (id) aoCriar(id);
    } catch { /* toast */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submeter} noValidate>
          <DialogHeader>
            <DialogTitle>Novo edifício</DialogTitle>
            <DialogDescription>Os pisos, as caves e o estilo desenham a maquete. Os espaços base (caves, r/c, pisos, cobertura) criam-se sozinhos.</DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" erro={erros.nome} largo>{(p) => <Input {...p} maxLength={150} value={f.nome} onChange={(e) => m("nome", e.target.value)} />}</Campo>
            <Campo rotulo="Morada" erro={erros.morada} largo>{(p) => <Input {...p} maxLength={300} value={f.morada} onChange={(e) => m("morada", e.target.value)} />}</Campo>
            <Campo rotulo="Zona">{(p) => <Input {...p} value={f.zona} onChange={(e) => m("zona", e.target.value)} placeholder="Ex.: Avenidas Novas" />}</Campo>
            <Campo rotulo="Tipo">{(p) => <Input {...p} maxLength={120} value={f.tipo} onChange={(e) => m("tipo", e.target.value)} placeholder="Ex.: Residencial, Escritórios" />}</Campo>
            <Campo rotulo="Nível">{(p) => <NativeSelect {...p} value={f.nivel} onValueChange={(v) => m("nivel", v)} options={NIVEIS} />}</Campo>
            <Campo rotulo="Pisos (acima do r/c)" erro={erros.pisos}>{(p) => <Input {...p} type="number" min={0} max={40} value={f.pisos} onChange={(e) => m("pisos", e.target.value)} />}</Campo>
            <Campo rotulo="Caves" erro={erros.caves}>{(p) => <Input {...p} type="number" min={0} max={6} value={f.caves} onChange={(e) => m("caves", e.target.value)} />}</Campo>
            <Campo rotulo="Frações por piso" erro={erros.fracoes}>{(p) => <Input {...p} type="number" min={1} max={8} value={f.fracoes} onChange={(e) => m("fracoes", e.target.value)} />}</Campo>
            <Campo rotulo="Estilo da fachada">{(p) => <NativeSelect {...p} value={f.estilo} onValueChange={(v) => m("estilo", v)} options={ESTILOS.map((s) => ({ value: s.v, label: s.l }))} />}</Campo>
            <Campo rotulo="Cobertura">{(p) => <NativeSelect {...p} value={f.cobertura} onValueChange={(v) => m("cobertura", v)} options={COBERTURAS.map((s) => ({ value: s.v, label: s.l }))} />}</Campo>
            <Campo rotulo="Cor da fachada">{(p) => <Input {...p} type="color" className="h-10 w-20 p-1" value={f.cor} onChange={(e) => m("cor", e.target.value)} />}</Campo>
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox id="novo-ed-concierge" checked={f.concierge} onCheckedChange={(v) => m("concierge", v === true)} />
              <label htmlFor="novo-ed-concierge" className="text-sm">Com portaria (Concierge da BMGest)</label>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A criar…" : "Criar edifício"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
