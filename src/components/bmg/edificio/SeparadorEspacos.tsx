// BMG-Services (fase 1): os Espaços da ficha (dentro do separador Dados, como no protótipo): a lista pela ordem da maquete com os
// «registos ligados» (ocorrências e equipamentos do espaço), criar/alterar (nome, tipo, nível, notas) e apagar com confirmação.
// Só a dona (permissoes.editar_espacos). Apagar deixa as ocorrências/equipamentos «Sem espaço».
import { useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { espacosOrdenados, useApagarEspaco, useGuardarEspaco } from "@/hooks/bmg/useEspacos";
import { ROTULO_TIPO_ESPACO, type Espaco, type FichaEdificio, type TipoEspaco } from "@/hooks/bmg/tipos";
import { Seccao, Tabela, Vazio } from "../pecas";
import { useConfirmar } from "./Confirmar";

export function SeparadorEspacos({ ficha, aoVerNaMaquete }: { ficha: FichaEdificio; aoVerNaMaquete: (id: string) => void }) {
  const pode = !!ficha.permissoes?.editar_espacos;
  const [form, setForm] = useState<Partial<Espaco> | null>(null);
  const apagar = useApagarEspaco();
  const { confirmar, dialogo } = useConfirmar();
  const lista = espacosOrdenados(ficha.espacos ?? []);
  const nLig = (id: string) => (ficha.ocorrencias ?? []).filter((o) => o.espaco_id === id).length + (ficha.equipamentos ?? []).filter((q) => q.espaco_id === id).length;
  return (
    <Seccao titulo="Espaços" texto="Caves, pisos, cobertura e zonas técnicas que aparecem na maquete e no corte."
      acoes={pode ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setForm({})}><Plus className="h-4 w-4" aria-hidden="true" />Novo espaço</Button> : null}>
      {!lista.length ? <Vazio titulo="Sem espaços" /> : (
        <Tabela>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Nome</TableHead><TableHead>Tipo</TableHead><TableHead className="text-right">Nível</TableHead>
              <TableHead className="text-right">Registos ligados</TableHead><TableHead>Notas</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {lista.map((s) => (
                <TableRow key={s.id}>
                  <TableCell><b className="font-semibold">{s.nome}</b></TableCell>
                  <TableCell>{ROTULO_TIPO_ESPACO[s.tipo] ?? s.tipo}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.nivel ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{nLig(s.id)}</TableCell>
                  <TableCell className="max-w-[260px] truncate text-muted-foreground" title={s.notas ?? undefined}>{s.notas || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button type="button" size="sm" variant="ghost" onClick={() => aoVerNaMaquete(s.id)}>Ver na maquete</Button>
                    {pode ? (
                      <>
                        <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${s.nome}`} onClick={() => setForm(s)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                        <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${s.nome}`}
                          onClick={() => confirmar({ titulo: `Apagar «${s.nome}»?`, texto: "As ocorrências e os equipamentos deste espaço ficam «Sem espaço». Não se apaga mais nada.", acao: "Apagar", aoConfirmar: () => apagar.mutate(s.id) })}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
      )}
      {form ? <FormEspaco edificioId={ficha.edificio.id} inicial={form} aoFechar={() => setForm(null)} /> : null}
      {dialogo}
    </Seccao>
  );
}

export function FormEspaco({ edificioId, inicial, aoFechar }: { edificioId: string; inicial: Partial<Espaco>; aoFechar: () => void }) {
  const [f, setF] = useState({ nome: inicial.nome ?? "", tipo: (inicial.tipo ?? "outro") as TipoEspaco, nivel: inicial.nivel != null ? String(inicial.nivel) : "", notas: inicial.notas ?? "" });
  const [erros, setErros] = useState<Record<string, string>>({});
  const guardar = useGuardarEspaco();
  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!f.nome.trim()) e.nome = "O nome é obrigatório.";
    const nivel = f.nivel.trim() ? Number(f.nivel) : null;
    if (nivel !== null && (!Number.isInteger(nivel) || nivel < -10 || nivel > 60)) e.nivel = "Um número inteiro entre -10 e 60.";
    setErros(e);
    if (Object.keys(e).length) return;
    try {
      await guardar.mutateAsync({ ...(inicial.id ? { id: inicial.id } : { edificio_id: edificioId }), nome: f.nome.trim(), tipo: f.tipo, nivel, notas: f.notas.trim() || null });
      aoFechar();
    } catch { /* toast */ }
  };
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submeter} noValidate>
          <DialogHeader>
            <DialogTitle>{inicial.id ? "Alterar espaço" : "Novo espaço"}</DialogTitle>
            <DialogDescription>O nível situa o espaço na maquete: negativo nas caves, 0 no rés-do-chão.</DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" erro={erros.nome} largo>{(p) => <Input {...p} maxLength={120} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />}</Campo>
            <Campo rotulo="Tipo">{(p) => <NativeSelect {...p} value={f.tipo} onValueChange={(v) => setF({ ...f, tipo: v as TipoEspaco })}
              options={(Object.entries(ROTULO_TIPO_ESPACO) as [TipoEspaco, string][]).map(([value, label]) => ({ value, label }))} />}</Campo>
            <Campo rotulo="Nível" erro={erros.nivel}>{(p) => <Input {...p} type="number" min={-10} max={60} value={f.nivel} onChange={(e) => setF({ ...f, nivel: e.target.value })} />}</Campo>
            <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} />}</Campo>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A gravar…" : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
