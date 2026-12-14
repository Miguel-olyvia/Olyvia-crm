// 14/12 (Rúben: «ter um botão para gerar a planta e o 3d do studio a partir dos documentos»). «Gerar pelos documentos» no 3D da gestão
// da obra: a Olyvia (Claude, na função obra-planta-docs) procura nos Documentos da obra a planta ou o layout, lê as divisões, as
// paredes, as portas e as janelas, e põe as peças com os produtos da obra. Antes de gravar mostra o que leu, com a confiança de cada
// parte; o gestor escolhe para que divisão vai cada uma (ou não grava) e confirma. O que a divisão tinha fica guardado e volta com
// «Repor a versão anterior». Nada corre sozinho: só com o botão.
import { useMemo, useState } from "react";
import { AlertTriangle, FileSearch, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { permDoCampo, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { podeNeg } from "../permissoes";
import { modoReal, orgDoModoReal } from "../acessosPortal";
import { divisoesDoNegocio, type DivisaoNegocio } from "../divisoesNegocio";
import { PlantaVista } from "@/pages/prototipo-estudio/PlantaVista";
import { sairam } from "@/pages/prototipo-estudio/necessidadesEstudio";
import {
  destinosDasDivisoes, escritasDaGravacao, escritasDeRepor, lerVersoes, pedirLeitura, projetoDaLeitura, resumoDasPecas,
  type Destino, type Leitura,
} from "./plantaDocumentos";

const NAO_GRAVAR = "__nao__";
const pct = (c: number) => `${Math.round(c * 100)}%`;
const nivel = (c: number) => (c >= 0.8 ? "alta" : c >= 0.5 ? "média" : "baixa");
/** As permissões que faltam para escrever estas chaves (ctx.A.campo recusa sem aviso para quem chama: verifica-se antes). */
function semPermissao(ctx: Ctx, d: Negocio, chaves: readonly string[]): string | null {
  for (const k of chaves) {
    const p = permDoCampo(k);
    if (p && !podeNeg(ctx.S.role, p)) return k === "diag_tipo_area" ? "Para juntar uma divisão nova ao negócio é preciso poder preencher a visita." : "Falta a permissão para gravar esta parte do negócio.";
  }
  if (d.fase === 2 && !podeNeg(ctx.S.role, "visita.preencher")) return "Na fase da visita, só quem preenche a visita pode gravar a planta.";
  return null;
}
const dataHora = (ms: number) => new Date(ms).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** O botão (só para quem planeia a obra, com a base ligada) e a janela. `div` é a divisão que está à vista (para repor a versão dela). */
export function PlantaPelosDocumentos({ ctx, d, div, rotulo = "Gerar pelos documentos" }: { ctx?: Ctx; d: Negocio; div: DivisaoNegocio; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  if (!ctx || !modoReal() || !podeNeg(ctx.S.role, "obra.planear")) return null;
  return (
    <>
      <Button type="button" variant="outline" className="min-h-[44px] rounded-full" onClick={() => setAberto(true)}>
        <FileSearch className="mr-1.5 h-4 w-4" aria-hidden="true" />{rotulo}
      </Button>
      {aberto && <JanelaDocumentos ctx={ctx} d={d} div={div} fechar={() => setAberto(false)} />}
    </>
  );
}

type Fase = { k: "inicio" } | { k: "a_ler" } | { k: "erro"; msg: string } | { k: "lido"; r: Leitura } | { k: "gravado"; nomes: string[] } | { k: "reposto"; em: number };

function JanelaDocumentos({ ctx, d, div, fechar }: { ctx: Ctx; d: Negocio; div: DivisaoNegocio; fechar: () => void }) {
  const [fase, setFase] = useState<Fase>({ k: "inicio" });
  const versoes = lerVersoes(d.f, div.prefixo);
  const ler = async () => {
    const org = orgDoModoReal();
    if (!org) { setFase({ k: "erro", msg: "Sem a empresa da conta: entre outra vez na Olyvia." }); return; }
    setFase({ k: "a_ler" });
    try { setFase({ k: "lido", r: await pedirLeitura(org, d) }); }
    catch (e) { setFase({ k: "erro", msg: e instanceof Error ? e.message : "Não foi possível ler os documentos." }); }
  };
  const repor = () => {
    const w = escritasDeRepor(d.f, div);
    if (!w) return;
    const falta = semPermissao(ctx, d, w.map(([k]) => k));
    if (falta) { setFase({ k: "erro", msg: falta }); return; }
    ctx.run(() => { for (const [k, v] of w) ctx.A.campo(d.id, k, v); });
    setFase({ k: "reposto", em: versoes[0].em });
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && fase.k !== "a_ler") fechar(); }}>
      <DialogContent closeLabel="Fechar" className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Gerar a planta e o 3D pelos documentos</DialogTitle>
          <DialogDescription>A Olyvia procura a planta nos documentos da obra e monta o Estúdio com os produtos da obra. Nada se grava sem confirmar.</DialogDescription>
        </DialogHeader>

        {fase.k === "inicio" && (
          <div className="space-y-4">
            <ul className="list-disc space-y-1 pl-5 text-[15px] text-muted-foreground">
              <li>Lê os PDF e as fotografias dos Documentos (até 20). Vídeos e PowerPoint ficam de fora.</li>
              <li>Tira as paredes com as medidas, as portas e as janelas, e põe as peças no sítio.</li>
              <li>Liga cada peça a um produto da obra (Necessidades, orçamento e encomenda).</li>
              <li>Se não encontrar uma planta, diz. Não inventa.</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-[44px]" onClick={() => void ler()}><FileSearch className="mr-1.5 h-4 w-4" aria-hidden="true" />Ler os documentos</Button>
              {versoes.length > 0 && (
                <Button type="button" variant="outline" className="min-h-[44px]" onClick={repor}>
                  <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Repor a versão de {dataHora(versoes[0].em)}
                </Button>
              )}
            </div>
            {versoes.length > 0 && <p className="text-sm text-muted-foreground">Repor volta a pôr a planta e o 3D que a {div.nome.toLowerCase()} tinha. A atual fica guardada.</p>}
          </div>
        )}

        {fase.k === "a_ler" && (
          <p role="status" className="flex items-center gap-2 py-6 text-[15px] text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />A ler os documentos. Pode levar um a dois minutos.
          </p>
        )}

        {fase.k === "erro" && (
          <div className="space-y-3">
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{fase.msg}</p>
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => void ler()}>Tentar de novo</Button>
          </div>
        )}

        {fase.k === "lido" && <Resultado ctx={ctx} d={d} r={fase.r} gravado={(nomes) => setFase({ k: "gravado", nomes })} erro={(msg) => setFase({ k: "erro", msg })} cancelar={fechar} />}

        {fase.k === "gravado" && (
          <div className="space-y-3">
            <p role="status" className="rounded-xl bg-primary/10 px-4 py-3 text-[15px]">
              <b className="font-medium">Gravado.</b> {fase.nomes.length === 1 ? `A ${fase.nomes[0].toLowerCase()} tem` : `${fase.nomes.join(", ")} têm`} a planta e o 3D novos. O que havia antes fica em «Repor a versão».
            </p>
            <Button type="button" className="min-h-[44px]" onClick={fechar}>Ver o 3D</Button>
          </div>
        )}

        {fase.k === "reposto" && (
          <div className="space-y-3">
            <p role="status" className="rounded-xl bg-primary/10 px-4 py-3 text-[15px]">
              <b className="font-medium">Reposto.</b> A {div.nome.toLowerCase()} voltou à versão de {dataHora(fase.em)}. A que estava fica guardada.
            </p>
            <Button type="button" className="min-h-[44px]" onClick={fechar}>Ver o 3D</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Lidos({ r }: { r: Leitura }) {
  const doc = (i: number) => r.documentos.find((x) => x.indice === i);
  return (
    <details className="rounded-xl border border-border px-4 py-2 text-sm">
      <summary className="min-h-[44px] cursor-pointer content-center font-medium">Documentos lidos: {r.lidos.length}{r.fora.length ? ` · ${r.fora.length} ficaram de fora` : ""}</summary>
      <ul className="space-y-1 pb-2">
        {r.lidos.map((x) => (
          <li key={x.id} className="break-words"><b className="font-medium">{x.indice}. {x.nome}</b>{doc(x.indice) ? <span className="text-muted-foreground"> · {doc(x.indice)!.o_que_tem}</span> : null}</li>
        ))}
        {r.fora.map((x) => <li key={x.nome} className="break-words text-muted-foreground">{x.nome} · {x.porque}</li>)}
      </ul>
    </details>
  );
}

export function Resultado({ ctx, d, r, gravado, erro, cancelar }: { ctx: Ctx; d: Negocio; r: Leitura; gravado: (nomes: string[]) => void; erro: (msg: string) => void; cancelar: () => void }) {
  const divs = divisoesDoNegocio(d.f, d.linha);
  const podeJuntar = podeNeg(ctx.S.role, "visita.preencher");
  const iniciais = useMemo(() => destinosDasDivisoes(r.divisoes, d).map((x) => (x.nova && !podeJuntar ? null : x)), [r, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [destinos, setDestinos] = useState<(Destino | null)[]>(iniciais);
  const lidos = useMemo(() => r.divisoes.map((v, i) => (destinos[i] ? projetoDaLeitura(v, d, destinos[i]!) : null)), [r, d, destinos]);
  if (!r.planta_encontrada || !r.divisoes.length) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-xl bg-muted/60 px-4 py-3 text-[15px]"><b className="font-medium">Não encontrei uma planta nos documentos.</b> {r.resumo}</p>
        {r.nao_percebido && <p className="text-sm text-muted-foreground">{r.nao_percebido}</p>}
        <Lidos r={r} />
        <Button type="button" variant="outline" className="min-h-[44px]" onClick={cancelar}>Fechar</Button>
      </div>
    );
  }
  // as opções de destino de cada divisão lida: as do negócio, a nova proposta (se a pessoa pode juntar divisões) e «Não gravar»
  const opcoes = (i: number): Destino[] => {
    const base: Destino[] = divs.map((x) => ({ nome: x.nome, prefixo: x.prefixo, nova: false }));
    const proposta = iniciais[i] ?? destinosDasDivisoes(r.divisoes, d)[i];
    return proposta.nova && podeJuntar ? [...base, proposta] : base;
  };
  const repetidos = new Set(destinos.filter(Boolean).map((x) => x!.nome).filter((n, i, a) => a.indexOf(n) !== i));
  const aGravar = lidos.map((x, i) => (x && x.valida && destinos[i] ? { destino: destinos[i]!, projeto: x.projeto } : null)).filter(Boolean) as { destino: Destino; projeto: import("@/pages/prototipo-estudio/necessidadesEstudio").Projeto }[];
  const gravar = () => {
    const { escritas, gravadas, falhadas } = escritasDaGravacao(d, aGravar);
    if (falhadas.length || !gravadas.length) { erro(`Não foi possível juntar ${falhadas.join(", ") || "a divisão"} ao negócio. Nada foi gravado.`); return; }
    const falta = semPermissao(ctx, d, escritas.map(([k]) => k));
    if (falta) { erro(`${falta} Nada foi gravado.`); return; }
    ctx.run(() => { for (const [k, v] of escritas) ctx.A.campo(d.id, k, v); });
    gravado(gravadas);
  };
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-[15px]">{r.resumo}</p>
        {r.nao_percebido && <p className="text-sm text-muted-foreground"><b className="font-medium text-foreground">O que não percebi:</b> {r.nao_percebido}</p>}
        <Lidos r={r} />
      </div>
      {r.divisoes.map((v, i) => {
        const x = lidos[i], doc = r.lidos.find((y) => y.indice === v.documento);
        const ops = opcoes(i), atual = destinos[i];
        const confPecas = v.pecas.length ? Math.min(...v.pecas.map((p) => p.confianca)) : null;
        return (
          <section key={i} aria-label={`Divisão lida: ${v.nome}`} className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold">{v.nome}</h3>
                <p className="break-words text-sm text-muted-foreground">{doc ? `De «${doc.nome}»` : `Do documento ${v.documento}`}{v.pagina ? `, página ${v.pagina}` : ""}</p>
              </div>
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="text-muted-foreground">Gravar em</span>
                <select className="min-h-[44px] max-w-full rounded-lg border border-border bg-background px-3 text-[15px]" value={atual ? atual.nome : NAO_GRAVAR}
                  onChange={(e) => { const n = e.target.value; setDestinos((ds) => ds.map((y, j) => (j !== i ? y : n === NAO_GRAVAR ? null : ops.find((o) => o.nome === n) ?? null))); }}>
                  {ops.map((o) => <option key={o.nome} value={o.nome}>{o.nova ? `${o.nome} (nova)` : o.nome}</option>)}
                  <option value={NAO_GRAVAR}>Não gravar</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <Confianca rotulo="Paredes" c={v.confianca_paredes} />
              {confPecas != null && <Confianca rotulo="Peças" c={confPecas} />}
              <Confianca rotulo="Produtos" c={v.confianca_produtos} />
            </div>
            {x ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <PlantaVista planta={x.projeto.antes} titulo="Antes: como está" />
                    <p className="text-sm text-muted-foreground">{resumoDasPecas(x.projeto.antes) || "Só as paredes"}</p>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <PlantaVista planta={x.projeto.depois} titulo="Depois: como vai ficar" fantasmas={sairam(x.projeto)} />
                    <p className="text-sm text-muted-foreground">{resumoDasPecas(x.projeto.depois) || "Só as paredes"}</p>
                  </div>
                </div>
                <Pecas v={v} />
                {[...x.avisos, ...v.notas].length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {[...x.avisos, ...v.notas].map((n, k) => <li key={k} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" /><span>{n}</span></li>)}
                  </ul>
                )}
              </>
            ) : <p className="text-sm text-muted-foreground">Esta divisão não se grava.</p>}
            {atual && repetidos.has(atual.nome) && <p role="alert" className="text-sm text-destructive">Duas divisões lidas vão para a {atual.nome.toLowerCase()}. Escolha outra para uma delas.</p>}
          </section>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-[44px]" disabled={!aGravar.length || repetidos.size > 0} onClick={gravar}>
          Confirmar e gravar{aGravar.length > 1 ? ` (${aGravar.length})` : ""}
        </Button>
        <Button type="button" variant="outline" className="min-h-[44px]" onClick={cancelar}>Cancelar</Button>
      </div>
      <p className="text-sm text-muted-foreground">Ao gravar, a planta e o 3D que cada divisão tinha ficam guardados e podem ser repostos.</p>
    </div>
  );
}

function Confianca({ rotulo, c }: { rotulo: string; c: number }) {
  const n = nivel(c);
  return (
    <span className={cn("rounded-full px-3 py-1", n === "alta" ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : n === "média" ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-destructive/10 text-destructive")}>
      {rotulo}: confiança {n} ({pct(c)})
    </span>
  );
}

function Pecas({ v }: { v: Leitura["divisoes"][number] }) {
  if (!v.pecas.length) return null;
  const est = { novo: "Nova", fica: "Fica", sai: "Sai" } as const;
  return (
    <details className="rounded-xl border border-border px-4 py-2 text-sm">
      <summary className="min-h-[44px] cursor-pointer content-center font-medium">As peças lidas ({v.pecas.length})</summary>
      <ul className="space-y-1 pb-2">
        {v.pecas.map((p, k) => (
          <li key={k} className="break-words">
            <b className="font-medium">{est[p.estado]}</b> · {p.nome || p.tipo} · {Math.round(p.w)}×{Math.round(p.h)} cm
            {p.produtoNome ? <span className="text-muted-foreground"> · {p.produtoNome}</span> : <span className="text-muted-foreground"> · sem produto da obra</span>}
            <span className="text-muted-foreground"> · {pct(p.confianca)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
