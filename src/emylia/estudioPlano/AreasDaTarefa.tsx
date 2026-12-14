// 2/12 (Rúben, Schroeder 1050: «a demolição e remoção é uma linha de serviço no Gantt e está certo, mas no detalhe deve permitir associar
// divisões da casa, porque temos casas de banho, quartos etc., e queremos ter detalhado a área da casa que se refere e a duração e
// medidas»; «e o mesmo para todas as outras tarefas da fase 1»; «caso estejam selecionadas divisões, as microtarefas como secção
// desaparecem e cada uma das áreas fica com as microtarefas, com dropdown para esconder e mostrar»; «melhora a UI, está tudo cinza»).
// No painel da tarefa: as áreas da casa onde ela se faz (tocar junta ou tira) e, em cada uma, os dias no plano, as horas (sem elas,
// repartem-se pelo chão), a medida, a nota e as microtarefas dela. Só nesta obra.
import { EscolherQuem } from "../equipa/EscolherQuem";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Home, ListChecks, Minus, Plus, RotateCcw, Scissors } from "lucide-react";
import { TECS, nfmt, type AreaTarefa, type Negocio } from "../motor";
import { porqueNaoSepara } from "../separarPlano";
import { opcaoDe, quemPorEquipas } from "../equipa/OpcoesTecnicos";
import { cn } from "@/lib/utils";
import type { Ctx } from "../pecas";
import { dataCurta } from "../planoObra";
import { diasDasAreas, horasNasAreas, medidasDasAreas } from "../casa/areasDaTarefa";
import { diasSemTrabalho, extensaoDasPartes } from "../partesBarra";
import { FasesDaBarra } from "./FasesDaBarra";
import { useDentroDeSecao } from "./SecaoTarefa";
import { MicrotarefasTarefa } from "../estudioObra/MicrotarefasTarefa";
import { listaMicro, porRepartir } from "../microtarefas";

const num = (s: string): number | null => { const v = Number(s.replace(",", ".").trim()); return s.trim() && Number.isFinite(v) && v >= 0 ? v : null; };
const m2 = (x: number | null | undefined) => (x == null ? "—" : `${nfmt(Math.round(x * 10) / 10)} m²`);
const um = (x: number) => nfmt(Math.round(x * 10) / 10);

export function AreasDaTarefa({ ctx, d, ti, mexe, cor, dias }: { ctx: Ctx; d: Negocio; ti: number; mexe: boolean; cor: string; dias?: Date[] }) {
  const p = d.obra.plano, t = p?.tasks[ti];
  const medidas = useMemo(() => medidasDasAreas(d), [d.f, d.linha]); // eslint-disable-line react-hooks/exhaustive-deps
  // 14/12: dentro da secção «Onde se faz» do painel, o título é o da secção
  const dentro = useDentroDeSecao();
  const [aEditar, setAEditar] = useState<{ nome: string; campo: "h" | "m2" | "nota"; v: string } | null>(null);
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const [comNota, setComNota] = useState<ReadonlySet<string>>(new Set());
  // 14/12 (Rúben: «agora falta escolher divisões»): juntar uma divisão que não está no negócio (escrita à mão)
  const [outra, setOutra] = useState<string | null>(null);
  // as áreas escolhidas antes de as microtarefas irem para dentro delas: repartem-se ao abrir (uma vez)
  // (a lista que se mostra: numa tarefa começada pode ainda não estar fixada na obra)
  const porDividir = mexe && !!t && !!p && porRepartir(t, listaMicro(t, ctx.S, p));
  useEffect(() => {
    if (porDividir && t?.areas) ctx.run(() => { ctx.A.areasDaTarefa(d.id, ti, t.areas!); });
  }, [porDividir, ti]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !t) return null;
  const L = t.areas ?? [];
  // 14/12 (Rúben: «agora falta escolher divisões»): quem planeia escolhe sempre, mesmo numa casa com uma divisão só ou nenhuma no
  // negócio (antes, só numa casa com mais de uma). As escolhas: as divisões do negócio e as que já estão noutras tarefas do plano
  // (ex.: as zonas do Infraspeak), e «Outra divisão» para escrever uma nova. Quem só lê vê as escolhidas, se houver.
  if (!mexe && !L.length) return null;
  const opcoes = opcoesDeDivisao(medidas.map((m) => m.nome), p.tasks.filter((_, i) => i !== ti).flatMap((x) => (x.areas ?? []).map((a) => a.nome)));
  const tem = (n: string) => L.some((a) => a.nome === n);
  const gravar = (novas: AreaTarefa[]) => ctx.run(() => { ctx.A.areasDaTarefa(d.id, ti, novas); });
  const lugar = (n: string) => { const i = opcoes.indexOf(n); return i < 0 ? opcoes.length : i; };
  const trocar = (n: string) => gravar(tem(n) ? L.filter((a) => a.nome !== n) : [...L, { nome: n }].sort((a, b) => lugar(a.nome) - lugar(b.nome)));
  const juntarOutra = () => {
    const n = (outra ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    setOutra(null);
    if (!n) return;
    const ja = [...opcoes, ...L.map((a) => a.nome)].find((x) => x.toLocaleLowerCase("pt-PT") === n.toLocaleLowerCase("pt-PT"));
    if (ja && tem(ja)) return;
    trocar(ja ?? n);
  };
  const horas = horasNasAreas(t, medidas), noPlano = diasDasAreas(t, medidas);
  const somaMao = L.reduce((a, x) => a + (x.h ?? 0), 0);
  const micro = t.micro ?? [];
  const mudarArea = (nome: string, fn: (a: AreaTarefa) => AreaTarefa) => gravar(L.map((a) => (a.nome === nome ? fn(a) : a)));
  const tirarCampo = (a: AreaTarefa, campo: "h" | "m2" | "nota" | "de"): AreaTarefa => {
    const x: AreaTarefa = { ...a };
    delete x[campo];
    if (campo === "de") delete x.dias;
    return x;
  };
  const fechar = () => {
    if (!aEditar) return;
    const { nome, campo, v } = aEditar;
    setAEditar(null);
    mudarArea(nome, (a) => {
      if (campo === "nota") return v.trim() ? { ...a, nota: v.trim() } : tirarCampo(a, "nota");
      const n = num(v);
      return n == null ? tirarCampo(a, campo) : { ...a, [campo]: n };
    });
  };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAEditar(null); (e.target as HTMLInputElement).blur(); }
  };
  const casaToda = mexe && opcoes.length > 1 && opcoes.some((n) => !tem(n));
  // dentro da secção do painel (sem a linha do título), «Casa toda» vai no fim das divisões
  const botaoCasaToda = casaToda ? (
    <button type="button" onClick={() => gravar([...L, ...opcoes.filter((n) => !tem(n)).map((nome) => ({ nome }))].sort((a, b) => lugar(a.nome) - lugar(b.nome)))}
      className="min-h-11 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10">Casa toda</button>
  ) : null;
  const dataDe = (k: number) => { const x = dias?.[t.dia + k]; return x ? dataCurta(x) : `dia ${k + 1}`; };

  return (
    <section aria-labelledby={`areas-${ti}`} className="space-y-3">
      <div className={cn("flex items-center justify-between gap-2", dentro && "sr-only")}>
        <h3 id={`areas-${ti}`} className={cn("flex items-center gap-1.5 text-sm font-semibold", dentro && "sr-only")}><Home className="h-4 w-4 text-primary" aria-hidden="true" />Onde se faz</h3>
        {!dentro && botaoCasaToda}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="As áreas da casa">
        {opcoes.filter((n) => mexe || tem(n)).map((nome) => ({ nome })).map((m) => {
          const on = tem(m.nome);
          return (
            <button key={m.nome} type="button" aria-pressed={on} disabled={!mexe} onClick={() => trocar(m.nome)}
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-all",
                on ? "border-transparent text-white shadow-sm" : "border-transparent bg-botao-suave text-foreground hover:-translate-y-0.5 hover:bg-botao-suave-hover",
                !mexe && "hover:translate-y-0")} style={on ? { background: cor } : undefined}>
              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}{m.nome}
            </button>
          );
        })}
        {L.filter((a) => !opcoes.includes(a.nome)).map((a) => (
          <button key={a.nome} type="button" aria-pressed disabled={!mexe} onClick={() => trocar(a.nome)} title="Não está nas divisões do negócio"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed border-primary px-3 text-sm font-medium text-primary">{a.nome}</button>
        ))}
        {mexe && (outra == null ? (
          <button type="button" onClick={() => setOutra("")}
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-dashed border-transparent px-3 text-sm font-medium text-muted-foreground hover:text-primary bg-botao-suave hover:bg-botao-suave-hover">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />Outra divisão
          </button>
        ) : (
          <form className="flex min-w-0 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); juntarOutra(); }}>
            <input autoFocus value={outra} maxLength={40} aria-label="Nome da divisão" placeholder="Ex.: WC Suite" onChange={(e) => setOutra(e.target.value)} onBlur={juntarOutra}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOutra(null); } }}
              className="h-11 w-40 min-w-0 rounded-full border border-input bg-background px-3 text-base sm:text-sm" />
          </form>
        ))}
        {dentro && botaoCasaToda}
      </div>

      {L.length > 0 ? (
        <ul className="space-y-2.5">
          {L.map((a) => {
            const md = medidas.find((m) => m.nome === a.nome), hh = horas.find((x) => x.nome === a.nome), pl = noPlano.find((x) => x.nome === a.nome);
            const minhas = micro.filter((m) => m.area === a.nome), aberta = abertas.has(a.nome);
            const hMinhas = minhas.reduce((s, m) => s + (m.h ?? 0), 0);
            const hVal = hh?.h ?? 0, medida = a.m2 ?? md?.chao ?? null;
            const editaH = aEditar?.nome === a.nome && aEditar.campo === "h", editaM = aEditar?.nome === a.nome && aEditar.campo === "m2", editaN = aEditar?.nome === a.nome && aEditar.campo === "nota";
            const passoH = (s: number) => mudarArea(a.nome, (x) => ({ ...x, h: Math.max(0, Math.round((hVal + s) * 2) / 2) }));
            return (
              <li key={a.nome} className="overflow-hidden rounded-2xl cartao">
                <div className="flex">
                  <span aria-hidden="true" className="w-1.5 shrink-0" style={{ background: cor }} />
                  <div className="min-w-0 flex-1 space-y-3 p-3">
                    {/* o nome e quando, no plano */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className="text-base font-semibold">{a.nome}</p>
                      {pl && (
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums" style={{ background: `color-mix(in srgb, ${cor} 14%, transparent)`, color: cor }}>
                          {dataDe(pl.de)}{pl.dias > 1 ? ` a ${dataDe(pl.de + pl.dias - 1)}` : ""} · {pl.dias} {pl.dias === 1 ? "dia" : "dias"}
                          {pl.mao && mexe && <button type="button" onClick={() => mudarArea(a.nome, (x) => tirarCampo(x, "de"))} aria-label={`Repor os dias de ${a.nome} pelas horas`} title="Repor (seguir as horas)" className="-mr-1 ml-0.5 grid h-5 w-5 place-items-center rounded-full hover:bg-black/10"><RotateCcw className="h-3 w-3" aria-hidden="true" /></button>}
                        </span>
                      )}
                    </div>
                    {/* as medidas da planta */}
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      <span className="rounded-full bg-muted px-2.5 py-1">Chão <b className="font-semibold tabular-nums">{m2(md?.chao)}</b></span>
                      <span className="rounded-full bg-muted px-2.5 py-1">Paredes <b className="font-semibold tabular-nums">{m2(md?.paredes)}</b></span>
                    </div>
                    {/* as horas e a medida desta tarefa nesta área */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl cartao p-2">
                        <p className="text-xs font-medium text-muted-foreground">Horas{hh?.auto && !editaH ? <span className="ml-1 rounded bg-muted px-1 text-[10px] font-normal">auto</span> : null}</p>
                        <div className="mt-1 flex items-center gap-1">
                          {mexe && <button type="button" disabled={hVal <= 0} onClick={() => passoH(-0.5)} aria-label={`Menos meia hora em ${a.nome}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-transparent hover:bg-botao-suave-hover disabled:opacity-30 bg-botao-suave"><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                          <input inputMode="decimal" disabled={!mexe} aria-label={`Horas em ${a.nome}`} value={editaH ? aEditar!.v : um(hVal)}
                            onFocus={(e) => { setAEditar({ nome: a.nome, campo: "h", v: um(hVal) }); e.target.select(); }}
                            onChange={(e) => setAEditar({ nome: a.nome, campo: "h", v: e.target.value })} onBlur={fechar} onKeyDown={tecla}
                            className="h-8 w-full min-w-0 rounded-lg bg-transparent text-center text-lg font-semibold tabular-nums text-foreground outline-none focus:bg-muted/60" />
                          {mexe && <button type="button" onClick={() => passoH(0.5)} aria-label={`Mais meia hora em ${a.nome}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-transparent hover:bg-botao-suave-hover bg-botao-suave"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                        </div>
                        <p className="mt-0.5 text-center text-[11px] text-muted-foreground">{hVal > 0 ? `≈ ${um(hVal / 8)} ${hVal / 8 === 1 ? "dia" : "dias"} de uma pessoa` : "sem horas"}</p>
                      </div>
                      <div className="rounded-xl cartao p-2">
                        <p className="text-xs font-medium text-muted-foreground">Medida{a.m2 == null && !editaM ? <span className="ml-1 rounded bg-muted px-1 text-[10px] font-normal">do chão</span> : null}</p>
                        <div className="mt-1 flex items-center gap-1">
                          <input inputMode="decimal" disabled={!mexe} aria-label={`Medida em ${a.nome} (m²)`} value={editaM ? aEditar!.v : medida != null ? um(medida) : ""} placeholder="—"
                            onFocus={(e) => { setAEditar({ nome: a.nome, campo: "m2", v: medida != null ? um(medida) : "" }); e.target.select(); }}
                            onChange={(e) => setAEditar({ nome: a.nome, campo: "m2", v: e.target.value })} onBlur={fechar} onKeyDown={tecla}
                            className="h-8 w-full min-w-0 rounded-lg bg-transparent text-center text-lg font-semibold tabular-nums text-foreground outline-none focus:bg-muted/60" />
                          <span className="shrink-0 text-sm text-muted-foreground">m²</span>
                        </div>
                        <p className="mt-0.5 text-center text-[11px] text-muted-foreground">{a.m2 != null ? "escrita à mão" : "pela planta"}</p>
                      </div>
                    </div>
                    {/* a nota */}
                    {a.nota || editaN || comNota.has(a.nome) ? (
                      <input autoFocus={comNota.has(a.nome) && !a.nota} disabled={!mexe} value={editaN ? aEditar!.v : a.nota ?? ""} placeholder="O que se faz aqui (ex.: só o pavimento)" aria-label={`O que se faz em ${a.nome}`} maxLength={200}
                        onFocus={() => setAEditar({ nome: a.nome, campo: "nota", v: a.nota ?? "" })} onChange={(e) => setAEditar({ nome: a.nome, campo: "nota", v: e.target.value })}
                        onBlur={() => { fechar(); setComNota((S) => { const n = new Set(S); n.delete(a.nome); return n; }); }} onKeyDown={tecla}
                        className="h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground" />
                    ) : mexe ? (
                      <button type="button" onClick={() => setComNota((S) => new Set(S).add(a.nome))} className="text-sm font-medium text-primary hover:underline">+ O que se faz aqui</button>
                    ) : null}
                    {/* 3/12 (Rúben: «o mesmo para as divisões»): as fases da divisão, com dias sem trabalho entre elas, na mesma linha do Gantt */}
                    {pl && (mexe || pl.partes) && (
                      <FasesDaBarra partes={pl.partes} dur={pl.dias} nome={a.nome} cor={cor} titulo={`Fases em ${a.nome}`} mexe={mexe}
                        dataDe={(k) => dataDe(pl.de + k)}
                        guardar={(P) => ctx.run(() => {
                          const ext = P ? extensaoDasPartes(P) : Math.max(1, pl.dias - diasSemTrabalho(pl.dias, pl.partes));
                          // a divisão passa do fim da tarefa: a tarefa estica (a última fase dela leva a mudança)
                          if (pl.de + ext > t.dur) ctx.A.ajustarTarefa(d.id, ti, { dur: pl.de + ext });
                          ctx.A.areasDaTarefa(d.id, ti, L.map((x) => {
                            if (x.nome !== a.nome) return x;
                            const { partes: _p, ...r } = x;
                            return { ...r, de: pl.de, dias: ext, ...(P ? { partes: P } : {}) };
                          }));
                        })} />
                    )}
                    {/* 2/12 (Rúben: «associar um técnico a tudo, opcionalmente»; «super flexíveis»): quem faz esta divisão e tirá-la para uma tarefa própria */}
                    {mexe && (() => {
                      const quem = [...new Set(minhas.flatMap((m) => m.tecs ?? []))];
                      const todas = minhas.length > 0 && minhas.every((m) => JSON.stringify([...(m.tecs ?? [])].sort()) === JSON.stringify([...(minhas[0].tecs ?? [])].sort()));
                      const valor = !minhas.length ? "" : todas ? opcaoDe(minhas[0].tecs ?? []) ?? "varios" : "varios";
                      const nao = porqueNaoSepara(p, ti, a.nome);
                      return (
                        <div className="flex flex-wrap items-center gap-2">
                          {minhas.length > 0 && (
                            <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                              <span className="shrink-0 font-medium">Quem faz</span>
                              {/* 3/12 (Rúben: «mais bonito e permitir selecionar vários»): a janela com as equipas, para marcar várias pessoas */}
                              <EscolherQuem tecs={todas ? minhas[0].tecs ?? [] : quem} tecTarefa={t.tec} nome={a.nome} className="h-9 min-w-0 flex-1 justify-start rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                                escolher={(x) => ctx.run(() => { ctx.A.microtarefas(d.id, ti, { k: "quemArea", area: a.nome, tecs: x }); })}
                                gatilho={<span className="min-w-0 truncate">{valor === "" ? (t.tec ? `${TECS.find((x) => x.id === t.tec)?.n ?? "O técnico"} (o da tarefa)` : "O técnico da tarefa") : quemPorEquipas(todas ? minhas[0].tecs ?? [] : quem)}</span>} />
                            </div>
                          )}
                          {L.length > 1 && (
                            <button type="button" disabled={!!nao} title={nao ?? "A divisão sai desta tarefa e fica numa tarefa só dela, com as horas, os dias e as microtarefas"}
                              onClick={() => ctx.run(() => { ctx.A.separarDivisaoPlano(d.id, ti, a.nome); })}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-transparent px-3 text-sm font-medium hover:bg-botao-suave-hover disabled:opacity-40 bg-botao-suave">
                              <Scissors className="h-4 w-4" aria-hidden="true" />Tarefa própria
                            </button>
                          )}
                        </div>
                      );
                    })()}
                    {/* as microtarefas desta área (abrir e fechar) */}
                    {minhas.length > 0 && (
                      <div className="rounded-xl cartao">
                        <button type="button" aria-expanded={aberta} onClick={() => setAbertas((S) => { const n = new Set(S); if (n.has(a.nome)) n.delete(a.nome); else n.add(a.nome); return n; })}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium hover:bg-muted/50">
                          <ListChecks className="h-4 w-4 shrink-0" style={{ color: cor }} aria-hidden="true" />
                          <span className="min-w-0 flex-1">Microtarefas <span className="font-normal text-muted-foreground">· {minhas.length}{hMinhas > 0 ? ` · ${um(hMinhas)} h` : ""}</span></span>
                          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !aberta && "-rotate-90")} aria-hidden="true" />
                        </button>
                        {aberta && <div className="border-t border-border p-2"><MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe={mexe && t.exec?.estado !== "validada"} cor={cor} dias={dias} area={a.nome} compacto /></div>}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Toque nas áreas onde esta tarefa se faz. Cada uma fica com os seus dias, horas, medida e microtarefas.</p>}
      {L.length > 0 && (
        <p className={cn("text-xs tabular-nums", somaMao > t.h + 0.01 ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground")} role="status">
          {somaMao > t.h + 0.01 ? `As áreas somam ${nfmt(somaMao)} h e a tarefa tem ${nfmt(t.h)} h. As microtarefas acertam as horas da tarefa.`
            : `${nfmt(t.h)} h da tarefa por ${L.length} ${L.length === 1 ? "área" : "áreas"}. As horas «auto» repartem-se pelo chão. No Gantt, abra a tarefa para mexer nos dias de cada área.`}
        </p>
      )}
    </section>
  );
}

/** 14/12: as divisões que se podem escolher numa tarefa: as do negócio e, a seguir, as que já estão noutras tarefas do plano (sem repetir,
 *  sem olhar a maiúsculas). */
export function opcoesDeDivisao(doNegocio: readonly string[], doPlano: readonly string[]): string[] {
  const vistos = new Set<string>(), L: string[] = [];
  for (const n of [...doNegocio, ...doPlano]) {
    const k = n.trim().toLocaleLowerCase("pt-PT");
    if (!k || vistos.has(k)) continue;
    vistos.add(k);
    L.push(n.trim());
  }
  return L;
}
