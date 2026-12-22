// BMG-Services (CRM → Pessoas, fatia D): «Importar contactos» em passos — ficheiro (CSV/Excel), colunas, pré-visualização
// (bmg_importar_pessoas com p_simular = true: o mesmo plano que a gravação fará) e gravação (p_simular = false). Até 1000 linhas,
// numa só chamada: uma só transação (ou grava tudo o que o plano mostrou, ou nada). No fim: as contagens, o CSV das linhas com
// erro e a lista das pessoas volta a ler. Não fecha a meio de um pedido. A empresa fica a do momento em que se abriu.
import { useId, useMemo, useState, type ChangeEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Alerta, Campo } from "@/components/frota/campos";
import { toast } from "@/hooks/use-toast";
import { invalidarBmg, mensagemBmg, rpcBmg } from "@/hooks/bmg/rpcBmg";
import {
  CAMPOS_IMPORT, MAX_LINHAS, adivinharMapa, csvErros, csvModelo, descarregar, lerFicheiro, linhasDaMatriz, planoDe,
  type AcaoImport, type CampoImport, type LinhaFicheiro, type Matriz, type Plano, type ResultadoImport,
} from "./importarPessoas";

const ROTULO_ACAO: Record<AcaoImport, string> = { criar: "Criar", juntar: "Juntar", ignorar: "Ignorar", erro: "Erro" };
const TOM_ACAO: Record<AcaoImport, string> = {
  criar: "bg-[hsla(150,60%,40%,0.12)] text-[var(--bmg-ok)]", juntar: "bg-primary/10 text-primary",
  ignorar: "bg-muted text-muted-foreground", erro: "bg-destructive/10 text-destructive",
};

type Passo = "ficheiro" | "colunas" | "previa" | "fim";

export function DialogoImportar({ org: orgAoAbrir, aoFechar }: { org: string; aoFechar: () => void }) {
  const qc = useQueryClient();
  // a empresa ativa pode mudar com o diálogo aberto: importa-se sempre para a de quando se abriu
  const [org] = useState(orgAoAbrir);
  const idFicheiro = useId();
  const [passo, setPasso] = useState<Passo>("ficheiro");
  const [nomeFicheiro, setNomeFicheiro] = useState("");
  const [matriz, setMatriz] = useState<Matriz | null>(null);
  const [mapa, setMapa] = useState<Record<CampoImport, number> | null>(null);
  const [linhas, setLinhas] = useState<LinhaFicheiro[]>([]);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [final, setFinal] = useState<Plano | null>(null);
  const [filtro, setFiltro] = useState<"" | AcaoImport>("");
  const [ocupado, setOcupado] = useState<null | string>(null);
  const [erro, setErro] = useState<string | null>(null);

  const chamar = (linhas: LinhaFicheiro[], simular: boolean) =>
    rpcBmg<ResultadoImport>("bmg_importar_pessoas", { p_org: org, p_linhas: linhas.map((l) => l.dados), p_simular: simular });

  const escolherFicheiro = async (ev: ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0];
    ev.target.value = ""; // escolher o mesmo ficheiro outra vez (depois de o corrigir) volta a disparar
    if (!f) return;
    setErro(null);
    try {
      const m = await lerFicheiro(f);
      if (!m.cabecalhos.length || !m.linhas.length) throw new Error("O ficheiro não tem linhas para importar (a 1.ª linha tem de ser o cabeçalho).");
      if (m.linhas.length > MAX_LINHAS) throw new Error(`Máximo ${MAX_LINHAS} linhas por ficheiro — divida o ficheiro (este tem ${m.linhas.length}).`);
      setNomeFicheiro(f.name);
      setMatriz(m);
      setMapa(adivinharMapa(m.cabecalhos));
      setPasso("colunas");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível ler o ficheiro.");
    }
  };

  const previsualizar = async () => {
    if (!matriz || !mapa) return;
    if (mapa.nome < 0) { setErro("Escolha a coluna do nome."); return; }
    setErro(null);
    const ls = linhasDaMatriz(matriz, mapa);
    setOcupado("A preparar a pré-visualização…");
    try {
      const r = await chamar(ls, true);
      setLinhas(ls);
      setPlano(planoDe(ls, r));
      setFiltro("");
      setPasso("previa");
    } catch (e) {
      setErro(mensagemBmg(e));
    } finally {
      setOcupado(null);
    }
  };

  const gravar = async () => {
    setErro(null);
    setOcupado("A importar…");
    try {
      const p = planoDe(linhas, await chamar(linhas, false));
      setFinal(p);
      setPasso("fim");
      toast({ title: "Pessoas", description: `Importação: ${p.criar} criadas, ${p.juntar} juntadas, ${p.ignorar} ignoradas, ${p.erros} com erro.` });
    } catch (e) {
      // uma só chamada = uma só transação: se falhou, não ficou nada gravado
      setErro(`Não foi gravado nada: ${mensagemBmg(e)}`);
    } finally {
      setOcupado(null);
      await invalidarBmg(qc, org);
    }
  };

  const linhasVisiveis = useMemo(() => (plano?.linhas ?? []).filter((l) => !filtro || l.acao === filtro), [plano, filtro]);
  const aGravar = plano ? plano.criar + plano.juntar : 0;
  const fechar = () => { if (!ocupado) aoFechar(); };

  const contagens = (p: Plano) => (
    <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Contagens">
      {(["criar", "juntar", "ignorar", "erro"] as const).map((a) => (
        <div key={a} className={`rounded-xl px-3 py-2.5 ${TOM_ACAO[a]}`}>
          <dt className="text-xs font-semibold">{a === "criar" ? "A criar" : a === "juntar" ? "A juntar" : a === "ignorar" ? "Ignoradas" : "Com erro"}</dt>
          <dd className="text-xl font-semibold" data-contagem={a}>{a === "erro" ? p.erros : p[a]}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <Dialog open onOpenChange={(a) => { if (!a) fechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" aria-busy={!!ocupado}>
        <DialogHeader>
          <DialogTitle>Importar contactos</DialogTitle>
          <DialogDescription>
            {passo === "ficheiro" ? "Passo 1 de 3 · o ficheiro (CSV ou Excel), com os nomes das colunas na 1.ª linha."
              : passo === "colunas" ? `Passo 2 de 3 · que coluna é cada campo (${nomeFicheiro}, ${matriz?.linhas.length ?? 0} linhas).`
                : passo === "previa" ? "Passo 3 de 3 · o que a importação vai fazer. Nada foi gravado ainda."
                  : "Importação concluída."}
          </DialogDescription>
        </DialogHeader>

        <div className="my-2 flex flex-col gap-4">
          {passo === "ficheiro" ? (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={idFicheiro} className="text-sm font-medium">Ficheiro</label>
                <input id={idFicheiro} type="file" accept=".csv,.xlsx,.xls,text/csv" onChange={escolherFicheiro}
                  className="text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:font-semibold file:text-primary" />
              </div>
              <p className="text-sm text-muted-foreground">
                Colunas reconhecidas: {CAMPOS_IMPORT.map((c) => c.rotulo).join(", ")}. Só o nome é obrigatório; até {MAX_LINHAS} linhas. Quem já existe (mesmo email,
                telefone ou nome + entidade) é juntado sem perder o que já tem; colaboradores ficam de fora.
              </p>
              <Button type="button" variant="outline" className="w-fit gap-1.5" onClick={() => descarregar("modelo-pessoas.csv", csvModelo())}>
                <Download className="h-4 w-4" aria-hidden="true" />Descarregar o modelo (CSV)
              </Button>
            </>
          ) : null}

          {passo === "colunas" && matriz && mapa ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {CAMPOS_IMPORT.map((c) => (
                <Campo key={c.k} rotulo={c.k === "nome" ? "Nome (obrigatório)" : c.rotulo}>{(p) => (
                  <NativeSelect {...p} value={String(mapa[c.k])}
                    options={[{ value: "-1", label: "— Não importar —" }, ...matriz.cabecalhos.map((h, i) => ({ value: String(i), label: h || `Coluna ${i + 1}` }))]}
                    onValueChange={(v) => setMapa((m) => (m ? { ...m, [c.k]: Number(v) } : m))} />
                )}</Campo>
              ))}
              <p className="text-xs text-muted-foreground sm:col-span-2">
                O papel (Decisor, Administrador, Gestor de contrato, Condómino, Porteiro, Contacto) só conta com o edifício; o edifício procura-se pelo nome na carteira.
              </p>
            </div>
          ) : null}

          {passo === "previa" && plano ? (
            <>
              {contagens(plano)}
              {plano.avisos ? <p className="text-sm text-muted-foreground">{plano.avisos} {plano.avisos === 1 ? "linha tem" : "linhas têm"} aviso.</p> : null}
              <TabelaPlano plano={plano} linhas={linhasVisiveis} filtro={filtro} aoFiltrar={setFiltro} />
            </>
          ) : null}

          {passo === "fim" && final ? (
            <>
              {contagens(final)}
              {final.erros ? (
                <Button type="button" variant="outline" className="w-fit gap-1.5"
                  onClick={() => descarregar("pessoas-com-erro.csv", csvErros(final.linhas))}>
                  <Download className="h-4 w-4" aria-hidden="true" />Descarregar as {final.erros} linhas com erro
                </Button>
              ) : null}
            </>
          ) : null}

          {ocupado ? <p role="status" className="text-sm text-muted-foreground">{ocupado}</p> : null}
          {erro ? <Alerta tom="bad" icone={TriangleAlert}><span role="alert">{erro}</span></Alerta> : null}
        </div>

        <DialogFooter>
          {passo === "fim" ? <Button type="button" onClick={aoFechar}>Fechar</Button> : (
            <>
              <Button type="button" variant="outline" onClick={fechar} disabled={!!ocupado}>Cancelar</Button>
              {passo === "colunas" ? (
                <Button type="button" onClick={previsualizar} disabled={!!ocupado} className="gap-1.5">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />Pré-visualizar
                </Button>
              ) : null}
              {passo === "previa" ? (
                <>
                  <Button type="button" variant="outline" onClick={() => setPasso("colunas")} disabled={!!ocupado}>Voltar</Button>
                  <Button type="button" onClick={gravar} disabled={!!ocupado || aGravar === 0}>{`Importar ${aGravar}`}</Button>
                </>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabelaPlano({ plano, linhas, filtro, aoFiltrar }: {
  plano: Plano; linhas: Plano["linhas"]; filtro: "" | AcaoImport; aoFiltrar: (f: "" | AcaoImport) => void;
}) {
  const n = (a: AcaoImport) => plano.linhas.filter((l) => l.acao === a).length;
  return (
    <div className="flex flex-col gap-2">
      <div className="w-56">
        <Campo rotulo="Mostrar">{(p) => (
          <NativeSelect {...p} value={filtro} onValueChange={(v) => aoFiltrar(v as "" | AcaoImport)}
            options={[{ value: "", label: `Todas (${plano.linhas.length})` }, ...(["criar", "juntar", "ignorar", "erro"] as const).map((a) => ({ value: a, label: `${ROTULO_ACAO[a]} (${n(a)})` }))]} />
        )}</Campo>
      </div>
      <div className="max-h-[40vh] overflow-auto rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))]">
        <table className="w-full text-sm">
          <caption className="sr-only">O que acontece a cada linha do ficheiro</caption>
          <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
            <tr><th scope="col" className="px-3 py-2">Linha</th><th scope="col" className="px-3 py-2">Nome</th><th scope="col" className="px-3 py-2">Ação</th><th scope="col" className="px-3 py-2">Motivo / aviso</th></tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={`${l.noFicheiro}`} className="border-t border-[var(--bmg-line,hsl(var(--border)))]" data-linha={l.noFicheiro}>
                <td className="px-3 py-1.5 tabular-nums">{l.noFicheiro}</td>
                <td className="px-3 py-1.5">{l.dados.nome ?? "—"}</td>
                <td className="px-3 py-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TOM_ACAO[l.acao]}`}>{ROTULO_ACAO[l.acao]}</span></td>
                <td className="px-3 py-1.5 text-muted-foreground">{l.motivo ?? l.aviso ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!linhas.length ? <p className="px-3 py-3 text-sm text-muted-foreground">Nenhuma linha com esta ação.</p> : null}
      </div>
    </div>
  );
}
