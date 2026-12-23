// BMG-Services (CRM → Pessoas, 23/12): «Possíveis duplicados» — a lista dos pares e, ao escolher um, a comparação lado a lado: quem
// fica, que valor fica em cada campo diferente, o que vai acontecer, «Juntar» e «Não são a mesma pessoa». Depois de gravar passa ao
// par seguinte. Os erros ficam dentro da janela; não fecha a meio de um pedido. As contas estão em duplicados.ts.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alerta } from "@/components/frota/campos";
import { cn } from "@/lib/utils";
import {
  escolhasPorOmissao, linhasComparacao, outroLado, pedidoJuntar, portalEmVigor, quemFica, textoImpedimento, textosMotivos,
  type CampoJuntar, type Escolha, type JuntarPessoas, type Lado, type LinhaComparacao, type Par,
} from "./duplicados";
import { mensagemPessoa, useJuntarPessoas, useMarcarDistintas } from "./escritaPessoas";

const LADOS: readonly Lado[] = ["a", "b"];
/** Acabados os pares seguintes, o primeiro que houver (juntar pode dar um par novo com a pessoa que ficou). */
const QUALQUER = "*";
const PESSOA: Record<Lado, string> = { a: "Pessoa 1", b: "Pessoa 2" };
const TITULO_FOCO = "rounded text-base font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function DialogoDuplicados({ pares, haMais, portalLido, aoJuntar, aoFechar }: {
  pares: readonly Par[];
  /** A base tem mais pares do que os que mandou desta vez. */
  haMais: boolean;
  portalLido: boolean;
  /** A pessoa que saiu e a que ficou (chamado antes de as pessoas voltarem a ler). */
  aoJuntar: (fica: string, sai: string) => void;
  aoFechar: () => void;
}) {
  // o par à vista é o primeiro destes que ainda existir (vazio: a lista); depois de gravar são os seguintes, pela ordem da lista
  const [candidatos, setCandidatos] = useState<readonly string[]>([]);
  // durante a gravação mostra-se o par tal como estava, mesmo que a leitura nova já não o traga
  const [emCurso, setEmCurso] = useState<{ par: Par; naLista: boolean } | null>(null);
  const [erro, setErro] = useState<{ chave: string; nomes: string; texto: string } | null>(null);
  const [focar, setFocar] = useState(0);
  const ocupado = useRef(false);
  const focoRef = useRef<HTMLHeadingElement>(null);
  const juntar = useJuntarPessoas(aoJuntar);
  const distintas = useMarcarDistintas();

  const seguinte = candidatos.map((k) => (k === QUALQUER ? pares[0] : pares.find((p) => p.chave === k))).find(Boolean) ?? null;
  const atual = emCurso ? (emCurso.naLista ? null : emCurso.par) : seguinte;
  const chaveAtual = atual?.chave ?? null;

  // ao mudar de par, voltar à lista ou acabar, o foco vai para o título do que ficou à vista
  useEffect(() => { if (focar) focoRef.current?.focus(); }, [focar]);
  const mostrar = (ks: readonly string[]) => { setCandidatos(ks); setFocar((n) => n + 1); };
  const abrir = (ks: readonly string[]) => { setErro(null); mostrar(ks); };

  const gravar = async (par: Par, naLista: boolean, pedir: () => Promise<unknown>) => {
    if (ocupado.current) return; // duplo clique: o segundo chega antes de os botões ficarem desativados
    ocupado.current = true;
    setErro(null);
    setEmCurso({ par, naLista });
    const i = pares.findIndex((p) => p.chave === par.chave);
    const depois = [...pares.slice(i + 1), ...pares.slice(0, Math.max(i, 0))].map((p) => p.chave);
    try {
      await pedir();
      mostrar(naLista ? [] : [...depois, QUALQUER]);
    } catch (e) {
      setErro({ chave: par.chave, nomes: `${par.a.nome} e ${par.b.nome}`, texto: mensagemPessoa(e) });
    } finally {
      ocupado.current = false;
      setEmCurso(null);
    }
  };
  const aJuntar = (par: Par, p: JuntarPessoas) => { void gravar(par, false, () => juntar.mutateAsync(p)); };
  const aDistinguir = (par: Par, naLista: boolean) => { void gravar(par, naLista, () => distintas.mutateAsync({ p_a: par.a.id, p_b: par.b.id })); };

  // na lista (ou se o par já não existir) diz-se de quem é o erro
  const alerta = erro ? (
    <Alerta tom="bad" icone={TriangleAlert}><span role="alert">{erro.chave === chaveAtual ? erro.texto : `${erro.nomes}: ${erro.texto}`}</span></Alerta>
  ) : null;

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ocupado.current) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" aria-busy={!!emCurso}>
        <DialogHeader>
          <DialogTitle>Possíveis duplicados</DialogTitle>
          <DialogDescription>
            {atual ? "Escolha quem fica e que dados ficam. Nada muda antes de carregar em «Juntar»."
              : "Pessoas que podem estar repetidas. Compare cada par antes de juntar."}
          </DialogDescription>
        </DialogHeader>

        {atual ? (
          <Comparacao key={atual.chave} par={atual} portalLido={portalLido} ocupado={!!emCurso} aGravar={juntar.isPending} tituloRef={focoRef} alerta={alerta}
            aoVoltar={() => abrir([])} aoJuntar={(p) => aJuntar(atual, p)} aoDistinguir={() => aDistinguir(atual, false)} />
        ) : (
          <>
            <div className="my-2 flex min-w-0 flex-col gap-3">
              <h3 ref={focoRef} tabIndex={-1} className={TITULO_FOCO}>
                {pares.length ? (pares.length === 1 ? "1 par por rever" : `${pares.length} pares por rever`) : "Não há duplicados por rever."}
              </h3>
              {pares.length ? (
                <ul aria-label="Pares por rever" className="flex flex-col gap-2.5">
                  {pares.map((p) => (
                    <ItemPar key={p.chave} par={p} ocupado={!!emCurso} aoComparar={() => abrir([p.chave])} aoDistinguir={() => aDistinguir(p, true)} />
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Se aparecerem pessoas repetidas, o aviso volta à página.</p>}
              {haMais && pares.length ? <p className="text-xs text-muted-foreground">Há mais pares: aparecem à medida que tratar destes.</p> : null}
              {alerta}
            </div>
            <DialogFooter><Button type="button" variant="outline" className="min-h-11" onClick={aoFechar} disabled={!!emCurso}>Fechar</Button></DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ um par na lista ------------------------------------------------------------------ */

const Motivos = ({ par }: { par: Par }) => (
  <span className="flex flex-wrap gap-1.5">
    {textosMotivos(par.motivos).map((t) => <span key={t} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{t}</span>)}
  </span>
);

function ItemPar({ par, ocupado, aoComparar, aoDistinguir }: { par: Par; ocupado: boolean; aoComparar: () => void; aoDistinguir: () => void }) {
  const nomes = `${par.a.nome} e ${par.b.nome}`;
  return (
    <li data-par={par.chave} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))] p-3.5">
      <div className="grid gap-2 sm:grid-cols-2">
        {LADOS.map((l) => (
          <p key={l} className="min-w-0 text-sm [overflow-wrap:anywhere]">
            <span className="block font-semibold">{par[l].nome}</span>
            <span className="block text-[13px] text-muted-foreground">{par[l].entidade ?? par[l].entidades[0] ?? "Sem entidade"}</span>
          </p>
        ))}
      </div>
      <Motivos par={par} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" onClick={aoComparar} disabled={ocupado}>Comparar{" "}<span className="sr-only">{nomes}</span></Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={aoDistinguir} disabled={ocupado}>
          Não são a mesma pessoa<span className="sr-only">: {nomes}</span>
        </Button>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ a comparação ------------------------------------------------------------------ */

function Opcao({ nome, marcada, desativada, aoEscolher, children }: {
  nome: string; marcada: boolean; desativada: boolean; aoEscolher: () => void; children: ReactNode;
}) {
  return (
    <label className={cn("flex min-h-11 min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm focus-within:ring-2 focus-within:ring-primary",
      marcada ? "border-primary bg-primary/10" : "border-[var(--bmg-line2,hsl(var(--border)))]")}>
      <input type="radio" name={nome} checked={marcada} disabled={desativada} onChange={aoEscolher} className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" />
      <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{children}</span>
    </label>
  );
}

/** De quem é o valor: à vista no telemóvel (empilhado); no ecrã largo a coluna já o diz, mas continua a ser lido. */
const DeQuem = ({ l }: { l: Lado }) => <span className="block text-xs text-muted-foreground sm:sr-only">{PESSOA[l]}{" "}</span>;

function Linha({ linha, grupo, escolha, ocupado, aoEscolher }: {
  linha: LinhaComparacao; grupo: string; escolha: Escolha | null; ocupado: boolean; aoEscolher: (e: Escolha) => void;
}) {
  if (linha.tipo === "campo" && linha.perguntar) {
    return (
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-[13px] font-semibold">{linha.rotulo}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {LADOS.map((l) => (
            <Opcao key={l} nome={grupo} marcada={escolha === l} desativada={ocupado} aoEscolher={() => aoEscolher(l)}><DeQuem l={l} />{linha[l]}</Opcao>
          ))}
          {linha.k === "notas" ? (
            <div className="sm:col-span-2"><Opcao nome={grupo} marcada={escolha === "ambas"} desativada={ocupado} aoEscolher={() => aoEscolher("ambas")}>Ficam as duas notas</Opcao></div>
          ) : null}
        </div>
      </fieldset>
    );
  }
  const soUm = linha.tipo === "campo" && !linha.a !== !linha.b;
  return (
    <div role="group" aria-label={linha.rotulo} className="min-w-0">
      <p className="mb-1 text-[13px] font-semibold">
        {linha.rotulo}{soUm ? <span className="font-normal text-muted-foreground"> · fica o que está preenchido</span> : null}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {LADOS.map((l) => (
          <p key={l} className="min-w-0 whitespace-pre-line rounded-xl bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]">
            <DeQuem l={l} />{linha[l] || <span className="text-muted-foreground">Vazio</span>}
          </p>
        ))}
      </div>
    </div>
  );
}

function Comparacao({ par, portalLido, ocupado, aGravar, tituloRef, alerta, aoVoltar, aoJuntar, aoDistinguir }: {
  par: Par;
  portalLido: boolean;
  ocupado: boolean;
  /** O pedido em curso é o de juntar. */
  aGravar: boolean;
  tituloRef: React.RefObject<HTMLHeadingElement>;
  alerta: ReactNode;
  aoVoltar: () => void;
  aoJuntar: (p: JuntarPessoas) => void;
  aoDistinguir: () => void;
}) {
  const { a, b } = par;
  const id = useId();
  // decide-se ao abrir o par: uma leitura nova a meio não troca quem fica
  const [fica, setFica] = useState<Lado>(() => quemFica(a, b));
  const [mudadas, setMudadas] = useState<Partial<Record<CampoJuntar, Escolha>>>({});
  const escolhas = { ...escolhasPorOmissao(a, b, fica), ...mudadas };
  const trocar = (l: Lado) => { setFica(l); setMudadas({}); };
  const sai = outroLado(fica);
  const impedimento = textoImpedimento(par);
  const portalPassa = portalEmVigor(par[sai]) && !portalEmVigor(par[fica]);

  return (
    <>
      <div className="my-2 flex min-w-0 flex-col gap-4">
        <button type="button" onClick={aoVoltar} disabled={ocupado} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg text-sm font-semibold text-primary disabled:opacity-50">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar aos pares
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <h3 ref={tituloRef} tabIndex={-1} className={cn(TITULO_FOCO, "[overflow-wrap:anywhere]")}>{a.nome} e {b.nome}</h3>
          <Motivos par={par} />
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-[13px] font-semibold">Quem fica</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LADOS.map((l) => (
              <Opcao key={l} nome={`${id}-fica`} marcada={fica === l} desativada={ocupado} aoEscolher={() => trocar(l)}>
                <span className="block text-xs text-muted-foreground">{PESSOA[l]}{" "}</span><span className="font-semibold">{par[l].nome}</span>
              </Opcao>
            ))}
          </div>
        </fieldset>

        {linhasComparacao(a, b, portalLido).map((x) => (
          <Linha key={x.k} linha={x} grupo={`${id}-${x.k}`} ocupado={ocupado} escolha={x.tipo === "campo" ? escolhas[x.k] : null}
            aoEscolher={(e) => { if (x.tipo === "campo") setMudadas((m) => ({ ...m, [x.k]: e })); }} />
        ))}

        {impedimento ? (
          <div id={`${id}-nota`}><Alerta tom="warn" icone={TriangleAlert}>{impedimento}</Alerta></div>
        ) : (
          <p id={`${id}-nota`} className="rounded-xl bg-muted px-3.5 py-3 text-sm [overflow-wrap:anywhere]">
            As ligações e o histórico de <strong>{par[sai].nome}</strong> ({PESSOA[sai]}) passam para <strong>{par[fica].nome}</strong> ({PESSOA[fica]})
            {portalPassa ? ", tal como o acesso ao portal" : ""}. A {PESSOA[sai]} deixa de aparecer. Daí em diante, estes dados mudam-se na ficha da
            pessoa: mudar o contacto na lead, no edifício ou no portal só preenche o que estiver vazio. <strong>Não se pode desfazer.</strong>
          </p>
        )}
        {alerta}
      </div>
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" className="min-h-11" onClick={aoDistinguir} disabled={ocupado}>Não são a mesma pessoa</Button>
        <Button type="button" className="min-h-11" aria-describedby={`${id}-nota`} disabled={ocupado || !!impedimento} onClick={() => aoJuntar(pedidoJuntar(a, b, fica, escolhas))}>
          {aGravar ? "A juntar…" : "Juntar"}
        </Button>
      </DialogFooter>
    </>
  );
}
