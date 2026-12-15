// BMG-Services (fase 1): o material usado numa ocorrência. Lista o que já se aplicou (produto, quantidade, armazém, documento OC-;
// o custo só com bmg.custos.ver, que o servidor já filtra) e regista mais: armazém da empresa da ocorrência (bmg_armazens_ocorrencia:
// a arrecadação do edifício primeiro, depois as carrinhas), produto com stock livre nesse armazém (bmg_stock_armazem) e quantidade.
// Ao gravar (bmg_aplicar_material) sai do Inventário um movimento com o número da ocorrência: as listas do Inventário voltam a ler.
import { useId, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Campo } from "@/components/frota/campos";
import { useAplicarMaterial, useArmazensOcorrencia, useStockArmazem } from "@/hooks/bmg/useOcorrencias";
import type { MaterialAplicado, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Tabela, fDataHora, fEur } from "../pecas";
import { BotaoPorta } from "./EstimativaCorretiva";
import { podeRegistarMaterial } from "./regras";

const TIPO_ARMAZEM = { arrecadacao: "Arrecadação", carrinha: "Carrinha", armazem: "Armazém" } as const;
const fQtd = (n: number) => Number(n).toLocaleString("pt-PT", { maximumFractionDigits: 3 });

export function MaterialOcorrencia({ o, material, verCustos }: { o: OcorrenciaResumo; material: readonly MaterialAplicado[]; verCustos: boolean }) {
  const porta = podeRegistarMaterial(o);
  const [aberto, setAberto] = useState(false);
  const total = material.reduce((a, m) => a + (m.custo_unit ?? 0) * m.quantidade, 0);
  return (
    <div className="space-y-3">
      {material.length ? (
        <Tabela>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Produto</TableHead><TableHead className="text-right">Quantidade</TableHead><TableHead>Armazém</TableHead><TableHead>Documento</TableHead>
              {verCustos ? <TableHead className="text-right">Custo</TableHead> : null}<TableHead>Registado</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {material.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{m.produto_nome}{m.sku ? <span className="block font-mono text-xs text-muted-foreground">{m.sku}</span> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{fQtd(m.quantidade)} {m.unidade ?? ""}</TableCell>
                  <TableCell>{m.armazem_nome ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{m.documento ?? "—"}</TableCell>
                  {verCustos ? <TableCell className="text-right tabular-nums">{m.custo_unit != null ? fEur(m.custo_unit * m.quantidade) : "—"}</TableCell> : null}
                  <TableCell className="text-xs text-muted-foreground">{fDataHora(m.created_at)}{m.por_nome ? ` · ${m.por_nome}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
      ) : <p className="text-sm text-muted-foreground">Sem material associado.</p>}
      {verCustos && material.length ? <p className="text-sm">Material debitado: <b className="tabular-nums">{fEur(total)}</b></p> : null}
      <p className="text-xs text-muted-foreground">As saídas ficam no <Link to="/inventory/novo" className="text-primary underline underline-offset-2">Inventário › Movimentos</Link> com o número da ocorrência. Para corrigir, faça uma entrada de ajuste no Inventário.</p>
      {aberto && porta.ok ? <NovoMaterial o={o} aoFechar={() => setAberto(false)} /> : (
        <BotaoPorta porta={porta} icone={PackagePlus} aoClicar={() => setAberto(true)}>Registar material usado</BotaoPorta>
      )}
    </div>
  );
}

function NovoMaterial({ o, aoFechar }: { o: OcorrenciaResumo; aoFechar: () => void }) {
  const { armazens, carregando } = useArmazensOcorrencia(o.id);
  const [armazem, setArmazem] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [produto, setProduto] = useState("");
  const [qtd, setQtd] = useState("1");
  const [erro, setErro] = useState("");
  const stock = useStockArmazem(o.id, armazem || null, pesquisa);
  const escolhido = useMemo(() => stock.itens.find((s) => s.product_id === produto) ?? null, [stock.itens, produto]);
  const aplicar = useAplicarMaterial();
  const idPesquisa = useId();

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    setErro("");
    const q = Number(qtd.replace(",", "."));
    if (!armazem) { setErro("Escolha o armazém."); return; }
    if (!escolhido) { setErro("Escolha o produto."); return; }
    if (!Number.isFinite(q) || q <= 0) { setErro("A quantidade tem de ser maior que zero."); return; }
    if (escolhido.inteiro && !Number.isInteger(q)) { setErro("A unidade deste produto é contável: a quantidade tem de ser inteira."); return; }
    if (q > escolhido.livre) { setErro(`Stock livre insuficiente: disponível ${fQtd(escolhido.livre)}.`); return; }
    try {
      await aplicar.mutateAsync({ ocorrencia: o.id, armazem: armazem, produto: escolhido.product_id, quantidade: q });
      aoFechar();
    } catch { /* toast */ }
  };

  return (
    <form onSubmit={submeter} noValidate className="grid gap-3 rounded-md border p-3 sm:grid-cols-2" aria-label="Registar material usado">
      <Campo rotulo="Armazém" ajuda="Só os armazéns da empresa da ocorrência: primeiro a arrecadação deste edifício, depois as carrinhas.">
        {(p) => (
          <NativeSelect {...p} value={armazem} onValueChange={(v) => { setArmazem(v); setProduto(""); }}
            placeholder={carregando ? "A carregar…" : armazens.length ? "Escolha o armazém" : "Sem armazéns disponíveis"}
            options={armazens.map((a) => ({ value: a.id, label: `${a.nome} · ${TIPO_ARMAZEM[a.tipo] ?? a.tipo}${a.do_edificio ? " (deste edifício)" : ""}` }))} />
        )}
      </Campo>
      <div className="space-y-1.5">
        <label htmlFor={idPesquisa} className="text-sm font-medium">Procurar produto</label>
        <Input id={idPesquisa} type="search" value={pesquisa} disabled={!armazem} onChange={(e) => setPesquisa(e.target.value)} placeholder="Nome ou referência" />
      </div>
      <Campo rotulo="Produto" ajuda={escolhido ? `Livre: ${fQtd(escolhido.livre)} ${escolhido.unidade ?? ""} (reservado para encomendas: ${fQtd(escolhido.quantidade - escolhido.livre)})` : undefined}>
        {(p) => (
          <NativeSelect {...p} value={produto} disabled={!armazem} onValueChange={setProduto}
            placeholder={stock.carregando ? "A carregar…" : stock.itens.length ? "Escolha o produto" : "Sem stock neste armazém"}
            options={stock.itens.map((s) => ({ value: s.product_id, label: `${s.sku ? `${s.sku} · ` : ""}${s.nome} (${fQtd(s.livre)} livre)`, disabled: s.livre <= 0 }))} />
        )}
      </Campo>
      <Campo rotulo="Quantidade" erro={erro}>
        {(p) => <Input {...p} inputMode={escolhido?.inteiro ? "numeric" : "decimal"} value={qtd} onChange={(e) => setQtd(e.target.value)} />}
      </Campo>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={aplicar.isPending}>{aplicar.isPending ? "A registar…" : "Registar saída"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={aoFechar}>Cancelar</Button>
      </div>
    </form>
  );
}
