// BMG-Services (F2f, 16/12): a lista-padrão dos sistemas da manutenção no editor das perguntas (Parâmetros › Perguntas da lead).
// A Direção acrescenta sistemas (nome, área existente ou nova, tipo de equipamento), muda o tipo e o espaço que a lead ganha cria
// e escreve a regra de sugestão («provável») de cada um. Grava sozinho por bmg_quest_guardar_linha e envia SEMPRE a meta inteira
// (sem a chave `sugerir` a linha volta às regras de fábrica). As colunas e a secção do cálculo ficam com cadeado e sem apagar
// (o servidor recusa com BMG120, que chega no toast). Catálogo: bmg_quest_sistemas_catalogo.
import { useId, useState, type FormEvent } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, ChevronDown, Lock, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rpcQuest } from "@/hooks/bmg/useQuestionario";
import { useSistemasCatalogo } from "@/hooks/bmg/useSistemas";
import type { LinhaFixaQuest, SeccaoQuest, VersaoQuest } from "@/hooks/bmg/tiposQuest";
import type { CampoRegra, CatalogoSistemas, CondicaoSugerir, LinhaCatalogo, OpcaoValor, RegraSugerir } from "@/hooks/bmg/tiposSistemas";
import { useCampoAuto, useGravacao } from "../leads/autoGravar";
import { num, type useConfirmarLead } from "../leads/pecasLead";
import {
  CAMPOS_REGRA, EQUIPAMENTOS, ESPACOS, OPS_NUMERO, OPS_TEXTO, ROTULO_OP_REGRA, SEM_VALOR, SERVICOS_REGRA, textoCondicaoRegra, textoRegra,
} from "../leads/sistemas";
import "../leads/sistemas.css";

const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";
const NOVA_AREA = "__nova__";
type Meta = LinhaFixaQuest["meta"];

/** A meta sem `sugerir` (= regras de fábrica) ou com a regra indicada (null = nunca). */
function comRegra(meta: Meta, regra: RegraSugerir | null | undefined): Meta {
  const { sugerir: _x, ...resto } = meta ?? {};
  return regra === undefined ? resto : { ...resto, sugerir: regra };
}

/* ------------------------------------------------------------------ a regra de sugestão ------------------------------------------------------------------ */

type ModoRegra = "fabrica" | "nunca" | "sempre" | "condicoes";

function EditorRegra({ regra, propria, fabrica, campos, aoMudar, rotulo }: {
  /** A regra própria da linha (meta.sugerir): undefined = sem chave (fábrica), null = nunca. */
  regra: RegraSugerir | null | undefined; propria: boolean; fabrica: RegraSugerir | null | undefined; campos: readonly CampoRegra[];
  aoMudar: (r: RegraSugerir | null | undefined, imediato?: boolean) => void; rotulo: string;
}) {
  const modo: ModoRegra = !propria ? "fabrica" : regra === null ? "nunca" : !regra?.condicoes?.length ? "sempre" : "condicoes";
  const r: RegraSugerir = regra ?? { condicoes: [] };
  const conds = r.condicoes ?? [];
  const mudarCond = (k: number, c: CondicaoSugerir | null, imediato = true) =>
    aoMudar({ ...r, condicoes: c ? conds.map((x, i) => (i === k ? c : x)) : conds.filter((_, i) => i !== k) }, imediato);
  return (
    <fieldset className="bmg-sis-ed-reg" aria-label={`Regra de sugestão de «${rotulo}»`}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Quando é sugerido
          <select className={CAMPO} value={modo}
            onChange={(e) => {
              const m = e.target.value as ModoRegra;
              if (m === "fabrica") aoMudar(undefined, true);
              else if (m === "nunca") aoMudar(null, true);
              else if (m === "sempre") aoMudar({ condicoes: [], ...(r.motivo ? { motivo: r.motivo } : {}) }, true);
              else aoMudar({ modo: "alguma", motivo: r.motivo ?? null, condicoes: conds.length ? conds : [{ campo: "pisos", op: "maior", valor: 4 }] }, true);
            }}>
            <option value="fabrica">Regra de fábrica{fabrica !== undefined ? ` (${textoRegra(fabrica, campos)})` : ""}</option>
            <option value="sempre">Sempre</option>
            <option value="condicoes">Com condições</option>
            <option value="nunca">Nunca</option>
          </select>
        </label>
        {modo === "condicoes" ? (
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Basta
            <select className={CAMPO} value={r.modo ?? "alguma"} onChange={(e) => aoMudar({ ...r, modo: e.target.value as "alguma" | "todas" }, true)}>
              <option value="alguma">Uma das condições</option>
              <option value="todas">Todas as condições</option>
            </select>
          </label>
        ) : null}
      </div>
      {modo === "condicoes" ? (
        <ol className="space-y-1.5">
          {conds.map((c, k) => <LinhaCondicao key={k} c={c} k={k} campos={campos} aoMudar={(x, i) => mudarCond(k, x, i)} />)}
        </ol>
      ) : null}
      {modo === "condicoes" && conds.length < 10 ? (
        <Button type="button" size="sm" variant="outline" className="w-fit gap-1.5" onClick={() => aoMudar({ ...r, condicoes: [...conds, { campo: "pisos", op: "maior", valor: 4 }] }, true)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Acrescentar condição
        </Button>
      ) : null}
      {modo === "sempre" || modo === "condicoes" ? (
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Motivo mostrado ao comercial (opcional)
          <input className={CAMPO} maxLength={200} value={r.motivo ?? ""} placeholder="p.ex. Habitual em edifícios altos"
            onChange={(e) => aoMudar({ ...r, motivo: e.target.value || null })} />
        </label>
      ) : null}
    </fieldset>
  );
}

function LinhaCondicao({ c, k, campos, aoMudar }: {
  c: CondicaoSugerir; k: number; campos: readonly CampoRegra[]; aoMudar: (c: CondicaoSugerir | null, imediato?: boolean) => void;
}) {
  const n = k + 1;
  const tipo = "servico" in c ? "servico" : "campo" in c ? "campo" : "resposta";
  const remover = (
    <button type="button" className="bmg-qe-x" aria-label={`Apagar a condição ${n}`} onClick={() => aoMudar(null)}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
  );
  if (tipo === "resposta") {
    // As condições sobre respostas do questionário (p.ex. oper.garagem_m2) mantêm-se como estão: só se apagam aqui.
    return <li className="flex items-center justify-between gap-2 text-sm"><span>{n}. {textoCondicaoRegra(c, campos)} <span className="text-xs text-muted-foreground">(resposta da ficha)</span></span>{remover}</li>;
  }
  const cc = c as { campo?: string; servico?: string; op?: string; valor?: unknown };
  const def = campos.find((x) => x.campo === cc.campo);
  const ops = def?.tipo === "numero" ? OPS_NUMERO : OPS_TEXTO;
  const op = cc.op ?? "igual";
  const valorTxt = Array.isArray(cc.valor) ? cc.valor.join(", ") : cc.valor == null ? "" : String(cc.valor);
  const valorDe = (t: string, o: string): unknown => {
    if (o === "em") return t.split(",").map((x) => x.trim()).filter(Boolean);
    if (def?.tipo === "numero") return num(t) ?? t;
    return t;
  };
  return (
    <li className="bmg-sis-ed-cond">
      <select aria-label={`Condição ${n}: sobre`} className={CAMPO} value={tipo}
        onChange={(e) => aoMudar(e.target.value === "servico" ? { servico: "S4" } : { campo: "pisos", op: "maior", valor: 4 })}>
        <option value="campo">Campo da lead</option>
        <option value="servico">Serviço pedido</option>
      </select>
      {tipo === "servico" ? (
        <>
          <select aria-label={`Condição ${n}: serviço`} className={CAMPO} value={cc.servico} onChange={(e) => aoMudar({ servico: e.target.value })}>
            {SERVICOS_REGRA.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
          </select>
          <span className="hidden sm:block" /><span className="hidden sm:block" />
        </>
      ) : (
        <>
          <select aria-label={`Condição ${n}: campo`} className={CAMPO} value={cc.campo}
            onChange={(e) => { const d = campos.find((x) => x.campo === e.target.value); aoMudar(d?.tipo === "numero" ? { campo: e.target.value, op: "maior", valor: 0 } : { campo: e.target.value, op: "igual", valor: d?.valores?.[0] ?? "" }); }}>
            {campos.map((x) => <option key={x.campo} value={x.campo}>{x.rotulo}</option>)}
          </select>
          <select aria-label={`Condição ${n}: operador`} className={CAMPO} value={op}
            onChange={(e) => { const o = e.target.value; aoMudar(SEM_VALOR(o) ? { campo: cc.campo!, op: o } : { campo: cc.campo!, op: o, valor: valorDe(valorTxt, o) }); }}>
            {ops.map((o) => <option key={o} value={o}>{ROTULO_OP_REGRA[o]}</option>)}
          </select>
          {SEM_VALOR(op) ? <span className="hidden sm:block" /> : def?.valores?.length && op !== "em" && op !== "contem" ? (
            <select aria-label={`Condição ${n}: valor`} className={CAMPO} value={valorTxt} onChange={(e) => aoMudar({ campo: cc.campo!, op, valor: e.target.value })}>
              {def.valores.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          ) : (
            <input aria-label={`Condição ${n}: valor`} className={CAMPO} inputMode={def?.tipo === "numero" ? "decimal" : undefined} value={valorTxt}
              placeholder={op === "em" ? "valores separados por vírgula" : "valor"} onChange={(e) => aoMudar({ campo: cc.campo!, op, valor: valorDe(e.target.value, op) }, false)} />
          )}
        </>
      )}
      {remover}
    </li>
  );
}

/* ------------------------------------------------------------------ um sistema da lista ------------------------------------------------------------------ */

function ItemSistema({ l, cat, versao, editavel, areas, campos, equip, espacos, k, n, aoMover, pedirConfirmacao }: {
  l: LinhaFixaQuest; cat: LinhaCatalogo | undefined; versao: string; editavel: boolean; areas: string[]; campos: readonly CampoRegra[];
  equip: readonly OpcaoValor[]; espacos: readonly OpcaoValor[]; k: number; n: number; aoMover: (de: number, para: number) => void;
  pedirConfirmacao: ReturnType<typeof useConfirmarLead>["confirmar"];
}) {
  const g = useGravacao();
  const [regraAberta, setRegraAberta] = useState(false);
  type C = { rotulo: string; grupo: string | null; meta: Meta };
  const c = useCampoAuto<C>({
    servidor: { rotulo: l.rotulo, grupo: l.grupo, meta: l.meta ?? {} },
    valido: (x) => !!x.rotulo.trim(),
    // Envia SEMPRE a meta inteira (com ou sem `sugerir`): é o que o servidor grava como está.
    gravar: async (novo, ant) => {
      if (JSON.stringify(novo) === JSON.stringify(ant)) return;
      const dados = (x: C) => ({ id: l.id, rotulo: x.rotulo.trim(), grupo: x.grupo, meta: x.meta ?? {} });
      await g.executar({
        rotulo: `Sistema «${novo.rotulo.trim()}»`,
        chamar: () => rpcQuest.linha(versao, dados(novo)),
        desfazer: () => rpcQuest.linha(versao, dados(ant)),
      });
    },
  });
  const v = c.valor;
  const meta = v.meta ?? {};
  const propria = Object.prototype.hasOwnProperty.call(meta, "sugerir");
  const regra = propria ? (meta.sugerir as RegraSugerir | null) : undefined;
  // A regra de fábrica (só se conhece pelo catálogo quando a linha ainda não tem regra própria): null = nenhuma (nunca sugerido).
  const fabrica = !cat || propria ? undefined : cat.sugerir_origem === "fabrica" ? cat.sugerir : null;
  const resumo = propria ? textoRegra(regra, campos) : fabrica === null ? "Sem regra (nunca sugerido)" : fabrica !== undefined ? `${textoRegra(fabrica, campos)} (de fábrica)` : "Regra de fábrica";
  const prot = !!(l as LinhaFixaQuest & { protegida?: boolean }).protegida;
  const [novaArea, setNovaArea] = useState(false);

  if (!editavel) {
    return (
      <li className="bmg-sis-ed-linha">
        <div className="flex flex-wrap items-center gap-2 text-sm"><b className="min-w-0 flex-1">{l.rotulo}</b>
          <span className="text-xs text-muted-foreground">{equip.find((x) => x.valor === meta.equipamento_tipo)?.rotulo ?? "Outro"}{meta.espaco_tipo ? ` · ${espacos.find((x) => x.valor === meta.espaco_tipo)?.rotulo ?? meta.espaco_tipo}` : ""}</span>
        </div>
        <p className="bmg-sis-ed-regra"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Sugestão: {resumo}</p>
      </li>
    );
  }
  return (
    <li className="bmg-sis-ed-linha" data-linha={l.chave}>
      <div className="bmg-sis-ed-l">
        <input aria-label={`Sistema ${k + 1}: nome`} className={cn(CAMPO, c.invalido && "border-destructive")} maxLength={150} value={v.rotulo}
          onChange={(e) => c.mudar({ ...v, rotulo: e.target.value })} onBlur={c.sair} />
        {novaArea ? (
          <input aria-label={`Sistema ${k + 1}: área nova`} className={CAMPO} maxLength={80} autoFocus placeholder="Nome da área" value={v.grupo ?? ""}
            onChange={(e) => c.mudar({ ...v, grupo: e.target.value || null })} onBlur={() => { c.sair(); setNovaArea(false); }} />
        ) : (
          <select aria-label={`Sistema ${k + 1}: área`} className={CAMPO} value={v.grupo ?? ""}
            onChange={(e) => { if (e.target.value === NOVA_AREA) { setNovaArea(true); return; } c.mudar({ ...v, grupo: e.target.value || null }, true); }}>
            {[...new Set([...(v.grupo ? [v.grupo] : []), ...areas])].map((a) => <option key={a} value={a}>{a}</option>)}
            <option value={NOVA_AREA}>Nova área…</option>
          </select>
        )}
        <select aria-label={`Sistema ${k + 1}: tipo de equipamento`} className={CAMPO} value={String(meta.equipamento_tipo ?? "outro")}
          onChange={(e) => c.mudar({ ...v, meta: { ...meta, equipamento_tipo: e.target.value } }, true)}>
          {equip.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
        </select>
        <select aria-label={`Sistema ${k + 1}: espaço`} className={CAMPO} value={String(meta.espaco_tipo ?? "")}
          onChange={(e) => c.mudar({ ...v, meta: { ...meta, espaco_tipo: e.target.value || null } }, true)}>
          <option value="">Espaço (opcional)</option>
          {espacos.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
        </select>
        <span className="bmg-sis-ed-acoes">
          <span className="bmg-qe-setas">
            <button type="button" aria-label={`Subir o sistema «${l.rotulo}»`} disabled={k === 0} onClick={() => aoMover(k, k - 1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
            <button type="button" aria-label={`Descer o sistema «${l.rotulo}»`} disabled={k === n - 1} onClick={() => aoMover(k, k + 1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </span>
          {prot ? (
            <span className="bmg-qe-x fixo" title="Entra no cálculo do orçamento"><Lock className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Sistema protegido: não se apaga</span></span>
          ) : (
            <button type="button" className="bmg-qe-x" aria-label={`Apagar o sistema «${l.rotulo}»`}
              onClick={() => pedirConfirmacao({ titulo: `Apagar o sistema «${l.rotulo}»?`, texto: "Sai deste rascunho. As leads presas a outras versões não mudam.", acao: "Apagar sistema", perigo: true,
                aoConfirmar: () => { void g.executar({ rotulo: `Sistema «${l.rotulo}» apagado`, chamar: () => rpcQuest.apagar(versao, "linha", l.id) }).catch(() => undefined); } })}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
      <p className="bmg-sis-ed-regra">
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Sugestão: <span className="text-foreground">{resumo}</span>
        <button type="button" aria-expanded={regraAberta} onClick={() => setRegraAberta((x) => !x)}>
          {regraAberta ? "Fechar a regra" : "Editar a regra"}<ChevronDown className={cn("ml-0.5 inline h-3.5 w-3.5 transition-transform", regraAberta && "rotate-180")} aria-hidden="true" />
        </button>
      </p>
      {regraAberta ? (
        <EditorRegra rotulo={l.rotulo} regra={regra} propria={propria} fabrica={fabrica} campos={campos}
          aoMudar={(r, imediato) => c.mudar({ ...v, meta: comRegra(meta, r) }, imediato)} />
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ «+ Sistema» ------------------------------------------------------------------ */

function NovoSistema({ s, versao, areas, equip, aoFechar }: { s: SeccaoQuest; versao: string; areas: string[]; equip: readonly OpcaoValor[]; aoFechar: () => void }) {
  const g = useGravacao();
  const id = useId();
  const [rotulo, setRotulo] = useState("");
  const [area, setArea] = useState(areas[0] ?? NOVA_AREA);
  const [areaNova, setAreaNova] = useState("");
  const [tipo, setTipo] = useState("outro");
  const grupo = area === NOVA_AREA ? areaNova.trim() : area;
  const submeter = async (e: FormEvent) => {
    e.preventDefault();
    if (!rotulo.trim() || !grupo) return;
    try {
      await g.executar({
        rotulo: `Sistema «${rotulo.trim()}» acrescentado`,
        chamar: () => rpcQuest.linha(versao, { seccao_id: s.id, rotulo: rotulo.trim(), grupo, meta: { equipamento_tipo: tipo, espaco_tipo: null } }),
      });
      aoFechar();
    } catch { /* toast */ }
  };
  return (
    <form className="bmg-sis-ed-novo bmg-entra" onSubmit={submeter} aria-label="Novo sistema" data-testid="bmg-sis-ed-novo">
      <div className="bmg-sis-ed-novo-g space-y-2 sm:space-y-0">
        <label htmlFor={`${id}-n`} className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Nome do sistema
          <input id={`${id}-n`} className={CAMPO} maxLength={150} required autoFocus placeholder="p.ex. Painéis solares" value={rotulo} onChange={(e) => setRotulo(e.target.value)} />
        </label>
        <label htmlFor={`${id}-a`} className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Área
          <select id={`${id}-a`} className={CAMPO} value={area} onChange={(e) => setArea(e.target.value)}>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            <option value={NOVA_AREA}>Nova área…</option>
          </select>
        </label>
        <label htmlFor={`${id}-t`} className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Tipo de equipamento
          <select id={`${id}-t`} className={CAMPO} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {equip.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
          </select>
        </label>
      </div>
      {area === NOVA_AREA ? (
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">Nome da área nova
          <input className={CAMPO} maxLength={80} required value={areaNova} onChange={(e) => setAreaNova(e.target.value)} />
        </label>
      ) : null}
      <p className="text-xs text-muted-foreground">Entra no cálculo do S2 como os outros sistemas. A regra de sugestão escreve-se depois de acrescentar.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="gap-1.5" disabled={!rotulo.trim() || !grupo}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Acrescentar sistema</Button>
        <Button type="button" size="sm" variant="outline" onClick={aoFechar}>Cancelar</Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ a lista ------------------------------------------------------------------ */

export function EditorSistemas({ s, versao, editavel, pedirConfirmacao }: {
  s: SeccaoQuest; versao: VersaoQuest; editavel: boolean; pedirConfirmacao: ReturnType<typeof useConfirmarLead>["confirmar"];
}) {
  const g = useGravacao();
  const { dados: cat } = useSistemasCatalogo(versao.id);
  const [novo, setNovo] = useState(false);
  const chave = s.linhas.map((x) => x.id).join(",");
  const [ordem, setOrdem] = useState<{ chave: string; ids: string[] }>({ chave, ids: s.linhas.map((x) => x.id) });
  const ids = ordem.chave === chave ? ordem.ids : s.linhas.map((x) => x.id);
  const porId = new Map(s.linhas.map((x) => [x.id, x]));
  const lista = ids.map((x) => porId.get(x)).filter((x): x is LinhaFixaQuest => !!x);
  const mover = (de: number, para: number) => {
    const antes = lista.map((x) => x.id);
    const depois = arrayMove(antes, de, para);
    setOrdem({ chave, ids: depois });
    void g.executar({
      rotulo: "Ordem dos sistemas",
      chamar: () => rpcQuest.ordenar(versao.id, "linha", depois),
      desfazer: () => rpcQuest.ordenar(versao.id, "linha", antes),
    }).catch(() => setOrdem({ chave, ids: antes }));
  };
  const c: CatalogoSistemas | null = cat;
  const areas = c?.areas?.length ? c.areas : [...new Set(s.linhas.map((x) => x.grupo).filter((x): x is string => !!x))];
  const campos = c?.regras_campos?.length ? c.regras_campos : CAMPOS_REGRA;
  const equip = c?.equipamento_tipos?.length ? c.equipamento_tipos : EQUIPAMENTOS;
  const espacos = c?.espaco_tipos?.length ? c.espaco_tipos : ESPACOS;
  const catPorId = new Map((c?.linhas ?? []).map((x) => [x.id, x]));
  const colunas = c?.colunas?.length ? c.colunas : s.perguntas.map((p) => ({ id: p.id, chave: p.chave, rotulo: p.rotulo, variavel: p.variavel, protegida: !!p.variavel, aceita_verificar: false }));

  return (
    <details className="bmg-qe-linhas" open>
      <summary>Sistemas da lista-padrão <span className="bmg-num text-muted-foreground">({s.linhas.length})</span></summary>
      <div className="bmg-sis-ed" data-testid="bmg-sis-ed">
        <p className="text-xs text-muted-foreground">
          O que o comercial confirma na visita. Os marcados «Sim» entram no orçamento do S2 e passam a equipamentos (com o tipo e o espaço daqui) quando a lead é ganha.
          A sugestão «provável» nunca é resposta: só ajuda o comercial.
        </p>
        <div className="bmg-sis-ed-cols" aria-label="Colunas de cada sistema">
          <span className="text-muted-foreground">Colunas:</span>
          {colunas.map((x) => (
            <span key={x.id} className={cn("bmg-sis-ed-col", x.protegida && "prot")} title={x.protegida ? "Entra no cálculo do orçamento: não se apaga" : undefined}>
              {x.protegida ? <Lock className="h-3 w-3" aria-hidden="true" /> : null}{x.rotulo}{x.aceita_verificar ? " (sim / não / a verificar)" : ""}
              {x.protegida ? <span className="sr-only"> (protegida: não se apaga)</span> : null}
            </span>
          ))}
        </div>
        <ol className="space-y-2" aria-label="Sistemas da lista-padrão">
          {lista.map((l, k) => (
            <ItemSistema key={l.id} l={l} cat={catPorId.get(l.id)} versao={versao.id} editavel={editavel} areas={areas} campos={campos} equip={equip} espacos={espacos}
              k={k} n={lista.length} aoMover={mover} pedirConfirmacao={pedirConfirmacao} />
          ))}
        </ol>
        {editavel ? (novo ? <NovoSistema s={s} versao={versao.id} areas={areas} equip={equip} aoFechar={() => setNovo(false)} /> : (
          <Button type="button" size="sm" variant="outline" className="w-fit gap-1.5" onClick={() => setNovo(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />Sistema
          </Button>
        )) : null}
      </div>
    </details>
  );
}
