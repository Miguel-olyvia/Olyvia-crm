// BMG-Services (fase 4): o separador Consumíveis da ficha (vConsumiveis do protótipo), com os dados da BMClean
// (bmg_ler_consumiveis). A arrecadação é um armazém do Inventário da Olyvia:
//  - «Criar arrecadação» (bmg.limpeza.editar) quando ainda não há;
//  - os artigos com quantidade, mínimo, custo (só com bmg.custos.ver: o servidor devolve null sem ela) e estado; o aviso dos que
//    estão no mínimo ou abaixo; «Pedir reposição» (bmg.limpeza.registar; um pedido aberto por artigo) e «Registar consumo»
//    (saída de stock CS-…); «Novo artigo» / mínimo e máximo (bmg.limpeza.editar);
//  - os pedidos de reposição (em curso, satisfeito ou anulado com motivo; a encomenda faz-se à mão no Inventário);
//  - o material debitado ao edifício nas ocorrências (lido do Inventário).
import { useState } from "react";
import { Info, PackageMinus, Pencil, Plus, ShoppingCart, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import {
  useConsumiveis, useCriarArrecadacao, useGuardarConsumivel, usePedirReposicao, useProdutosArrecadacao, useRegistarConsumo, useTratarReposicao,
} from "@/hooks/bmg/useLimpeza";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import { ROTULO_ESTADO_REPOSICAO, type Arrecadacao, type ArtigoArrecadacao, type EstadoReposicao, type PedidoReposicao } from "@/hooks/bmg/tiposF4";
import { Carregando, EmPreparacao, ErroLeitura, Seccao, Selo, Tabela, Vazio, fData, fDataHora, fEur } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { NotaApoio } from "../contratos/pecasSemDados";
import { AvisoSemEmpresa } from "./SeparadorLimpeza";
import "./ficha.css";

const TOM_REPOSICAO: Record<EstadoReposicao, "warn" | "info" | "ok" | "neutral"> = { pedido: "warn", em_curso: "info", satisfeito: "ok", anulado: "neutral" };
const qtd = (v: number | null | undefined, un?: string | null) => (v == null ? "—" : `${Number(v).toLocaleString("pt-PT")}${un ? ` ${un}` : ""}`);
const numero = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

type Dialogo =
  | { tipo: "artigo"; a: Arrecadacao; artigo?: ArtigoArrecadacao }
  | { tipo: "consumo"; a: Arrecadacao; artigo: ArtigoArrecadacao }
  | { tipo: "repor"; a: Arrecadacao; artigo: ArtigoArrecadacao }
  | { tipo: "tratar"; pedido: PedidoReposicao; estado: "em_curso" | "satisfeito" | "anulado" };

export function SeparadorConsumiveis({ ficha }: { ficha: FichaEdificio }) {
  const id = ficha.edificio.id;
  const { dados, carregando, emPreparacao, erro, recarregar } = useConsumiveis(id);
  const criar = useCriarArrecadacao();
  const [dlg, setDlg] = useState<Dialogo | null>(null);

  if (emPreparacao) return <EmPreparacao />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (carregando || !dados) return <Carregando texto="A carregar os consumíveis…" />;
  if (!dados.ver) return <Vazio titulo="Sem acesso aos consumíveis deste edifício" texto="A arrecadação é da BMClean: só quem vê a limpeza (na BMClean ou na BMGest) a consulta." />;

  const arrecadacoes = dados.arrecadacoes ?? [];
  const temLimpeza = (ficha.empresas ?? []).some((e) => e.papel === "limpeza" && e.ativa !== false);
  const pedidos = dados.pedidos ?? [];
  const mat = dados.material_ocorrencias;
  const custos = !!dados.permissoes?.ver_custos;

  return (
    <div className="space-y-8" data-testid="bmg-sep-consumiveis">
      <NotaApoio icone={Warehouse}>Usa os armazéns e as encomendas a fornecedor da Olyvia: a arrecadação é um armazém do Inventário.</NotaApoio>
      {!arrecadacoes.length ? (
        !temLimpeza ? <AvisoSemEmpresa empresa="BMClean" servico="consumíveis de limpeza" /> : (
          <Seccao titulo="Consumíveis na arrecadação" texto="Este edifício ainda não tem arrecadação."
            acoes={dados.permissoes?.criar_arrecadacao ? (
              <Button type="button" size="sm" className="gap-1.5" disabled={criar.isPending} onClick={() => criar.mutate({ edificio: id })}>
                <Plus className="h-4 w-4" aria-hidden="true" />{criar.isPending ? "A criar…" : "Criar arrecadação"}
              </Button>
            ) : null}>
            <Vazio titulo="Sem arrecadação" texto="Quando a BMClean criar a arrecadação, os artigos e os mínimos aparecem aqui." />
          </Seccao>
        )
      ) : arrecadacoes.map((a) => <BlocoArrecadacao key={a.id} a={a} custos={custos} aoDialogo={setDlg} />)}

      {pedidos.length ? (
        <Seccao titulo="Pedidos de reposição" texto="O pedido fica registado aqui; a encomenda ou a transferência faz-se no Inventário.">
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Artigo</TableHead><TableHead>Quantidade</TableHead><TableHead>Pedido</TableHead><TableHead>Estado</TableHead>
                <TableHead>Encomenda</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {pedidos.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell><b className="font-semibold">{p.produto_nome}</b>{p.nota ? <span className="block text-xs text-muted-foreground">{p.nota}</span> : null}</TableCell>
                    <TableCell className="tabular-nums">{qtd(p.quantidade)}</TableCell>
                    <TableCell>{fDataHora(p.pedido_em)}<span className="block text-xs text-muted-foreground">{p.pedido_por_nome ?? "—"}</span></TableCell>
                    <TableCell>
                      <Selo tom={TOM_REPOSICAO[p.estado] ?? "neutral"}>{ROTULO_ESTADO_REPOSICAO[p.estado] ?? p.estado}</Selo>
                      {p.nota_tratamento ? <span className="block text-xs text-muted-foreground">{p.nota_tratamento}</span> : null}
                    </TableCell>
                    <TableCell>{p.po_numero ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {p.pode_tratar && p.estado === "pedido" ? <Button type="button" size="sm" variant="outline" onClick={() => setDlg({ tipo: "tratar", pedido: p, estado: "em_curso" })}>Em curso</Button> : null}
                      {p.pode_tratar ? <Button type="button" size="sm" variant="outline" className="ml-1" onClick={() => setDlg({ tipo: "tratar", pedido: p, estado: "satisfeito" })}>Satisfeito</Button> : null}
                      {p.pode_anular ? <Button type="button" size="sm" variant="ghost" className="ml-1" onClick={() => setDlg({ tipo: "tratar", pedido: p, estado: "anulado" })}>Anular</Button> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        </Seccao>
      ) : null}

      {(dados.consumos ?? []).length ? (
        <Seccao titulo="Consumos recentes" texto="Cada consumo é uma saída de stock da arrecadação no Inventário.">
          <ul className="bmg-pn-lista" aria-label="Consumos recentes">
            {(dados.consumos ?? []).slice(0, 10).map((c) => (
              <li key={c.id} className="bmg-pn-it">
                <PackageMinus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="t"><strong>{qtd(c.quantidade)} × {c.produto_nome}</strong><span>{c.documento ?? "—"} · {fDataHora(c.created_at)} · {c.por_nome ?? "—"}{c.nota ? ` · ${c.nota}` : ""}</span></span>
                <span className="text-sm tabular-nums">{custos && c.custo_unit != null ? fEur(c.custo_unit * c.quantidade) : ""}</span>
              </li>
            ))}
          </ul>
        </Seccao>
      ) : null}

      {mat ? (
        <Seccao titulo="Material debitado ao edifício" texto={`Material usado nas ocorrências, lido do Inventário${mat.total != null ? ` · total ${fEur(mat.total)}` : ""}`}>
          {!(mat.itens ?? []).length ? <p className="text-sm text-muted-foreground">Ainda não há material debitado.</p> : (
            <Tabela>
              <Table>
                <TableHeader><TableRow><TableHead>Ocorrência</TableHead><TableHead>Empresa</TableHead><TableHead>Material</TableHead><TableHead>Data</TableHead>{custos ? <TableHead className="text-right">Custo</TableHead> : null}</TableRow></TableHeader>
                <TableBody>
                  {mat.itens.map((x, i) => (
                    <TableRow key={`${x.ocorrencia_id}-${i}`}>
                      <TableCell>{x.numero ? `${x.numero} · ` : ""}{x.titulo}</TableCell>
                      <TableCell>{x.empresa ?? "—"}</TableCell>
                      <TableCell>{qtd(x.quantidade)} × {x.produto_nome}</TableCell>
                      <TableCell>{fData(x.created_at)}</TableCell>
                      {custos ? <TableCell className="text-right tabular-nums">{fEur(x.custo)}</TableCell> : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Tabela>
          )}
        </Seccao>
      ) : null}

      {dlg?.tipo === "artigo" ? <DialogoArtigo a={dlg.a} artigo={dlg.artigo} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "consumo" ? <DialogoConsumo a={dlg.a} artigo={dlg.artigo} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "repor" ? <DialogoRepor a={dlg.a} artigo={dlg.artigo} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "tratar" ? <DialogoTratar pedido={dlg.pedido} estado={dlg.estado} aoFechar={() => setDlg(null)} /> : null}
    </div>
  );
}

function BlocoArrecadacao({ a, custos, aoDialogo }: { a: Arrecadacao; custos: boolean; aoDialogo: (d: Dialogo) => void }) {
  const artigos = a.artigos ?? [];
  const baixos = artigos.filter((x) => x.abaixo_minimo);
  return (
    <Seccao titulo={`Consumíveis ${a.empresa ?? "BMClean"} · ${a.nome}`}
      texto={`${artigos.length} ${artigos.length === 1 ? "artigo" : "artigos"} · ${baixos.length ? `${baixos.length} abaixo do mínimo` : "tudo acima do mínimo"}${a.codigo ? ` · armazém ${a.codigo}` : ""}`}
      acoes={a.pode_editar ? <Button type="button" size="sm" className="gap-1.5" onClick={() => aoDialogo({ tipo: "artigo", a })}><Plus className="h-4 w-4" aria-hidden="true" />Novo artigo</Button> : null}>
      {baixos.length ? (
        <Alerta tom="warn" icone={Info}>{baixos.length === 1 ? "Um artigo está" : `${baixos.length} artigos estão`} no mínimo ou abaixo: {baixos.map((x) => x.nome).join(", ")}.</Alerta>
      ) : null}
      {!artigos.length ? <p className="text-sm text-muted-foreground">Ainda não há artigos com mínimo nesta arrecadação.</p> : (
        <Tabela>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Artigo</TableHead><TableHead>Quantidade</TableHead><TableHead>Mínimo</TableHead>{custos ? <TableHead>Custo unitário</TableHead> : null}
              <TableHead>Estado</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {artigos.map((x) => (
                <TableRow key={x.product_id}>
                  <TableCell><b className="font-semibold">{x.nome}</b>{x.sku ? <span className="block text-xs text-muted-foreground">{x.sku}</span> : null}</TableCell>
                  <TableCell className="tabular-nums">{qtd(x.quantidade, x.unidade)}</TableCell>
                  <TableCell className="tabular-nums">{qtd(x.minimo)}{x.maximo ? <span className="block text-xs text-muted-foreground">máx. {qtd(x.maximo)}</span> : null}</TableCell>
                  {custos ? <TableCell className="tabular-nums">{fEur(x.custo_unit)}</TableCell> : null}
                  <TableCell>
                    {x.reposicao ? <Selo tom={TOM_REPOSICAO[x.reposicao.estado] ?? "info"}>Reposição {x.reposicao.estado === "em_curso" ? "em curso" : `pedida ${fData(x.reposicao.pedido_em)}`}</Selo>
                      : x.abaixo_minimo ? <Selo tom="bad">Abaixo do mínimo</Selo> : <Selo tom="ok">OK</Selo>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {a.pode_registar && x.abaixo_minimo && !x.reposicao ? (
                      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoDialogo({ tipo: "repor", a, artigo: x })}>
                        <ShoppingCart className="h-4 w-4" aria-hidden="true" />Pedir reposição<span className="sr-only"> de {x.nome}</span>
                      </Button>
                    ) : null}
                    {a.pode_registar && Number(x.quantidade) > 0 ? (
                      <Button type="button" size="sm" variant="ghost" className="ml-1 gap-1.5" onClick={() => aoDialogo({ tipo: "consumo", a, artigo: x })}>
                        <PackageMinus className="h-4 w-4" aria-hidden="true" />Consumo<span className="sr-only"> de {x.nome}</span>
                      </Button>
                    ) : null}
                    {a.pode_editar ? (
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Mínimo de ${x.nome}`} onClick={() => aoDialogo({ tipo: "artigo", a, artigo: x })}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
      )}
    </Seccao>
  );
}

function DialogoArtigo({ a, artigo, aoFechar }: { a: Arrecadacao; artigo?: ArtigoArrecadacao; aoFechar: () => void }) {
  const guardar = useGuardarConsumivel();
  const [pesquisa, setPesquisa] = useState("");
  const { produtos, carregando } = useProdutosArrecadacao(artigo ? null : a.id, pesquisa);
  const [produto, setProduto] = useState(artigo?.product_id ?? "");
  const [minimo, setMinimo] = useState(artigo?.minimo != null ? String(artigo.minimo) : "");
  const [maximo, setMaximo] = useState(artigo?.maximo ? String(artigo.maximo) : "");
  const [erros, setErros] = useState<Record<string, string>>({});
  return (
    <DialogoAcao titulo={artigo ? `Mínimo de ${artigo.nome}` : "Novo artigo na arrecadação"} acao="Guardar" ocupado={guardar.isPending} aoFechar={aoFechar}
      descricao="O mínimo e o máximo são os do Inventário. A quantidade só muda por movimentos (entradas, consumos, transferências)."
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        const mn = numero(minimo), mx = numero(maximo);
        if (!produto) e.produto = "Escolha o artigo.";
        if (mn == null || !Number.isFinite(mn) || mn < 0) e.minimo = "Indique o mínimo (0 ou mais).";
        if (mx != null && (!Number.isFinite(mx) || mx < (mn ?? 0))) e.maximo = "O máximo não pode ser menor do que o mínimo.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        return guardar.mutateAsync({ arrecadacao: a.id, produto, minimo: mn!, maximo: mx });
      }}>
      {!artigo ? (
        <>
          <Campo rotulo="Pesquisar artigo" largo>{(p) => <Input {...p} type="search" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} placeholder="Nome ou SKU" />}</Campo>
          <Campo rotulo="Artigo" erro={erros.produto} largo ajuda={carregando ? "A procurar…" : produtos.length ? undefined : "Sem artigos com gestão de stock nesta empresa."}>
            {(p) => <NativeSelect {...p} value={produto} onValueChange={setProduto} placeholder="Escolha o artigo"
              options={produtos.map((x) => ({ value: x.product_id, label: `${x.nome}${x.sku ? ` · ${x.sku}` : ""}${x.na_arrecadacao ? " (já na arrecadação)" : ""}` }))} />}
          </Campo>
        </>
      ) : null}
      <Campo rotulo="Mínimo" erro={erros.minimo}>{(p) => <Input {...p} inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} />}</Campo>
      <Campo rotulo="Máximo (opcional)" erro={erros.maximo} ajuda="Para sugerir a quantidade a repor.">{(p) => <Input {...p} inputMode="decimal" value={maximo} onChange={(e) => setMaximo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoConsumo({ a, artigo, aoFechar }: { a: Arrecadacao; artigo: ArtigoArrecadacao; aoFechar: () => void }) {
  const registar = useRegistarConsumo();
  const [q, setQ] = useState("1");
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao titulo={`Registar consumo de ${artigo.nome}`} acao="Registar consumo" ocupado={registar.isPending} aoFechar={aoFechar}
      descricao={`Sai da arrecadação ${a.nome} (há ${qtd(artigo.quantidade, artigo.unidade)}). Fica uma saída de stock no Inventário.`}
      aoConfirmar={() => {
        const n = numero(q);
        if (n == null || !Number.isFinite(n) || n <= 0) { setErro("Indique uma quantidade positiva."); throw new Error("validação"); }
        if (artigo.inteiro && !Number.isInteger(n)) { setErro("Este artigo só aceita quantidades inteiras."); throw new Error("validação"); }
        setErro(undefined);
        return registar.mutateAsync({ arrecadacao: a.id, produto: artigo.product_id, quantidade: n, nota: nota.trim() || null });
      }}>
      <Campo rotulo="Quantidade" erro={erro}>{(p) => <Input {...p} inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} />}</Campo>
      <Campo rotulo="Nota (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoRepor({ a, artigo, aoFechar }: { a: Arrecadacao; artigo: ArtigoArrecadacao; aoFechar: () => void }) {
  const pedir = usePedirReposicao();
  const sugerida = Math.max(1, (artigo.maximo ? Number(artigo.maximo) : Number(artigo.minimo ?? 0) * 2) - Number(artigo.quantidade ?? 0));
  const [q, setQ] = useState(String(artigo.inteiro ? Math.ceil(sugerida) : sugerida));
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao titulo={`Pedir reposição de ${artigo.nome}`} acao="Pedir reposição" ocupado={pedir.isPending} aoFechar={aoFechar}
      descricao={`Arrecadação ${a.nome}: há ${qtd(artigo.quantidade, artigo.unidade)} para um mínimo de ${qtd(artigo.minimo)}. A quantidade sugerida é o máximo menos o stock (ou 2 × o mínimo).`}
      aoConfirmar={() => {
        const n = numero(q);
        if (n == null || !Number.isFinite(n) || n <= 0) { setErro("Indique uma quantidade positiva."); throw new Error("validação"); }
        setErro(undefined);
        return pedir.mutateAsync({ arrecadacao: a.id, produto: artigo.product_id, quantidade: n, nota: nota.trim() || null });
      }}>
      <Campo rotulo="Quantidade" erro={erro}>{(p) => <Input {...p} inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} />}</Campo>
      <Campo rotulo="Nota (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoTratar({ pedido, estado, aoFechar }: { pedido: PedidoReposicao; estado: "em_curso" | "satisfeito" | "anulado"; aoFechar: () => void }) {
  const tratar = useTratarReposicao();
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string>();
  const anular = estado === "anulado";
  const titulo = anular ? "Anular o pedido de reposição?" : estado === "satisfeito" ? "Marcar o pedido como satisfeito?" : "Passar o pedido a em curso?";
  return (
    <DialogoAcao destrutiva={anular} titulo={titulo} acao={anular ? "Anular pedido" : "Confirmar"} ocupado={tratar.isPending} aoFechar={aoFechar}
      descricao={`${qtd(pedido.quantidade)} × ${pedido.produto_nome}. ${anular ? "O pedido fica anulado, com o motivo." : "A encomenda ou a transferência faz-se no Inventário."}`}
      aoConfirmar={() => {
        if (anular && !nota.trim()) { setErro("Indique o motivo."); throw new Error("validação"); }
        setErro(undefined);
        return tratar.mutateAsync({ id: pedido.id, estado, nota: nota.trim() || null });
      }}>
      <Campo rotulo={anular ? "Motivo" : "Nota (opcional)"} erro={erro} largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}
