// BMG-Services (fase 1): os painéis da Maquete e do Corte (painelResumo, painel e listaEspacos do protótipo):
//  - «O que se passa hoje»: os cartões da BMClean (tarefas de limpeza e quantas em atraso), da BM24 (equipamentos e quantos
//    precisam de atenção) e da BMConcierge («Hoje: Joaquim, Marta» e as encomendas por entregar), cada um só a quem vê a área;
//    as ocorrências por resolver (levam ao espaço) e a administração do condomínio;
//  - o espaço escolhido (folha à direita, sem bloquear a maquete; Esc fecha): tipo · nível, notas, ações com as permissões de
//    sempre, «Hoje neste espaço», as ocorrências e os equipamentos do espaço;
//  - «Espaços do edifício» em botões, com uma bola nos que têm ocorrências abertas.
import { useEffect, useRef } from "react";
import { Check, Pencil, Plus, TriangleAlert, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { diasAte, relativoDias } from "@/hooks/bmg/useEquipamentos";
import { ROTULO_ESTADO_EQUIPAMENTO, ROTULO_ESTADO_OCORRENCIA, ROTULO_TIPO_EQUIPAMENTO, ROTULO_TIPO_ESPACO, type Espaco, type FichaEdificio } from "@/hooks/bmg/tipos";
import { ROTULO_ESTADO_LIMPEZA, type LeituraConcierge, type LeituraLimpeza } from "@/hooks/bmg/tiposF4";
import { Avatar, ChipEmpresa, ChipServico, Selo, SeloPrioridade, SeloSla, fData, fDataHora } from "../pecas";
import { equipamentoComAtencao, nomesDeServico, ordemOcorrencias, pessoasHoje, porResolver, revisaoEmAtraso } from "./regrasFicha";
import { textoFrequencia } from "./SeparadorLimpeza";
import "./ficha.css";

/** «O que se passa hoje» (o resumo do edifício). `sobre3d` = em vidro por cima da base da maquete. */
export function PainelResumo({ ficha, espacos, verManutencao, sobre3d, aoEscolherEspaco, aoAbrirOcorrencia, limpeza, concierge }: {
  ficha: FichaEdificio;
  espacos: readonly Espaco[];
  verManutencao: boolean;
  sobre3d?: boolean;
  aoEscolherEspaco: (id: string) => void;
  aoAbrirOcorrencia: (id: string) => void;
  /** Fase 4: só com a área visível (`ver` do servidor). */
  limpeza?: LeituraLimpeza | null;
  concierge?: LeituraConcierge | null;
}) {
  const b = ficha.edificio;
  const ab = porResolver(ficha.ocorrencias ?? []);
  const eq = ficha.equipamentos ?? [];
  const ea = eq.filter((q) => equipamentoComAtencao(q));
  const comBm24 = (b.servicos ?? []).includes("manutencao") && verManutencao;
  const comClean = !!limpeza?.ver && ((b.servicos ?? []).includes("limpeza") || (limpeza.resumo?.total ?? 0) > 0);
  const lTot = limpeza?.resumo?.total ?? 0, lAt = limpeza?.resumo?.atraso ?? 0;
  const comConc = !!concierge?.ver && (!!concierge.tem_concierge || (b.servicos ?? []).includes("concierge"));
  const deServico = nomesDeServico(concierge?.hoje_de_servico);
  const enc = concierge?.encomendas?.por_entregar?.length ?? 0;
  const nomeEsp = (id: string | null) => (id ? espacos.find((s) => s.id === id)?.nome : null) ?? "Sem espaço";
  return (
    <aside className={`bmg-pn bmg-pn-resumo${sobre3d ? " sobre-3d" : ""}`} aria-label="Resumo do edifício">
      <div className="ar-h grid gap-1.5">
        <p className="sobre">Resumo</p>
        <h2>O que se passa hoje</h2>
        <p className="sub">Toque num piso ou espaço da maquete para ver tudo o que lá acontece e registar trabalho.</p>
      </div>
      {comClean || comBm24 || comConc ? (
        <div className="ar-r grid gap-2">
          {comClean ? (
            <div className="bmg-res" data-testid="bmg-res-limpeza">
              <ChipServico s="limpeza" />
              <b>{lTot} {lTot === 1 ? "tarefa de limpeza" : "tarefas de limpeza"}</b>
              <span className={`l2${lAt ? " alarme" : ""}`}>{lAt ? `${lAt} em atraso` : "Tudo em dia"}</span>
            </div>
          ) : null}
          {comBm24 ? (
            <div className="bmg-res">
              <ChipServico s="manutencao" />
              <b>{eq.length} {eq.length === 1 ? "equipamento" : "equipamentos"}</b>
              <span className={`l2${ea.length ? " alarme" : ""}`}>{ea.length ? `${ea.length} a precisar de atenção` : "Tudo operacional"}</span>
            </div>
          ) : null}
          {comConc ? (
            <div className="bmg-res" data-testid="bmg-res-concierge">
              <ChipServico s="concierge" />
              <b>{deServico ? `Hoje: ${deServico}` : "Sem turno hoje"}</b>
              <span className={`l2${enc ? " alarme" : ""}`}>{enc ? `${enc} ${enc === 1 ? "encomenda por entregar" : "encomendas por entregar"}` : "Sem encomendas pendentes"}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      <section className="ar-o" aria-labelledby="pn-oc-h">
        <h3 id="pn-oc-h">Ocorrências por resolver <span className="n">{ab.length}</span></h3>
        {ab.length ? (
          <ul className="bmg-pn-lista">
            {ab.map((o) => (
              <li key={o.id}>
                <button type="button" className="bmg-pn-it" onClick={() => (o.espaco_id ? aoEscolherEspaco(o.espaco_id) : aoAbrirOcorrencia(o.id))}>
                  <SeloPrioridade p={o.prioridade} />
                  <span className="t"><strong>{o.titulo}</strong><span>{nomeEsp(o.espaco_id)} · {o.empresa ?? "—"}</span></span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="vazio-p">Nada por resolver neste edifício.</p>}
      </section>
      <section className="ar-a" aria-labelledby="pn-adm-h">
        <h3 id="pn-adm-h">Administração</h3>
        <p className="text-sm">
          {b.admin_nome || "—"}
          {b.contacto_nome || b.telefone ? <span className="block text-muted-foreground">{[b.contacto_nome, b.telefone].filter(Boolean).join(" · ")}</span> : null}
        </p>
      </section>
    </aside>
  );
}

/** O painel do espaço escolhido (folha à direita). */
export function PainelEspaco({ ficha, espaco, verManutencao, aoFechar, aoAbrirOcorrencia, aoNovaOcorrencia, aoNovoEquipamento, aoEditarEspaco, aoAbrirEquipamento, limpeza, concierge, aoLimpezaFeita }: {
  ficha: FichaEdificio;
  espaco: Espaco;
  verManutencao: boolean;
  aoFechar: () => void;
  aoAbrirOcorrencia: (id: string) => void;
  /** Só com permissão (sem ela o botão não aparece). */
  aoNovaOcorrencia?: () => void;
  aoNovoEquipamento?: () => void;
  aoEditarEspaco?: () => void;
  aoAbrirEquipamento?: (id: string) => void;
  /** Fase 4: as limpezas do espaço e a portaria de hoje (só com a área visível). */
  limpeza?: LeituraLimpeza | null;
  concierge?: LeituraConcierge | null;
  aoLimpezaFeita?: (tarefa: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titulo.current?.focus({ preventScroll: true }); }, [espaco.id]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog]")) aoFechar(); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [aoFechar]);
  const ocs = ordemOcorrencias((ficha.ocorrencias ?? []).filter((o) => o.espaco_id === espaco.id));
  const eqs = (ficha.equipamentos ?? []).filter((q) => q.espaco_id === espaco.id);
  const tarefasLimpeza = limpeza?.ver ? (limpeza.tarefas ?? []) : [];
  const lps = tarefasLimpeza.filter((t) => t.espaco_id === espaco.id);
  const pessoas = pessoasHoje(espaco.id, ficha, undefined, {
    limpezas: tarefasLimpeza, deServico: concierge?.ver ? concierge.hoje_de_servico : [], espacoTipo: espaco.tipo,
    empresaPortaria: concierge?.empresas_concierge?.[0]?.nome_curto ?? null,
  });
  const nivelado = espaco.tipo === "piso" || espaco.tipo === "rc" || espaco.tipo === "cave";
  const mostrarEq = verManutencao || eqs.length > 0;
  return (
    <aside ref={ref} className="bmg-pn bmg-pn-espaco" aria-labelledby="pn-esp-h" data-testid="bmg-painel-espaco">
      <div className="bmg-pn-cab">
        <div>
          <p className="sobre">{ROTULO_TIPO_ESPACO[espaco.tipo] ?? espaco.tipo}{nivelado && espaco.nivel != null ? ` · nível ${espaco.nivel}` : ""}</p>
          <h2 id="pn-esp-h" ref={titulo} tabIndex={-1} className="focus:outline-none">{espaco.nome}</h2>
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="Fechar painel do espaço" onClick={aoFechar}><X className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      {espaco.notas ? <p className="notas">{espaco.notas}</p> : null}
      {aoNovaOcorrencia || aoNovoEquipamento || aoEditarEspaco ? (
        <div className="bmg-pn-acoes">
          {aoNovaOcorrencia ? <Button type="button" size="sm" className="gap-1.5" onClick={aoNovaOcorrencia}><TriangleAlert className="h-4 w-4" aria-hidden="true" />Nova ocorrência aqui</Button> : null}
          {aoNovoEquipamento ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoNovoEquipamento}><Plus className="h-4 w-4" aria-hidden="true" />Novo equipamento</Button> : null}
          {aoEditarEspaco ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoEditarEspaco}><Pencil className="h-4 w-4" aria-hidden="true" />Espaço e notas</Button> : null}
        </div>
      ) : null}
      <section aria-labelledby="pn-hoje-h">
        <h3 id="pn-hoje-h">Hoje neste espaço</h3>
        {pessoas.length ? (
          <div className="bmg-pessoas">
            {pessoas.map((p) => (
              <span key={p.chave} className="bmg-pessoa-mini">
                <Avatar nome={p.nome} empresa={p.empresa} tamanho={30} />
                <span><b>{p.nome}</b><small>{p.tarefas.slice(0, 2).join(" · ")}{p.tarefas.length > 2 ? ` · +${p.tarefas.length - 2}` : ""}</small></span>
              </span>
            ))}
          </div>
        ) : <p className="vazio-p">Ninguém atribuído para hoje.</p>}
      </section>
      <section aria-labelledby="pn-esp-oc-h">
        <h3 id="pn-esp-oc-h">Ocorrências <span className="n">{ocs.length}</span></h3>
        {ocs.length ? (
          <ul className="bmg-pn-lista">
            {ocs.map((o) => (
              <li key={o.id}>
                <button type="button" className="bmg-pn-it" onClick={() => aoAbrirOcorrencia(o.id)}>
                  <SeloPrioridade p={o.prioridade} />
                  <span className="t">
                    <strong>{o.titulo}</strong>
                    <span>{o.empresa ?? "—"} · {o.responsavel_nome ?? "Por atribuir"} · {fDataHora(o.criada_em)}</span>
                    <span>{ROTULO_ESTADO_OCORRENCIA[o.estado] ?? o.estado}</span>
                  </span>
                  {o.estado !== "resolvida" ? <SeloSla o={o} /> : <span />}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="vazio-p">Sem ocorrências neste espaço.</p>}
      </section>
      {mostrarEq ? (
        <section aria-labelledby="pn-esp-eq-h">
          <h3 id="pn-esp-eq-h">Equipamentos <span className="n">{eqs.length}</span></h3>
          {eqs.length ? (
            <ul className="bmg-pn-lista">
              {eqs.map((q) => {
                const d = diasAte(q.proxima_revisao);
                const conteudo = (
                  <>
                    {q.estado ? <Selo tom={q.estado === "operacional" ? "ok" : q.estado === "revisao_agendada" ? "info" : "bad"}>{ROTULO_ESTADO_EQUIPAMENTO[q.estado]}</Selo> : <Wrench className="h-4 w-4" aria-hidden="true" />}
                    <span className="t">
                      <strong>{q.nome}</strong>
                      <span>
                        {q.marca || (q.tipo ? ROTULO_TIPO_EQUIPAMENTO[q.tipo] : "—")} · próxima revisão {d === null ? "sem data" : relativoDias(d)}
                        {revisaoEmAtraso(q) ? " (em atraso)" : ""} · {q.tecnico_nome ?? "sem técnico"}
                      </span>
                    </span>
                    <ChipEmpresa nome={q.empresa} />
                  </>
                );
                return (
                  <li key={q.id}>
                    {aoAbrirEquipamento && q.pode_editar
                      ? <button type="button" className="bmg-pn-it" onClick={() => aoAbrirEquipamento(q.id)} aria-label={`Alterar ${q.nome}`}>{conteudo}</button>
                      : <div className="bmg-pn-it">{conteudo}</div>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="vazio-p">Sem equipamentos registados.</p>}
        </section>
      ) : null}
      {limpeza?.ver ? (
        <section aria-labelledby="pn-esp-lp-h">
          <h3 id="pn-esp-lp-h">Limpeza <span className="n">{lps.length}</span></h3>
          {lps.length ? (
            <ul className="bmg-pn-lista">
              {lps.map((t) => (
                <li key={t.id} className="bmg-pn-it">
                  <Selo tom={t.estado === "atraso" ? "bad" : t.estado === "hoje" ? "warn" : "ok"}>{t.feita_hoje ? "Feita hoje" : ROTULO_ESTADO_LIMPEZA[t.estado]}</Selo>
                  <span className="t"><strong>{t.tarefa}</strong><span>{textoFrequencia(t.frequencia_dias)} · última {fData(t.ultima_em)} · {t.responsavel_nome ?? "por atribuir"}</span></span>
                  {aoLimpezaFeita && t.pode_registar && !t.feita_hoje ? (
                    <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => aoLimpezaFeita(t.id)}><Check className="h-4 w-4" aria-hidden="true" />Feita hoje<span className="sr-only">: {t.tarefa}</span></Button>
                  ) : <span />}
                </li>
              ))}
            </ul>
          ) : <p className="vazio-p">Sem tarefas de limpeza neste espaço.</p>}
        </section>
      ) : null}
    </aside>
  );
}

/** «Espaços do edifício» em botões (bola = ocorrências abertas). */
export function ListaEspacosBotoes({ espacos, ficha, selecionado, aoEscolher }: { espacos: readonly Espaco[]; ficha: FichaEdificio; selecionado: string | null; aoEscolher: (id: string) => void }) {
  const ab = new Set(porResolver(ficha.ocorrencias ?? []).map((o) => o.espaco_id));
  if (!espacos.length) return null;
  return (
    <div className="bmg-espacos">
      <h3 id="bmg-espacos-h">Espaços do edifício</h3>
      <ul className="bmg-espacos-lista" aria-labelledby="bmg-espacos-h">
        {espacos.map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={selecionado === s.id} onClick={() => aoEscolher(s.id)}>
              {ab.has(s.id) ? <span className="bmg-bola" aria-hidden="true" /> : null}
              {s.nome}
              {ab.has(s.id) ? <span className="sr-only"> (com ocorrências abertas)</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
