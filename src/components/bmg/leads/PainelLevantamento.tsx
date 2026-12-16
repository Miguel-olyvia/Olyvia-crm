// BMG-Services (fase 2): a ficha de levantamento (lLevant do protótipo), por serviço: só aparecem as secções dos serviços pedidos
// (S3 Limpeza: zonas e operação; S2 Manutenção: as 6 áreas e 18 sistemas; S4 Concierge: postos), mais o FM (sempre), o transversal
// e as fotografias legendadas. O anel e o «Falta: …» vêm do servidor (bmg_op_ficha_itens). Guardar envia as partes visíveis
// (bmg_guardar_levantamento substitui cada parte enviada). Com a proposta apresentada ou a lead fechada, a ficha fica só de leitura.
import { useMemo, useState } from "react";
import { Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Anel } from "../pecas";
import { useGuardarLevantamento } from "@/hooks/bmg/useLeads";
import type { FichaParaGuardar, FotoLevantamento, Levantamento, SistemaLevantamento, TarefaFm, ZonaLevantamento } from "@/hooks/bmg/tiposF2";
import { Bloco, CAMPO, Campo, Grelha, Regra, nulo, num, txt } from "./pecasLead";
import { NIVEIS } from "./regrasLeads";
import type { PropsPainel } from "./PainelResumo";

const TAREFAS_FM = ["Vistorias ao edifício", "Reuniões com o cliente", "Relatórios mensais", "Gestão de fornecedores", "Auditorias de serviço"];
const CENARIOS = [{ v: "1", l: "1 · pouco mobiliário" }, { v: "2", l: "2 · muito mobiliário" }, { v: "3", l: "3 · só pós-obra" }];

type Txt<T> = { [K in keyof T]: string };
type ZonaT = Txt<Omit<ZonaLevantamento, "id">>;
type TarefaT = Txt<Omit<TarefaFm, "id">>;
type SistemaT = Txt<Omit<SistemaLevantamento, "area" | "rotulo">> & { area: string; rotulo: string };

const OPER: [keyof Levantamento["oper"], string][] = [
  ["utilizadores", "N.º de utilizadores"], ["dias", "Dias de operação por semana"], ["wc", "N.º de WC"], ["cestos", "Cestos"],
  ["contentores", "Contentores"], ["garagem_m2", "Garagem lavável (m²)"], ["alcatifa_m2", "Alcatifa (m²)"], ["distancia_km", "Distância (km)"],
];

const mapa = <T extends object>(o: T): Txt<T> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, txt(v as never)])) as Txt<T>;

/** Uma célula de tabela com rótulo só para leitores de ecrã. */
function Celula({ rotulo, children }: { rotulo: string; children: (p: { "aria-label": string; className: string }) => JSX.Element }) {
  return <td className="px-2 py-1.5 align-middle">{children({ "aria-label": rotulo, className: cn(CAMPO, "h-9 min-w-[90px]") })}</td>;
}

export function PainelLevantamento({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const lv = d.levantamento;
  const comp = lv.completude;
  const bloqueado = d.permissoes.orcamento_bloqueado;
  const pode = d.permissoes.pode_editar && !bloqueado;
  const tem = (s: "S2" | "S3" | "S4") => l.servicos.includes(s);
  const guardar = useGuardarLevantamento();

  const [oper, setOper] = useState(() => mapa(lv.oper));
  const [rep, setRep] = useState(txt(lv.fm_reporting));
  const [conc, setConc] = useState(() => mapa(lv.conc));
  const [trans, setTrans] = useState(() => mapa(lv.trans));
  const [zonas, setZonas] = useState<ZonaT[]>(() => lv.zonas.map(({ id: _i, ...z }) => mapa(z)));
  const [tarefas, setTarefas] = useState<TarefaT[]>(() => lv.fm_tarefas.map(({ id: _i, ...t }) => mapa(t)));
  const [sist, setSist] = useState<SistemaT[]>(() => lv.sistemas.map((s) => ({ ...mapa(s), area: s.area ?? "", rotulo: s.rotulo ?? s.sistema })));
  const [fotos, setFotos] = useState<Txt<Omit<FotoLevantamento, "id">>[]>(() => lv.fotos.map(({ id: _i, ...f }) => mapa(f)));
  const [erro, setErro] = useState<string | null>(null);

  const areas = useMemo(() => {
    const m = new Map<string, number[]>();
    sist.forEach((s, k) => { m.set(s.area, [...(m.get(s.area) ?? []), k]); });
    return [...m.entries()];
  }, [sist]);

  const pct = comp.pct;
  const falta = comp.em_falta;

  const submeter = () => {
    if (fotos.some((f) => !f.legenda.trim())) { setErro("Cada fotografia leva uma legenda."); return; }
    setErro(null);
    const ficha: FichaParaGuardar = {
      fm_reporting: nulo(rep),
      fm_tarefas: tarefas.map((t) => ({ tarefa: nulo(t.tarefa), vezes_ano: num(t.vezes_ano), horas: num(t.horas) })),
      trans: { nivel: nulo(trans.nivel), janelas: nulo(trans.janelas), fronteira: nulo(trans.fronteira) },
      fotos: fotos.map((f) => ({ caminho: nulo(f.caminho), legenda: f.legenda.trim() })),
    };
    if (tem("S3")) {
      ficha.oper = Object.fromEntries(OPER.map(([k]) => [k, num(oper[k])]));
      ficha.zonas = zonas.map((z) => ({ zona: nulo(z.zona), area_m2: num(z.area_m2), cenario: num(z.cenario), vezes_semana: num(z.vezes_semana) }));
    }
    // Os € por visita só chegam a quem vê custos: sem essa permissão não se reenviam os sistemas (apagaria os valores).
    if (tem("S2") && d.permissoes.ve_custos) {
      ficha.sistemas = sist.map((s) => ({
        sistema: s.sistema, existe: (s.existe || null) as "sim" | "nao" | null, unidades: num(s.unidades),
        executa: (s.executa || null) as "bm24" | "subcontrato" | null, visitas_ano: num(s.visitas_ano), horas_visita: num(s.horas_visita),
        euro_visita: num(s.euro_visita),
      }));
    }
    if (tem("S4")) {
      ficha.conc = {
        postos: num(conc.postos), horas_dia: num(conc.horas_dia), dias_semana: num(conc.dias_semana),
        seguranca_noturna: conc.seguranca_noturna === "" ? null : conc.seguranca_noturna === "true",
      };
    }
    guardar.mutate({ id: l.id, ficha });
  };

  const linhaSist = (k: number, campo: keyof SistemaT, v: string) => setSist((x) => x.map((s, i) => (i === k ? { ...s, [campo]: v } : s)));

  return (
    <div className="space-y-4" data-testid="bmg-lead-levantamento">
      <div className="bmg-cartao flex flex-wrap items-center gap-4 p-5">
        <Anel pct={pct} tamanho={64} espessura={7} texto={`${pct}%`} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Ficha de levantamento <span className="bmg-num">{pct} %</span> completa</p>
          <p className="text-sm text-muted-foreground">
            {falta.length ? `Falta: ${falta.slice(0, 4).join(", ")}${falta.length > 4 ? ` e mais ${falta.length - 4}` : ""}.` : "Pronta para o diagnóstico e o orçamento."}
          </p>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted sm:w-48" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Ficha completa">
          <i className={cn("block h-full rounded-full", pct === 100 ? "bg-emerald-600" : "bg-[#4462ff]")} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <Regra>Se faltar um elemento, é preferível voltar do que estimar.</Regra>
      {bloqueado ? <Regra>{l.resultado ? "A lead está fechada: a ficha fica só de leitura." : "A proposta já foi apresentada: a ficha fica bloqueada. Para a mudar, recue a lead para «Proposta»."}</Regra> : null}
      {!l.visita_em ? (
        <p className="text-sm text-muted-foreground">
          Preenche-se na visita de levantamento, que só se agenda com a lead em SQL.{" "}
          <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => irPara("qualificacao")}>Ver qualificação</button>
        </p>
      ) : null}

      {tem("S3") ? (
        <>
          <Bloco titulo="Limpeza · zonas" texto="Com S3 Limpeza. Cenário 1 = pouco mobiliário · 2 = muito mobiliário · 3 = só pós-obra.">
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[640px] text-sm" aria-label="Limpeza · zonas">
                <thead className="bg-muted/50 text-left"><tr>{["Zona", "Área (m²)", "Cenário", "Frequência semanal", ""].map((c, k) => <th key={k} scope="col" className="px-3 py-2 font-semibold">{c}{!c ? <span className="sr-only">Ações</span> : null}</th>)}</tr></thead>
                <tbody>
                  {zonas.length ? zonas.map((z, k) => (
                    <tr key={k} className="border-t">
                      <Celula rotulo={`Zona ${k + 1}`}>{(p) => <input {...p} disabled={!pode} value={z.zona} onChange={(e) => setZonas((x) => x.map((y, i) => (i === k ? { ...y, zona: e.target.value } : y)))} />}</Celula>
                      <Celula rotulo={`Área da zona ${k + 1} (m²)`}>{(p) => <input {...p} type="number" min={0} disabled={!pode} value={z.area_m2} onChange={(e) => setZonas((x) => x.map((y, i) => (i === k ? { ...y, area_m2: e.target.value } : y)))} />}</Celula>
                      <Celula rotulo={`Cenário da zona ${k + 1}`}>{(p) => (
                        <select {...p} disabled={!pode} value={z.cenario} onChange={(e) => setZonas((x) => x.map((y, i) => (i === k ? { ...y, cenario: e.target.value } : y)))}>
                          <option value="">Escolher</option>{CENARIOS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
                        </select>)}</Celula>
                      <Celula rotulo={`Frequência semanal da zona ${k + 1}`}>{(p) => <input {...p} type="number" min={0} max={21} disabled={!pode} value={z.vezes_semana} onChange={(e) => setZonas((x) => x.map((y, i) => (i === k ? { ...y, vezes_semana: e.target.value } : y)))} />}</Celula>
                      <td className="px-2">{pode ? <button type="button" aria-label={`Remover a zona ${k + 1}`} className="grid h-8 w-8 place-items-center rounded-md border hover:bg-muted" onClick={() => setZonas((x) => x.filter((_, i) => i !== k))}><X className="h-4 w-4" aria-hidden="true" /></button> : null}</td>
                    </tr>
                  )) : <tr><td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">Sem zonas.</td></tr>}
                </tbody>
              </table>
            </div>
            {pode ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setZonas((x) => [...x, { zona: "", area_m2: "", cenario: "", vezes_semana: "" }])}><Plus className="h-4 w-4" aria-hidden="true" />Adicionar zona</Button> : null}
          </Bloco>
          <Bloco titulo="Limpeza · operação" texto="Com S3 Limpeza.">
            <Grelha colunas={4}>
              {OPER.map(([k, r]) => <Campo key={k} rotulo={r} tipo="numero" min={0} valor={oper[k]} aoMudar={(v) => setOper((x) => ({ ...x, [k]: v }))} desativado={!pode} />)}
            </Grelha>
          </Bloco>
        </>
      ) : null}

      <Bloco titulo="Facility Management" texto="Tarefas de gestão com a frequência anual. O S1 entra sempre.">
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[560px] text-sm" aria-label="Tarefas de gestão">
            <thead className="bg-muted/50 text-left"><tr>{["Tarefa de gestão", "Vezes por ano", "Horas por vez", ""].map((c, k) => <th key={k} scope="col" className="px-3 py-2 font-semibold">{c}{!c ? <span className="sr-only">Ações</span> : null}</th>)}</tr></thead>
            <tbody>
              {tarefas.length ? tarefas.map((t, k) => (
                <tr key={k} className="border-t">
                  <Celula rotulo={`Tarefa ${k + 1}`}>{(p) => (
                    <select {...p} disabled={!pode} value={t.tarefa} onChange={(e) => setTarefas((x) => x.map((y, i) => (i === k ? { ...y, tarefa: e.target.value } : y)))}>
                      <option value="">Escolher</option>
                      {[...TAREFAS_FM, ...(t.tarefa && !TAREFAS_FM.includes(t.tarefa) ? [t.tarefa] : [])].map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>)}</Celula>
                  <Celula rotulo={`Vezes por ano da tarefa ${k + 1}`}>{(p) => <input {...p} type="number" min={0} disabled={!pode} value={t.vezes_ano} onChange={(e) => setTarefas((x) => x.map((y, i) => (i === k ? { ...y, vezes_ano: e.target.value } : y)))} />}</Celula>
                  <Celula rotulo={`Horas por vez da tarefa ${k + 1}`}>{(p) => <input {...p} type="number" min={0} disabled={!pode} value={t.horas} onChange={(e) => setTarefas((x) => x.map((y, i) => (i === k ? { ...y, horas: e.target.value } : y)))} />}</Celula>
                  <td className="px-2">{pode ? <button type="button" aria-label={`Remover a tarefa ${k + 1}`} className="grid h-8 w-8 place-items-center rounded-md border hover:bg-muted" onClick={() => setTarefas((x) => x.filter((_, i) => i !== k))}><X className="h-4 w-4" aria-hidden="true" /></button> : null}</td>
                </tr>
              )) : <tr><td colSpan={4} className="px-3 py-4 text-center text-muted-foreground">Sem tarefas.</td></tr>}
            </tbody>
          </table>
        </div>
        {pode ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setTarefas((x) => [...x, { tarefa: "", vezes_ano: "", horas: "" }])}><Plus className="h-4 w-4" aria-hidden="true" />Adicionar tarefa</Button> : null}
        <Campo rotulo="Requisitos de reporting" tipo="area" largo valor={rep} aoMudar={setRep} desativado={!pode} />
      </Bloco>

      {tem("S2") ? (
        <Bloco titulo="Manutenção · 6 áreas" texto="Com S2 Manutenção. Por sistema: existe, unidades, quem executa (BM24 ou subcontrato), visitas por ano e horas ou € por visita.">
          {!d.permissoes.ve_custos ? <Regra>Os € por visita dos subcontratos só se veem com a permissão de custos: os sistemas ficam só de leitura.</Regra> : null}
          {areas.map(([area, ks]) => (
            <div key={area} className="space-y-1">
              <h4 className="text-sm font-semibold">{area}</h4>
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[860px] text-sm" aria-label={`Manutenção · ${area}`}>
                  <thead className="bg-muted/50 text-left"><tr>{["Sistema", "Existe", "Unidades", "Quem executa", "Visitas/ano", "Horas por visita (BM24)", "€ por visita (subcontrato)"].map((c) => <th key={c} scope="col" className="px-3 py-2 font-semibold">{c}</th>)}</tr></thead>
                  <tbody>
                    {ks.map((k) => {
                      const s = sist[k]!;
                      const sim = s.existe === "sim";
                      const sub = s.executa === "subcontrato";
                      const ed = pode && d.permissoes.ve_custos;
                      return (
                        <tr key={s.sistema} className="border-t">
                          <th scope="row" className="px-3 py-1.5 text-left font-semibold">{s.rotulo}</th>
                          <Celula rotulo={`${s.rotulo}: existe`}>{(p) => (
                            <select {...p} disabled={!ed} value={s.existe} onChange={(e) => linhaSist(k, "existe", e.target.value)}>
                              <option value="">Por responder</option><option value="sim">Sim</option><option value="nao">Não</option>
                            </select>)}</Celula>
                          {sim ? <Celula rotulo={`${s.rotulo}: unidades`}>{(p) => <input {...p} type="number" min={0} disabled={!ed} value={s.unidades} onChange={(e) => linhaSist(k, "unidades", e.target.value)} />}</Celula> : <td className="px-3 text-muted-foreground">—</td>}
                          {sim ? <Celula rotulo={`${s.rotulo}: quem executa`}>{(p) => (
                            <select {...p} disabled={!ed} value={s.executa} onChange={(e) => linhaSist(k, "executa", e.target.value)}>
                              <option value="">Escolher</option><option value="bm24">BM24</option><option value="subcontrato">Subcontrato</option>
                            </select>)}</Celula> : <td className="px-3 text-muted-foreground">—</td>}
                          {sim ? <Celula rotulo={`${s.rotulo}: visitas por ano`}>{(p) => <input {...p} type="number" min={0} max={365} disabled={!ed} value={s.visitas_ano} onChange={(e) => linhaSist(k, "visitas_ano", e.target.value)} />}</Celula> : <td className="px-3 text-muted-foreground">—</td>}
                          {sim && !sub ? <Celula rotulo={`${s.rotulo}: horas por visita`}>{(p) => <input {...p} type="number" min={0} disabled={!ed} value={s.horas_visita} onChange={(e) => linhaSist(k, "horas_visita", e.target.value)} />}</Celula> : <td className="px-3 text-muted-foreground">—</td>}
                          {sim && sub ? <Celula rotulo={`${s.rotulo}: € por visita`}>{(p) => <input {...p} type="number" min={0} disabled={!ed} value={s.euro_visita} onChange={(e) => linhaSist(k, "euro_visita", e.target.value)} />}</Celula> : <td className="px-3 text-muted-foreground">—</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </Bloco>
      ) : null}

      {tem("S4") ? (
        <Bloco titulo="Concierge" texto="Com S4 Concierge (BMConcierge).">
          <Grelha colunas={4}>
            <Campo rotulo="Postos simultâneos" tipo="numero" min={0} max={20} valor={conc.postos} aoMudar={(v) => setConc((x) => ({ ...x, postos: v }))} desativado={!pode} />
            <Campo rotulo="Horas por dia" tipo="numero" min={0} max={24} valor={conc.horas_dia} aoMudar={(v) => setConc((x) => ({ ...x, horas_dia: v }))} desativado={!pode} />
            <Campo rotulo="Dias por semana" tipo="numero" min={0} max={7} valor={conc.dias_semana} aoMudar={(v) => setConc((x) => ({ ...x, dias_semana: v }))} desativado={!pode} />
            <Campo rotulo="Segurança noturna (subcontrato)" tipo="lista" opcoes={[{ v: "true", l: "Sim" }, { v: "false", l: "Não" }]}
              valor={conc.seguranca_noturna} aoMudar={(v) => setConc((x) => ({ ...x, seguranca_noturna: v }))} desativado={!pode} />
          </Grelha>
        </Bloco>
      ) : null}

      <Bloco titulo="Transversal">
        <Grelha>
          <Campo rotulo="Nível do edifício" tipo="lista" opcoes={NIVEIS} valor={trans.nivel} aoMudar={(v) => setTrans((x) => ({ ...x, nivel: v }))} desativado={!pode} />
          <Campo rotulo="Janelas de intervenção" valor={trans.janelas} aoMudar={(v) => setTrans((x) => ({ ...x, janelas: v }))} desativado={!pode} />
          <Campo rotulo="Fronteira de responsabilidade com o senhorio" tipo="area" largo valor={trans.fronteira} aoMudar={(v) => setTrans((x) => ({ ...x, fronteira: v }))} desativado={!pode} />
        </Grelha>
      </Bloco>

      <Bloco titulo="Fotografias legendadas" texto="Cada fotografia leva uma legenda obrigatória. O carregamento do ficheiro chega com o armazenamento de fotografias; por agora regista-se a legenda.">
        {fotos.length ? (
          <ul className="space-y-2">
            {fotos.map((f, k) => (
              <li key={k} className="flex flex-wrap items-end gap-2">
                <div className="min-w-[240px] flex-1"><Campo rotulo={`Legenda da fotografia ${k + 1}`} obrigatorio valor={f.legenda} aoMudar={(v) => setFotos((x) => x.map((y, i) => (i === k ? { ...y, legenda: v } : y)))} desativado={!pode} /></div>
                <span className="pb-2 text-xs text-muted-foreground">{f.caminho ? "Ficheiro carregado" : "Fotografia por carregar"}</span>
                {pode ? <button type="button" aria-label={`Remover a fotografia ${k + 1}`} className="grid h-10 w-10 place-items-center rounded-md border hover:bg-muted" onClick={() => setFotos((x) => x.filter((_, i) => i !== k))}><X className="h-4 w-4" aria-hidden="true" /></button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Sem fotografias.</p>}
        {pode ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setFotos((x) => [...x, { caminho: "", legenda: "" }])}><Plus className="h-4 w-4" aria-hidden="true" />Adicionar fotografia</Button> : null}
      </Bloco>

      {erro ? <p role="alert" className="text-sm font-medium text-destructive">{erro}</p> : null}
      {pode ? (
        <div className="sticky bottom-3 z-10 flex justify-end">
          <Button type="button" size="lg" className="gap-1.5 shadow-lg" disabled={guardar.isPending} onClick={submeter}>
            <Save className="h-4 w-4" aria-hidden="true" />Guardar ficha de levantamento
          </Button>
        </div>
      ) : null}
    </div>
  );
}
