// BMG-Services (F2f, 16/12): a secção dos sistemas da manutenção na ficha de levantamento (a lista-padrão da versão da lead,
// por área, e os «outros sistemas» acrescentados na lead). Cada sistema responde Sim, Não ou «A verificar» (valor "verificar",
// só nesta pergunta): «a verificar» conta como respondido na ficha mas não entra no orçamento nem vira equipamento. As sugestões
// («Provável · pisos > 4», bmg_quest_sistemas_sugestoes) nunca são respostas: só grava quando o comercial carrega. Cada
// resposta grava sozinha (bmg_quest_responder, com p_linha = chave da linha ou id do outro sistema); o «o que falta», as
// percentagens e os avisos vêm do servidor.
import { useId, useState, type FormEvent } from "react";
import { Check, CircleHelp, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rpcSistemas, useSistemasSugestoes } from "@/hooks/bmg/useSistemas";
import type { SugestaoSistema } from "@/hooks/bmg/tiposSistemas";
import type { LinhaLead, PerguntaQuest, QuestionarioLead, SeccaoLead } from "@/hooks/bmg/tiposQuest";
import { useCampoAuto, useGravacao } from "./autoGravar";
import { useQuestFicha } from "./contextoQuest";
import { CelulaPergunta, defDe, type FontePerguntas } from "./perguntas";
import { useConfirmarLead } from "./pecasLead";
import { EQUIPAMENTOS, ESPACOS, VERIFICAR, perguntaExiste } from "./sistemas";
import "./sistemas.css";

export const EXPLICACAO_SISTEMAS =
  "Lista-padrão de sistemas que um edifício pode ter. Confirme na visita quais existem: os que marcar \"Sim\" entram no orçamento do S2 e passam a equipamentos do edifício quando a lead for ganha.";

type Estado = "sim" | "nao" | "verificar" | "";
const estadoDe = (t: string): Estado => (t === "sim" || t === "nao" || t === VERIFICAR ? (t as Estado) : "");
const refDe = (l: LinhaLead) => l.chave ?? l.id ?? "";

/* ------------------------------------------------------------------ Sim / Não / A verificar ------------------------------------------------------------------ */

const ESTADOS: [Exclude<Estado, "">, string, string][] = [["sim", "Sim", "s"], ["nao", "Não", "n"], [VERIFICAR as "verificar", "A verificar", "v"]];

export function TresEstados({ valor, aoMudar, rotulo, pode }: { valor: Estado; aoMudar: (v: Estado) => void; rotulo: string; pode: boolean }) {
  if (!pode) {
    const t = ESTADOS.find(([v]) => v === valor)?.[1] ?? "";
    return <span className={cn("bmg-sis-ler", valor)} aria-label={`${rotulo}: ${t || "por responder"}`}>{t || <span className="text-muted-foreground">—</span>}</span>;
  }
  return (
    <div role="group" aria-label={rotulo} className="bmg-sis-tres">
      {ESTADOS.map(([v, l, c]) => (
        <button key={v} type="button" className={cn("bmg-sis-tres-b", c)} aria-pressed={valor === v} onClick={() => aoMudar(valor === v ? "" : v)}>
          {valor === v ? (v === VERIFICAR ? <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />) : null}{l}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ um sistema ------------------------------------------------------------------ */

function ItemSistema({ l, f, pExiste, colunas, sug, pode, responder, aoApagar, idLead }: {
  l: LinhaLead; f: FontePerguntas; pExiste: PerguntaQuest; colunas: readonly PerguntaQuest[]; sug: SugestaoSistema | undefined; pode: boolean;
  responder: (ref: string, v: Estado) => void; aoApagar?: () => void; idLead: string;
}) {
  const ref = refDe(l);
  const nome = l.rotulo ?? ref;
  const est = estadoDe(f.texto(pExiste, ref));
  const det = colunas.filter((p) => p.id !== pExiste.id);
  const largo = (p: PerguntaQuest) => p.tipo === "escolha_unica" || p.tipo === "escolha_multipla" || p.tipo === "texto_longo";
  const provavel = !!sug && (est === "" || est === VERIFICAR);
  return (
    <li className={cn("bmg-sis-item", est, l.outro && "outro")} data-sistema={ref} data-estado={est || "por"}>
      <div className="bmg-sis-cab">
        <b className="bmg-sis-nome">{nome}</b>
        {est === VERIFICAR ? <span className="bmg-sis-selo verificar">A verificar na visita</span> : null}
        {provavel ? (
          <span className="bmg-sis-selo provavel" title={sug!.origem === "fabrica" ? "Regra de fábrica" : "Regra da Direção"}>
            <Sparkles className="h-3 w-3" aria-hidden="true" />Provável{sug!.motivos.length ? ` · ${sug!.motivos.join(" · ")}` : ""}
          </span>
        ) : null}
        {aoApagar && pode ? (
          <button type="button" className="bmg-sis-x" aria-label={`Apagar o sistema «${nome}»`} onClick={aoApagar}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
        ) : null}
      </div>
      {l.outro ? <MetaOutro l={l} idLead={idLead} pode={pode} /> : null}
      <TresEstados valor={est} pode={pode} rotulo={`${nome}: existe`} aoMudar={(v) => responder(ref, v)} />
      {provavel && est === "" && pode ? (
        <div className="bmg-sis-sug" role="group" aria-label={`Sugestão para ${nome}`}>
          <button type="button" className="bmg-sis-acao s" onClick={() => responder(ref, "sim")}>Confirmar Sim</button>
          <button type="button" className="bmg-sis-acao v" onClick={() => responder(ref, VERIFICAR as Estado)}>A verificar</button>
          <button type="button" className="bmg-sis-acao n" onClick={() => responder(ref, "nao")}>Não tem</button>
        </div>
      ) : null}
      {det.length ? (
        <div className="bmg-sis-det">
          {det.map((p) => (
            <div key={p.id} className={cn("bmg-sis-campo", largo(p) && "largo")}>
              <span className="bmg-fl-rot" aria-hidden="true">{p.rotulo}{p.unidade && p.tipo !== "numero" ? ` (${p.unidade})` : ""}</span>
              <CelulaPergunta def={defDe(p)} pode={f.pode(p)} oculta={f.oculta(p, ref)} servidor={f.texto(p, ref)} gravar={f.gravar(p, ref)}
                rotulo={`${nome}: ${p.rotulo.toLocaleLowerCase("pt")}`} />
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** Nome, tipo de equipamento e espaço de um «outro sistema» (gravação automática, bmg_quest_sistema_editar). */
function MetaOutro({ l, idLead, pode }: { l: LinhaLead; idLead: string; pode: boolean }) {
  const g = useGravacao();
  const meta = (l.meta ?? {}) as { equipamento_tipo?: string | null; espaco_tipo?: string | null };
  type C = { rotulo: string; equipamento_tipo: string; espaco_tipo: string };
  const c = useCampoAuto<C>({
    servidor: { rotulo: l.rotulo ?? "", equipamento_tipo: meta.equipamento_tipo ?? "outro", espaco_tipo: meta.espaco_tipo ?? "" },
    valido: (x) => !!x.rotulo.trim(),
    gravar: async (novo, ant) => {
      const mud = (["rotulo", "equipamento_tipo", "espaco_tipo"] as const).filter((k) => novo[k] !== ant[k]);
      if (!mud.length || !l.id) return;
      const dados = (x: C) => Object.fromEntries(mud.map((k) => [k, k === "rotulo" ? x[k].trim() : x[k] || null]));
      await g.executar({
        rotulo: `Outro sistema «${novo.rotulo.trim()}»`,
        chamar: () => rpcSistemas.editar(idLead, l.id!, dados(novo)),
        desfazer: () => rpcSistemas.editar(idLead, l.id!, dados(ant)),
      });
    },
  });
  const v = c.valor;
  const nome = l.rotulo ?? "";
  if (!pode) {
    return <p className="text-xs text-muted-foreground">{EQUIPAMENTOS.find((x) => x.valor === v.equipamento_tipo)?.rotulo ?? "Outro"}{v.espaco_tipo ? ` · ${ESPACOS.find((x) => x.valor === v.espaco_tipo)?.rotulo ?? v.espaco_tipo}` : ""}</p>;
  }
  return (
    <div className="bmg-sis-outro-meta">
      <input aria-label={`${nome}: nome`} className="bmg-fl-in bmg-fl-caixa" maxLength={150} value={v.rotulo} aria-invalid={c.invalido || undefined}
        onChange={(e) => c.mudar({ ...v, rotulo: e.target.value })} onBlur={c.sair} />
      <select aria-label={`${nome}: tipo de equipamento`} className="bmg-fl-in bmg-fl-caixa" value={v.equipamento_tipo}
        onChange={(e) => c.mudar({ ...v, equipamento_tipo: e.target.value }, true)}>
        {EQUIPAMENTOS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
      </select>
      <select aria-label={`${nome}: espaço`} className="bmg-fl-in bmg-fl-caixa" value={v.espaco_tipo}
        onChange={(e) => c.mudar({ ...v, espaco_tipo: e.target.value }, true)}>
        <option value="">Espaço (opcional)</option>
        {ESPACOS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
      </select>
    </div>
  );
}

/* ------------------------------------------------------------------ «+ Outro sistema» ------------------------------------------------------------------ */

function NovoOutro({ idLead, aoFechar }: { idLead: string; aoFechar: () => void }) {
  const g = useGravacao();
  const id = useId();
  const [rotulo, setRotulo] = useState("");
  const [equip, setEquip] = useState("outro");
  const [espaco, setEspaco] = useState("");
  const [existe, setExiste] = useState<Estado>("");
  const [aGravar, setAGravar] = useState(false);
  const submeter = async (e: FormEvent) => {
    e.preventDefault();
    const nome = rotulo.trim();
    if (!nome) return;
    let novo: string | null = null;
    setAGravar(true);
    try {
      await g.executar({
        rotulo: `Outro sistema «${nome}» acrescentado`,
        chamar: async () => {
          const r = await rpcSistemas.adicionar(idLead, {
            rotulo: nome, equipamento_tipo: equip, ...(espaco ? { espaco_tipo: espaco } : {}),
            ...(existe ? { existe: existe === "sim" ? true : existe === "nao" ? false : "verificar" } : {}),
          });
          novo = r?.id ?? null;
        },
        desfazer: async () => { if (novo) await rpcSistemas.remover(idLead, novo); },
      });
      aoFechar();
    } catch { /* o toast já mostrou o erro do servidor */ } finally { setAGravar(false); }
  };
  return (
    <form className="bmg-sis-novo bmg-entra" onSubmit={submeter} aria-label="Outro sistema" data-testid="bmg-sis-novo">
      <div className="bmg-sis-novo-g">
        <label className="bmg-sis-campo" htmlFor={`${id}-n`}>
          <span className="bmg-fl-rot">Nome do sistema</span>
          <input id={`${id}-n`} className="bmg-fl-in bmg-fl-caixa" maxLength={150} required autoFocus placeholder="p.ex. Painéis solares" value={rotulo} onChange={(e) => setRotulo(e.target.value)} />
        </label>
        <label className="bmg-sis-campo" htmlFor={`${id}-t`}>
          <span className="bmg-fl-rot">Tipo de equipamento</span>
          <select id={`${id}-t`} className="bmg-fl-in bmg-fl-caixa" value={equip} onChange={(e) => setEquip(e.target.value)}>
            {EQUIPAMENTOS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
          </select>
        </label>
        <label className="bmg-sis-campo" htmlFor={`${id}-e`}>
          <span className="bmg-fl-rot">Espaço (opcional)</span>
          <select id={`${id}-e`} className="bmg-fl-in bmg-fl-caixa" value={espaco} onChange={(e) => setEspaco(e.target.value)}>
            <option value="">—</option>
            {ESPACOS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
          </select>
        </label>
        <div className="bmg-sis-campo">
          <span className="bmg-fl-rot">Existe</span>
          <TresEstados valor={existe} pode rotulo="Outro sistema: existe" aoMudar={setExiste} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Tem as mesmas colunas dos sistemas da lista (unidades, quem executa, visitas por ano, horas ou €) e entra no cálculo do S2 da mesma forma.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="bmg-btn-pri gap-1.5" disabled={!rotulo.trim() || aGravar}><Plus className="h-4 w-4" aria-hidden="true" />Acrescentar</Button>
        <Button type="button" variant="outline" className="gap-1.5" onClick={aoFechar}><X className="h-4 w-4" aria-hidden="true" />Cancelar</Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ a secção ------------------------------------------------------------------ */

export function SistemasManutencao({ qn, s }: { qn: QuestionarioLead; s: SeccaoLead }) {
  const { fonte, perguntasVisiveis, q } = useQuestFicha();
  const g = useGravacao();
  const { confirmar, dialogo } = useConfirmarLead();
  const [novo, setNovo] = useState(false);
  const [aAplicar, setAAplicar] = useState(false);
  const f = fonte(qn);
  const pode = qn.pode_responder;
  const idLead = q?.lead_id ?? "";
  const pExiste = perguntaExiste(s.perguntas);
  const sug = useSistemasSugestoes(idLead, s.visivel !== false);
  const porLinha = new Map((sug.dados?.sugestoes ?? []).filter((x) => x.pendente).map((x) => [x.linha, x]));

  if (!pExiste) return null;
  const est = (l: LinhaLead) => estadoDe(f.texto(pExiste, refDe(l)));
  const fixas = s.linhas.filter((l) => !l.outro && l.chave);
  const outros = s.linhas.filter((l) => l.outro || (!l.chave && l.id));
  const todas = [...fixas, ...outros];
  const n = { sim: 0, nao: 0, verificar: 0, por: 0 };
  for (const l of todas) { const e = est(l); if (e === "") n.por += 1; else n[e] += 1; }

  const responder = (ref: string, v: Estado) => {
    const ant = f.texto(pExiste, ref);
    if (ant !== v) void f.gravar(pExiste, ref)(v, ant).catch(() => undefined);
  };
  // «Aplicar sugestões como "A verificar"»: só nos sugeridos ainda por responder (nunca muda uma resposta dada).
  const aplicaveis = fixas.filter((l) => l.chave && porLinha.has(l.chave) && est(l) === "");
  const aplicar = async () => {
    setAAplicar(true);
    try {
      for (const l of aplicaveis) {
        const ref = refDe(l);
        await f.gravar(pExiste, ref)(VERIFICAR, f.texto(pExiste, ref)).catch(() => undefined);
      }
    } finally { setAAplicar(false); }
  };
  const apagar = (l: LinhaLead) => confirmar({
    titulo: `Apagar o sistema «${l.rotulo ?? ""}»?`,
    texto: "Sai desta lead com as respostas dele (unidades, visitas, horas ou €). Os sistemas da lista-padrão não mudam.",
    acao: "Apagar sistema", perigo: true,
    aoConfirmar: () => { if (l.id) void g.executar({ rotulo: `Outro sistema «${l.rotulo ?? ""}» apagado`, chamar: () => rpcSistemas.remover(idLead, l.id!) }).catch(() => undefined); },
  });

  const grupos = new Map<string, LinhaLead[]>();
  for (const l of fixas) grupos.set(l.grupo ?? "", [...(grupos.get(l.grupo ?? "") ?? []), l]);
  const item = (l: LinhaLead, outro = false) => (
    <ItemSistema key={refDe(l)} l={l} f={f} pExiste={pExiste} colunas={perguntasVisiveis(s, refDe(l))} sug={l.chave ? porLinha.get(l.chave) : undefined}
      pode={pode} responder={responder} idLead={idLead} aoApagar={outro ? () => apagar(l) : undefined} />
  );
  const feitas = (ls: LinhaLead[]) => ls.filter((l) => est(l) !== "").length;
  const porVerificar = s.por_verificar ?? [];

  return (
    <div className="bmg-sis" data-testid="bmg-sis">
      <div className="bmg-sis-intro">
        <p>{EXPLICACAO_SISTEMAS}</p>
        <div className="bmg-sis-cont" aria-live="polite" data-testid="bmg-sis-contador">
          <span className="bmg-sis-n sim"><b className="bmg-num">{n.sim}</b> sim</span>
          <span className="bmg-sis-n nao"><b className="bmg-num">{n.nao}</b> não</span>
          <span className="bmg-sis-n verificar"><b className="bmg-num">{n.verificar}</b> a verificar</span>
          {n.por ? <span className="bmg-sis-n por"><b className="bmg-num">{n.por}</b> por responder</span> : null}
        </div>
      </div>
      {porVerificar.length ? (
        <p className="bmg-sis-aviso" role="status">
          <CircleHelp className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{porVerificar.length === 1 ? "1 sistema por verificar na visita" : `${porVerificar.length} sistemas por verificar na visita`} ({porVerificar.join(", ")}): não entram no orçamento enquanto não se confirmar se existem.</span>
        </p>
      ) : null}
      {pode && aplicaveis.length ? (
        <div className="bmg-sis-sugbar">
          <span className="min-w-0 text-sm"><Sparkles className="mr-1 inline h-4 w-4 align-[-3px] text-[var(--bmg-a-t)]" aria-hidden="true" />
            {aplicaveis.length === 1 ? "1 sistema provável" : `${aplicaveis.length} sistemas prováveis`} pelo que já se sabe da lead. Uma sugestão não é resposta: confirme na visita.</span>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={aAplicar} onClick={() => void aplicar()}>
            <CircleHelp className="h-4 w-4" aria-hidden="true" />Aplicar sugestões como "A verificar"
          </Button>
        </div>
      ) : null}

      {[...grupos.entries()].map(([gr, ls]) => (
        <section key={gr} className="bmg-sis-area" aria-label={gr ? `${s.titulo} · ${gr}` : s.titulo}>
          {gr ? <h4 className="bmg-sis-area-t">{gr}<span className="bmg-num">{feitas(ls)}/{ls.length}</span></h4> : null}
          <ul className="bmg-sis-lista">{ls.map((l) => item(l))}</ul>
        </section>
      ))}

      {outros.length || (pode && s.aceita_outros) ? (
        <section className="bmg-sis-area" aria-label={`${s.titulo} · Outros`}>
          <h4 className="bmg-sis-area-t">Outros{outros.length ? <span className="bmg-num">{feitas(outros)}/{outros.length}</span> : null}</h4>
          {outros.length ? <ul className="bmg-sis-lista">{outros.map((l) => item(l, true))}</ul> : null}
          {pode && s.aceita_outros ? (
            novo ? <NovoOutro idLead={idLead} aoFechar={() => setNovo(false)} /> : (
              <Button type="button" variant="outline" className="bmg-fl-mais gap-1.5" onClick={() => setNovo(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />Outro sistema
              </Button>
            )
          ) : null}
        </section>
      ) : null}
      {dialogo}
    </div>
  );
}
