// 13/11: o ecrã de GESTÃO dos atributos do Catálogo (Medida, Cor, Tonalidade, Tipo de grelha, Textura, Brilho): criar e renomear atributos;
// criar, renomear, mudar a cor, ativar/desativar e ordenar opções. Só com products.edit (sem ela, leitura). Usa as peças do Catálogo
// (pecasForm, AmostraOpcao). Quem decide é a base (cat_* de 20270117600000): aqui só se mostra o que ela devolve e se relê depois de cada gravação.
// A Medida é fixa (1D/2D/3D + números, escreve-se em cada produto): só informação. Os atributos não se desativam.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp, Loader2, Pencil, Plus, Search, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CAMPO, NOTA, Campo, Chips } from "./pecasForm";
import { AmostraOpcao } from "./AmostraOpcao";
import { FotoDaOpcao } from "./FotoDaOpcao";
import { definirFotoAtributo } from "./fotoOpcaoDados";
import { definirAspetoAtributo, definirAspetoOpcao, resumoDoAspeto } from "./aspetoOpcaoDados";
import { AspetoOpcaoCampos } from "./AspetoOpcaoCampos";
import type { Superficie } from "./v2/catalogoModelo";
import { semAcentos } from "./ComboPesquisa";
import { normalizarHex } from "./atributosTexto";
import { guardarSiglaOpcao } from "./skuDados";
import { FormSigla, SiglaTexto } from "./siglasGestao";
import { BOTAO_ICONE as ICONE_PROTEGIDO, Razao, protegido } from "./gestaoPecas";
import { AINDA_NAO, criarOpcaoAtributo, type FichaProdutoReal } from "./fichaProdutoDados";
import {
  editarOpcao, guardarAtributo, lerAtributosGestao, reordenarOpcoes, type AtributoGestao, type OpcaoGestao, type ResG,
} from "./atributosGestao";

const BOTAO_ICONE = "grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40";
const BOTAO_TEXTO = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-input px-3.5 text-[15px] text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50";
const CARTAO = "rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-sm)] sm:p-5";
const ENTRA = "motion-safe:animate-in motion-safe:fade-in-0";
const SEM_PERMISSAO = "Não tem permissão para ver os atributos.";

const produtos = (n: number) => `${n} produto${n === 1 ? "" : "s"}`;
const opcoesDe = (n: number) => `${n} ${n === 1 ? "opção" : "opções"}`;
/** Subir/Descer sem `disabled` quando a razão é a pesquisa: fica no Tab e a razão lê-se (aria-describedby). */
const ARIA_DESLIGADO = "aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground";

type Aberto =
  | { t: "novoAtributo" }
  | { t: "renomear"; id: string }
  | { t: "novaOpcao"; id: string }
  | { t: "editarOpcao"; id: string }
  | { t: "siglaOpcao"; id: string };
/** O que espera confirmação: mudar o nome/cor de uma opção, ou o nome de um atributo, quando há produtos (ou não se sabe) a usá-lo. */
type Pendente = { t: "opcao"; nome: string | null; hex: string | null; aspeto: AspetoOpcao | null; opcao: OpcaoGestao } | { t: "atributo"; atributo: AtributoGestao; nome: string };
/** 25/11: o aspeto de uma opção (atributo com «Tem aspeto»): metal e superfície por omissão. */
interface AspetoOpcao { metal: boolean; superficie: Superficie | null }
/** O erro fica no sítio onde a ação foi feita: "novo", "ren:<atributo>", "nova:<atributo>", "ed:<opção>" ou "atr:<atributo>" (ativar, ordenar). */
interface Erro { onde: string; msg: string }

/* ------------------------------------------------------------------ formulário de uma opção (criar e editar) */
/** `temFoto`: o atributo tem foto, e então o hex é opcional (a foto pode ser a única cor). Ao enviar, `hex` é o #RRGGBB, null (sem hex) ou '' (limpar o hex que a opção tinha). */
function OpcaoForm({ temHex, temFoto, temAspeto, inicial, rotulo, criar, bloqueado, erro, idGuardar, onEnviar, onCancelar }: {
  temHex: boolean; temFoto: boolean; /** 25/11: o atributo tem «Tem aspeto»: aparecem «É metal» e a superfície por omissão */ temAspeto: boolean;
  inicial: { nome: string; hex: string | null; foto?: string | null; metal?: boolean; superficie?: Superficie | null }; rotulo: string; criar: boolean; bloqueado: boolean; erro: string | null; idGuardar: string;
  /** `aspeto`: o metal e a superfície, só se o atributo tem aspeto E eles mudaram; senão null. */
  onEnviar: (nome: string, hex: string | null, aspeto: AspetoOpcao | null) => void; onCancelar: () => void;
}) {
  const [nome, setNome] = useState(inicial.nome), [hex, setHex] = useState(inicial.hex ?? "");
  const [metal, setMetal] = useState(inicial.metal === true), [superficie, setSuperficie] = useState<Superficie | null>(inicial.superficie ?? null);
  const aspetoMudou = temAspeto && (metal !== (inicial.metal === true) || superficie !== (inicial.superficie ?? null));
  const msgHex = useId(), dica = useId();
  const hexOk = temHex ? normalizarHex(hex) : null;
  const hexVazio = hex.trim() === "";
  // a cor é obrigatória ao criar e quando a opção já a tinha; uma opção sem hex pode continuar sem. Num atributo com foto nunca é obrigatória
  const hexObrigatorio = temHex && !temFoto && hexVazio && (criar || inicial.hex != null);
  const limpaHex = temFoto && temHex && hexVazio && inicial.hex != null;
  const hexFormato = temHex && !hexVazio && !hexOk;
  const mudou = criar || nome.trim() !== inicial.nome || limpaHex || (temHex && !hexVazio && (hexOk ?? null) !== (inicial.hex?.toUpperCase() ?? null)) || aspetoMudou;
  const pode = !!nome.trim() && !hexObrigatorio && !hexFormato && mudou && !bloqueado;
  // a razão de o botão estar desligado, escrita (nunca só «cinzento»)
  const razao = !nome.trim() ? (criar ? null : "Escreva o nome da opção.") : hexObrigatorio ? "A cor é obrigatória." : hexFormato ? null : !mudou ? (temAspeto ? "Altere o nome, a cor ou o aspeto para guardar." : "Altere o nome ou a cor para guardar.") : null;
  return (
    <div className={cn("grid gap-3 rounded-xl border border-border bg-card p-3", ENTRA)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rot="Nome da opção">{(id) => <input id={id} value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} autoFocus />}</Campo>
        {temHex && (
          <Campo rot="Cor em hexadecimal (#RRGGBB)" dica={temFoto ? "Opcional: a foto pode ser a cor. Ex.: #1A2B3C" : criar ? "Obrigatório nas cores. Ex.: #1A2B3C" : undefined}>{(id) => (
            <>
              <span className="flex items-center gap-2">
                <AmostraOpcao foto={inicial.foto} hex={hexOk} nome={nome} />
                <input id={id} value={hex} onChange={(e) => setHex(e.target.value)} placeholder="#RRGGBB" maxLength={7} autoCapitalize="off" spellCheck={false}
                  aria-invalid={hexFormato} aria-describedby={hexFormato ? msgHex : undefined} className={cn(CAMPO, "tabular-nums")} />
              </span>
              {hexFormato && <span id={msgHex} className="text-sm text-red-700 dark:text-red-400">Use o formato #RRGGBB, por exemplo #1A2B3C.</span>}
            </>
          )}</Campo>
        )}
      </div>
      {temAspeto && <AspetoOpcaoCampos metal={metal} superficie={superficie} onMetal={setMetal} onSuperficie={setSuperficie} desativado={bloqueado} />}
      {erro && <p className="text-[15px] text-red-700 dark:text-red-400" role="alert">{erro}</p>}
      {razao && <p id={dica} className="text-sm text-muted-foreground">{razao}</p>}
      <div className="flex flex-wrap gap-2">
        <Button id={idGuardar} className="min-h-11 text-[15px]" disabled={!pode} aria-describedby={razao ? dica : undefined} onClick={() => onEnviar(nome.trim(), limpaHex ? "" : hexOk, aspetoMudou ? { metal, superficie } : null)}>{rotulo}</Button>
        <Button variant="outline" className="min-h-11 text-[15px]" onClick={onCancelar} disabled={bloqueado}>Cancelar</Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ confirmação no próprio ecrã */
function Confirmar({ p, aGravar, erro, onConfirmar, onVoltar }: { p: Pendente; aGravar: boolean; erro: string | null; onConfirmar: () => void; onVoltar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tit = useId(), desc = useId();
  useEffect(() => { ref.current?.focus(); }, []);
  const n = p.t === "opcao" ? p.opcao.usados : p.atributo.usados;
  const titulo = p.t === "atributo"
    ? `Mudar o nome de «${p.atributo.nome}» para «${p.nome}»?`
    : `Mudar ${p.nome && p.hex !== null ? "o nome e a cor" : p.nome ? "o nome" : "a cor"} de «${p.opcao.nome}»?`;
  const texto = p.t === "atributo"
    ? (n == null ? "Este atributo pode estar a ser usado por produtos: o novo nome aparece em todos." : `Este atributo é usado por ${produtos(n)}: o novo nome aparece em todos.`)
    : (n == null ? "Esta opção pode estar a ser usada por produtos: a mudança vai a todos." : `Esta opção é usada por ${produtos(n)}: a mudança altera ${n === 1 ? "esse produto" : `esses ${n} produtos`}.`);
  // grupo (não modal): o resto do ecrã continua à vista; o foco vai para aqui ao abrir
  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby={tit} aria-describedby={desc} onKeyDown={(e) => { if (e.key === "Escape" && !aGravar) { e.stopPropagation(); onVoltar(); } }}
      className={cn("grid gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3 outline-none", ENTRA)}>
      <p id={tit} className="text-[15px] font-medium">{titulo}</p>
      <p id={desc} className={NOTA}>{texto}</p>
      {erro && <p className="text-[15px] text-red-700 dark:text-red-400" role="alert">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 text-[15px]" disabled={aGravar} onClick={onConfirmar}>
          {aGravar && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}Confirmar
        </Button>
        <Button variant="outline" className="min-h-11 text-[15px]" disabled={aGravar} onClick={onVoltar}>Voltar</Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ o ecrã */
/** `embutido` (13/11): dentro do ecrã de gestão do Catálogo (GestaoCatalogo), que já tem o «Voltar ao Catálogo» e o título: aqui ficam só a nota e o conteúdo. */
export function GestaoAtributos({ real, voltar, anunciar, embutido = false }: { real: FichaProdutoReal; voltar: () => void; anunciar: (msg: string) => void; embutido?: boolean }) {
  const { org, podeEditar } = real;
  const [lista, setLista] = useState<AtributoGestao[] | null>(null);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  const [semPermissao, setSemPermissao] = useState(false);
  const [desatualizado, setDesatualizado] = useState(false);
  const [aGravar, setAGravar] = useState(false);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [erro, setErro] = useState<Erro | null>(null);
  const [pend, setPend] = useState<Pendente | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  /** Os painéis abertos (ids dos atributos): tudo fechado por omissão; sobrevive a gravar e reler. */
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const temLista = useRef(false), ocupado = useRef(false), orgAtual = useRef(org), listaAtual = useRef<AtributoGestao[] | null>(null);
  orgAtual.current = org;
  /** Fechar um painel fecha também o formulário de opção (nova ou editar) e a confirmação de opção desse atributo, sem repor foco. */
  const soltar = (a: AtributoGestao) => {
    const ids = new Set(a.opcoes.map((o) => o.id));
    setAberto((x) => (x && ((x.t === "novaOpcao" && x.id === a.id) || ((x.t === "editarOpcao" || x.t === "siglaOpcao") && ids.has(x.id))) ? null : x));
    setPend((p) => (p && p.t === "opcao" && ids.has(p.opcao.id) ? null : p));
  };
  const alternar = (a: AtributoGestao) => {
    if (abertos.has(a.id)) soltar(a);
    setAbertos((s) => { const n = new Set(s); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; });
  };
  const fecharTodos = (l: AtributoGestao[]) => { l.forEach(soltar); setAbertos(new Set()); };
  const msg = (onde: string) => (erro?.onde === onde ? erro.msg : null);

  /** Devolve a lista lida, ou null se a leitura falhou ou a organização mudou entretanto (quem chama não deve agir sobre ela). */
  const reler = useCallback(async (): Promise<AtributoGestao[] | null> => {
    const deste = org;
    const r = await lerAtributosGestao(org);
    if (orgAtual.current !== deste) return null; // a organização mudou entretanto: esta resposta já não vale
    if (r.ok) { temLista.current = true; listaAtual.current = r.v; setLista(r.v); setErroLeitura(null); setSemPermissao(false); setDesatualizado(false); return r.v; }
    if (temLista.current) { setDesatualizado(true); return null; }
    if (r.codigo === "CT001") { setSemPermissao(true); setErroLeitura(SEM_PERMISSAO); return null; }
    setErroLeitura(r.erro);
    return null;
  }, [org]);
  // ao mudar de organização, nada da anterior fica no ecrã
  useEffect(() => {
    temLista.current = false; ocupado.current = false; listaAtual.current = null;
    setLista(null); setErroLeitura(null); setSemPermissao(false); setDesatualizado(false); setAGravar(false); setAberto(null); setErro(null); setPend(null); setAbertos(new Set());
    void reler();
  }, [reler]);
  // depois de fechar um formulário, gravar ou mexer na ordem, o foco volta a um botão que exista (o primeiro da lista que esteja ativo)
  useEffect(() => {
    if (!foco) return;
    // se o alvo já não existe (painel fechado, opção desmontada), o foco vai para o botão do painel do atributo a que o pedido pertence
    const doAtributo = (i: string) => {
      const [p, resto] = [i.slice(0, i.indexOf("-")), i.slice(i.indexOf("-") + 1)];
      if (["nova", "gc", "gn", "ren", "tog"].includes(p)) return resto;
      return (listaAtual.current ?? []).find((a) => a.opcoes.some((o) => o.id === resto))?.id;
    };
    const ids = foco.split("|");
    const atr = ids.map(doAtributo).find(Boolean);
    const el = [...ids, ...(atr ? [`tog-${atr}`] : [])].map((i) => document.getElementById(i) as HTMLButtonElement | null).find((x) => x && !x.disabled);
    el?.focus();
    setFoco(null);
  }, [foco, lista, aberto, pend]);

  /** Grava, relê SEMPRE (também se falhou: o ecrã não pode ficar a mentir) e avisa o Catálogo, também se falhou (tolerante). Devolve true se gravou. */
  const correr = async (op: () => Promise<ResG<unknown>>, aviso: string, onde: string, aoLer?: (lida: AtributoGestao[] | null) => void): Promise<boolean> => {
    if (ocupado.current) return false;
    ocupado.current = true;
    setAGravar(true); setErro(null);
    try {
      const r = await op();
      const lida = await reler();
      if (r.ok) aoLer?.(lida);
      try { await real.recarregar(); } catch { /* o Catálogo relê na próxima vez */ }
      if (!r.ok) { setErro({ onde, msg: r.erro }); return false; }
      anunciar(aviso);
      return true;
    } finally { ocupado.current = false; setAGravar(false); }
  };
  const abrir = (a: Aberto) => { setAberto(a); setErro(null); setPend(null); };
  const fechar = (focar?: string) => { setAberto(null); setErro(null); setPend(null); if (focar) setFoco(focar); };

  const criarAtributo = (nome: string, tipo: "lista" | "medida", temHex: boolean, temFoto: boolean, temAspeto: boolean) => {
    // os ids de ANTES de gravar; o que a releitura trouxe a mais E tem este nome foi criado por esta ação (não por outro utilizador), e abre-se
    const antes = new Set((listaAtual.current ?? []).map((x) => x.id)), nomeNovo = semAcentos(nome.trim());
    let novos: string[] = [];
    const comFoto = tipo === "lista" && temHex && temFoto, comAspeto = tipo === "lista" && temAspeto;
    void correr(() => guardarAtributo(org, { atributo: null, nome, tipo, temHex: tipo === "lista" && temHex }), `Atributo «${nome}» criado.`, "novo", (lida) => {
      novos = (lida ?? []).filter((x) => !antes.has(x.id) && semAcentos(x.nome.trim()) === nomeNovo).map((x) => x.id);
      if (novos.length) setAbertos((s) => new Set([...s, ...novos]));
    }).then(async (ok) => {
      if (!ok) return;
      // o formulário fecha sempre (deixá-lo aberto convidava a criar o atributo outra vez, duplicado)
      fechar("novo-atributo");
      // não se sabe qual é o atributo criado: o aviso fica na página
      if ((comFoto || comAspeto) && novos.length !== 1) {
        const ligar = comFoto && comAspeto ? "«Tem foto» e «Tem aspeto»" : comFoto ? "«Tem foto»" : "«Tem aspeto»";
        setErro({ onde: "pagina", msg: `O atributo «${nome}» foi criado, mas não foi possível ligar ${ligar}. Confirme na lista abaixo: não o crie outra vez.` }); return;
      }
      // o interruptor «Tem foto» liga-se depois de o atributo existir; se a base recusar, o atributo fica criado SEM foto e a mensagem aparece nele
      if (comFoto) {
        await correr(async () => {
          const r = await definirFotoAtributo(org, novos[0], true);
          return r.ok === false ? { ...r, erro: `O atributo «${nome}» foi criado sem foto: ${r.erro} A foto só se escolhe ao criar o atributo: avise a equipa técnica antes de lhe juntar opções.` } : r;
        }, `Atributo «${nome}» com foto.`, `atr:${novos[0]}`);
      }
      // 25/11: o interruptor «Tem aspeto» também se liga depois de o atributo existir; ao contrário da foto, pode ligar-se depois a qualquer momento
      if (comAspeto) {
        await correr(async () => {
          const r = await definirAspetoAtributo(org, novos[0], true);
          return r.ok === false ? { ...r, erro: `O atributo «${nome}» foi criado sem aspeto: ${r.erro} Ligue «Tem aspeto» no próprio atributo.` } : r;
        }, `Atributo «${nome}» com aspeto.`, `atr:${novos[0]}`);
      }
    });
  };
  /** O interruptor «Tem aspeto» de um atributo existente (muda-se a qualquer momento; desligar não apaga o aspeto das opções). */
  const mudarAspeto = (a: AtributoGestao, tem: boolean) =>
    void correr(() => definirAspetoAtributo(org, a.id, tem), `«${a.nome}»: aspeto ${tem ? "ligado" : "desligado"}.`, `atr:${a.id}`);
  const gravarNomeAtributo = (a: AtributoGestao, nome: string) =>
    correr(() => guardarAtributo(org, { atributo: a.id, nome, tipo: null, temHex: null }), `Atributo «${nome}» guardado.`, `ren:${a.id}`).then((ok) => { if (ok) fechar(`ren-${a.id}`); });
  /** Renomear um atributo usado por produtos (ou de uso desconhecido) pede confirmação; sem produtos, grava logo. */
  const pedirRenomear = (a: AtributoGestao, nome: string) => {
    if (a.usados === 0) { void gravarNomeAtributo(a, nome); return; }
    setErro(null); setPend({ t: "atributo", atributo: a, nome });
  };
  /** Cria a opção e, só se o aspeto mudou, grava-o a seguir na opção nova (a base separa as duas gravações). Se a segunda falhar, a opção fica criada e o formulário fecha com o aviso. */
  const criarOpcaoNova = (a: AtributoGestao, nome: string, hex: string | null, aspeto: AspetoOpcao | null) => {
    let parcial: string | null = null;
    void correr(async () => {
      const r = await criarOpcaoAtributo(org, a.id, nome, a.temHex ? hex : null);
      if (r.ok === false || !aspeto) return r;
      const s = await definirAspetoOpcao(org, r.v.id, aspeto);
      if (s.ok === false) { parcial = `Opção «${nome}» criada sem o aspeto: ${s.erro}`; return { ok: false as const, erro: parcial }; }
      return r;
    }, `Opção «${nome}» criada.`, `nova:${a.id}`).then((ok) => {
      if (ok) { fechar(`nova-${a.id}`); return; }
      if (parcial) { fechar(`nova-${a.id}`); setErro({ onde: `atr:${a.id}`, msg: parcial }); }
    });
  };
  /** Grava a opção (nome e cor, se mudaram) e DEPOIS o aspeto (só se mudou). Só o aspeto mudou: não se chama cat_editar_opcao. Se o aspeto falhar, a opção já ficou guardada e a mensagem di-lo. */
  const gravarOpcao = (o: OpcaoGestao, nome: string | null, hex: string | null, aspeto: AspetoOpcao | null) => {
    const mudaOpcao = nome !== null || hex !== null || !aspeto;
    return correr(async () => {
      if (mudaOpcao) { const r = await editarOpcao(org, o.id, { nome, hex, ativo: null }); if (r.ok === false || !aspeto) return r; }
      const s = await definirAspetoOpcao(org, o.id, aspeto!);
      return s.ok === false && mudaOpcao ? { ...s, erro: `Opção guardada sem o aspeto: ${s.erro}` } : s;
    }, `Opção «${nome ?? o.nome}» guardada.`, `ed:${o.id}`).then((ok) => { if (ok) fechar(`ed-${o.id}`); });
  };
  /** Nome ou cor de uma opção usada por produtos: pede confirmação antes; sem uso (ou sem mudança dessas), grava logo. Só o aspeto mudou: grava logo, sem confirmação. */
  const pedirGravarOpcao = (o: OpcaoGestao, nome: string, hex: string | null, aspeto: AspetoOpcao | null) => {
    const nomeNovo = nome !== o.nome ? nome : null;
    // hex "" = limpar a cor que a opção tinha (só num atributo com foto); sem cor antes, "" não muda nada
    const hexNovo = hex === "" ? (o.hex ? "" : null) : hex && hex !== (o.hex?.toUpperCase() ?? null) ? hex : null;
    if (!nomeNovo && hexNovo === null) { if (aspeto) void gravarOpcao(o, null, null, aspeto); else fechar(`ed-${o.id}`); return; }
    if (o.usados === 0) { void gravarOpcao(o, nomeNovo, hexNovo, aspeto); return; }
    setErro(null); setPend({ t: "opcao", nome: nomeNovo, hex: hexNovo, aspeto, opcao: o });
  };
  /** 16/11: a sigla de uma opção (SKU); só vale para os SKU futuros. */
  const gravarSigla = (o: OpcaoGestao, sigla: string) =>
    void correr(() => guardarSiglaOpcao(org, o.id, sigla), `Sigla de «${o.nome}» guardada: ${sigla}.`, `sig:${o.id}`).then((ok) => { if (ok) fechar(`sig-${o.id}`); });
  const confirmar = () => {
    if (!pend) return;
    if (pend.t === "atributo") void gravarNomeAtributo(pend.atributo, pend.nome); else void gravarOpcao(pend.opcao, pend.nome, pend.hex, pend.aspeto);
  };
  const voltarDaConfirmacao = () => {
    if (!pend) return;
    setFoco(pend.t === "atributo" ? `gn-${pend.atributo.id}` : `gu-${pend.opcao.id}`);
    setPend(null);
  };
  const ativar = (a: AtributoGestao, o: OpcaoGestao, ativo: boolean) =>
    void correr(() => editarOpcao(org, o.id, { nome: null, hex: null, ativo }), `Opção «${o.nome}» ${ativo ? "reativada" : "desativada"}.`, `atr:${a.id}`).then(() => setFoco(`act-${o.id}`));
  const mover = (a: AtributoGestao, i: number, d: -1 | 1) => {
    const ids = a.opcoes.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    const id = a.opcoes[i].id;
    void correr(() => reordenarOpcoes(org, a.id, ids), `«${a.opcoes[i].nome}» passou para a posição ${i + d + 1} de ${a.opcoes.length}.`, `atr:${a.id}`).then(() => setFoco(d === 1 ? `desc-${id}|sub-${id}` : `sub-${id}|desc-${id}`));
  };

  const todosAbertos = !!lista && lista.length > 0 && lista.every((x) => abertos.has(x.id));
  return (
    <div className="grid gap-5">
      <div>
        {!embutido && (
          <>
            <button type="button" onClick={voltar} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[15px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar ao Catálogo
            </button>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Atributos</h1>
          </>
        )}
        <p className={cn(NOTA, !embutido && "mt-1")}>Os atributos são os mesmos para toda a organização: cada produto escolhe quais tem e uma opção de cada.</p>
      </div>

      {lista && !podeEditar && <p role="note" className={cn(NOTA, "rounded-xl bg-muted/50 p-3")}>Só de leitura: para mudar os atributos precisa da permissão de editar produtos.</p>}
      {erroLeitura && (
        <div className="grid justify-items-start gap-2">
          <p className={erroLeitura === AINDA_NAO || semPermissao ? NOTA : "text-[15px] text-red-700 dark:text-red-400"} role={erroLeitura === AINDA_NAO || semPermissao ? "status" : "alert"}>{erroLeitura}</p>
          {erroLeitura !== AINDA_NAO && !semPermissao && <Button variant="outline" className="min-h-11 text-[15px]" onClick={() => void reler()}>Tentar de novo</Button>}
        </div>
      )}
      {!lista && !erroLeitura && <p className={NOTA} role="status"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden="true" />A ler os atributos…</p>}
      {desatualizado && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/50 p-3 text-[15px]">
          <span>A lista pode estar desatualizada: não foi possível relê-la depois de gravar.</span>
          <Button variant="outline" className="min-h-11 text-[15px]" disabled={aGravar} onClick={() => void reler()}>Tentar de novo</Button>
        </div>
      )}

      {lista && (
        <>
          {podeEditar && (
            <div className="grid gap-3">
              <div>
                <button id="novo-atributo" type="button" aria-expanded={aberto?.t === "novoAtributo"} onClick={() => abrir({ t: "novoAtributo" })} className={BOTAO_TEXTO}>
                  <Plus className="h-4 w-4" aria-hidden="true" />Novo atributo
                </button>
              </div>
              {aberto?.t === "novoAtributo" && (
                <NovoAtributo aGravar={aGravar} erro={msg("novo")} aspetoDisponivel={lista.some((x) => x.aspetoDisponivel)} onCriar={criarAtributo} onCancelar={() => fechar("novo-atributo")} />
              )}
            </div>
          )}
          {msg("pagina") && <p className="text-[15px] text-red-700 dark:text-red-400" role="alert">{msg("pagina")}</p>}
          {!lista.length && <p className={NOTA}>Ainda não há atributos.</p>}
          {lista.length > 1 && (
            <div>
              <button id="abrir-todos" type="button" onClick={() => (todosAbertos ? fecharTodos(lista) : setAbertos(new Set(lista.map((x) => x.id))))} className={BOTAO_TEXTO}>
                {todosAbertos ? "Fechar todos" : "Abrir todos"}
              </button>
            </div>
          )}
          {lista.map((a) => (
            <Atributo key={a.id} a={a} podeEditar={podeEditar} aberta={abertos.has(a.id)} onAlternar={() => alternar(a)} aGravar={aGravar} aberto={aberto} msg={msg} pend={pend}
              abrir={abrir} fechar={fechar} onRenomear={pedirRenomear} onNovaOpcao={criarOpcaoNova} onPedirGravar={pedirGravarOpcao}
              onConfirmar={confirmar} onVoltarConfirmar={voltarDaConfirmacao} onAtivar={ativar} onMover={mover} onSigla={gravarSigla} onAspeto={mudarAspeto} org={org} correr={correr} onFoco={setFoco} />
          ))}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ novo atributo */
function NovoAtributo({ aGravar, erro, aspetoDisponivel, onCriar, onCancelar }: {
  aGravar: boolean; erro: string | null; /** a base devolve «Tem aspeto» (migration aplicada): só então a caixa aparece */ aspetoDisponivel: boolean;
  onCriar: (nome: string, tipo: "lista" | "medida", temHex: boolean, temFoto: boolean, temAspeto: boolean) => void; onCancelar: () => void;
}) {
  const [nome, setNome] = useState(""), [tipo, setTipo] = useState<"lista" | "medida">("lista"), [temHex, setTemHex] = useState(false), [temFoto, setTemFoto] = useState(false), [temAspeto, setTemAspeto] = useState(false);
  return (
    <div role="group" aria-label="Novo atributo" className={cn("grid gap-3 rounded-xl border border-border bg-card p-3", ENTRA)}>
      <Campo rot="Nome do atributo">{(id) => <input id={id} value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} autoFocus />}</Campo>
      <div className="grid gap-1.5">
        <span className="text-[15px] font-medium">Tipo</span>
        <Chips<"lista" | "medida"> rot="Tipo do atributo" opcoes={[["lista", "Lista"], ["medida", "Medida"]] as const} v={tipo} set={setTipo} />
        <span className="text-sm text-muted-foreground">O tipo não se muda depois de criado.</span>
      </div>
      {tipo === "lista" && (
        <label className="flex min-h-11 items-center gap-2 text-[15px]">
          <input type="checkbox" checked={temHex} onChange={(e) => { setTemHex(e.target.checked); if (!e.target.checked) setTemFoto(false); }} className="h-5 w-5 accent-primary" />
          Tem cor (hexadecimal)
        </label>
      )}
      {/* a foto só existe em atributos de cor, e escolhe-se agora: depois de criado o atributo não muda */}
      {tipo === "lista" && temHex && (
        <div className="grid gap-0.5">
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input type="checkbox" checked={temFoto} onChange={(e) => setTemFoto(e.target.checked)} className="h-5 w-5 accent-primary" />
            Tem foto
          </label>
          <span className="pl-7 text-sm text-muted-foreground">Cada opção pode ter uma foto (por exemplo, de uma madeira). Escolhe-se agora: depois de criado o atributo não se muda. O hex passa a ser opcional.</span>
        </div>
      )}
      {/* 25/11: ao contrário da foto, o aspeto liga-se e desliga-se depois a qualquer momento; aqui é só um atalho para o ligar logo */}
      {tipo === "lista" && aspetoDisponivel && (
        <div className="grid gap-0.5">
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input type="checkbox" checked={temAspeto} onChange={(e) => setTemAspeto(e.target.checked)} className="h-5 w-5 accent-primary" />
            Tem aspeto (metal e superfície)
          </label>
          <span className="pl-7 text-sm text-muted-foreground">Cada opção diz se é de metal e a superfície por omissão (polida, acetinada, escovada, mate). Pode ligar e desligar depois, no próprio atributo.</span>
        </div>
      )}
      {erro && <p className="text-[15px] text-red-700 dark:text-red-400" role="alert">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 text-[15px]" disabled={!nome.trim() || aGravar} onClick={() => onCriar(nome.trim(), tipo, temHex, temHex && temFoto, tipo === "lista" && aspetoDisponivel && temAspeto)}>
          {aGravar && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}Criar atributo
        </Button>
        <Button variant="outline" className="min-h-11 text-[15px]" onClick={onCancelar} disabled={aGravar}>Cancelar</Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ um atributo e as suas opções */
interface AtributoProps {
  a: AtributoGestao; podeEditar: boolean; aberta: boolean; onAlternar: () => void; aGravar: boolean; aberto: Aberto | null; msg: (onde: string) => string | null; pend: Pendente | null;
  abrir: (a: Aberto) => void; fechar: (focar?: string) => void;
  onRenomear: (a: AtributoGestao, nome: string) => void; onNovaOpcao: (a: AtributoGestao, nome: string, hex: string | null, aspeto: AspetoOpcao | null) => void;
  onAspeto: (a: AtributoGestao, tem: boolean) => void;
  onPedirGravar: (o: OpcaoGestao, nome: string, hex: string | null, aspeto: AspetoOpcao | null) => void; onConfirmar: () => void; onVoltarConfirmar: () => void;
  onAtivar: (a: AtributoGestao, o: OpcaoGestao, ativo: boolean) => void; onMover: (a: AtributoGestao, i: number, d: -1 | 1) => void;
  onSigla: (o: OpcaoGestao, sigla: string) => void;
  org: string; correr: (op: () => Promise<ResG<unknown>>, aviso: string, onde: string) => Promise<boolean>; onFoco: (id: string) => void;
}
function Atributo({ a, podeEditar, aberta, onAlternar, aGravar, aberto, msg, pend, abrir, fechar, onRenomear, onNovaOpcao, onPedirGravar, onConfirmar, onVoltarConfirmar, onAtivar, onMover, onSigla, onAspeto, org, correr, onFoco }: AtributoProps) {
  const nomeId = useId(), painel = useId(), razaoId = useId();
  const [nome, setNome] = useState(a.nome);
  const [q, setQ] = useState("");
  const aRenomear = aberto?.t === "renomear" && aberto.id === a.id;
  const aCriar = aberto?.t === "novaOpcao" && aberto.id === a.id;
  const pendAtributo = pend?.t === "atributo" && pend.atributo.id === a.id ? pend : null;
  const erroAtributo = msg(`atr:${a.id}`);
  const pesquisa = q.trim() !== "";
  // cada opção leva o índice REAL (a ordem é a de todas as opções, também com a lista filtrada)
  const idComForm = aberto?.t === "editarOpcao" || aberto?.t === "siglaOpcao" ? aberto.id : pend?.t === "opcao" ? pend.opcao.id : null;
  const { vistas, coincidem } = useMemo(() => {
    const t = semAcentos(q.trim());
    const com = a.opcoes.map((o, i) => ({ o, i }));
    if (!t) return { vistas: com, coincidem: com.length };
    const certas = com.filter(({ o }) => semAcentos(o.nome).includes(t) || (a.temHex && (o.hex ?? "").toLowerCase().includes(t)));
    // a opção com formulário ou confirmação abertos não desaparece com a pesquisa (perderia o que se escreveu)
    return { vistas: com.filter((x) => certas.includes(x) || x.o.id === idComForm), coincidem: certas.length };
  }, [a.opcoes, a.temHex, q, idComForm]);
  // o anúncio da contagem espera que se pare de escrever; a lista filtra logo
  const textoEstado = !pesquisa ? "" : coincidem === 0 ? "Nenhuma opção encontrada" : `${coincidem} de ${a.opcoes.length} ${a.opcoes.length === 1 ? "opção" : "opções"}`;
  const [anuncio, setAnuncio] = useState("");
  useEffect(() => {
    if (!textoEstado) { setAnuncio(""); return; }
    const t = setTimeout(() => setAnuncio(textoEstado), 300);
    return () => clearTimeout(t);
  }, [textoEstado]);
  const resumo = a.tipo === "medida" ? null : opcoesDe(a.opcoes.length);
  return (
    <section aria-labelledby={nomeId} className={CARTAO}>
      <div className="flex items-start gap-1">
        <h2 className="min-w-0 flex-1 text-lg font-semibold">
          <button id={`tog-${a.id}`} type="button" aria-expanded={aberta} aria-controls={painel} onClick={onAlternar}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
            <ChevronRight className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", aberta && "rotate-90")} aria-hidden="true" />
            <span className="grid min-w-0 gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span id={nomeId} className="break-words">{a.nome}</span>
                <span className="rounded-md bg-muted px-2 py-0.5 text-sm font-normal text-foreground/75">{a.tipo === "medida" ? "Medida" : a.temHex ? "Lista com cor" : "Lista"}</span>
              </span>
              <span className="flex flex-wrap gap-x-3 text-[15px] font-normal text-foreground/75">
                {a.usados != null && <span>{`Usado em ${produtos(a.usados)}`}</span>}
                {resumo && <span>{resumo}</span>}
              </span>
            </span>
          </button>
        </h2>
        {podeEditar && (
          <button id={`ren-${a.id}`} type="button" aria-label={`Renomear o atributo ${a.nome}`} aria-expanded={aRenomear} onClick={() => { setNome(a.nome); abrir({ t: "renomear", id: a.id }); }} className={BOTAO_ICONE}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {erroAtributo && <p className="mt-2 text-[15px] text-red-700 dark:text-red-400" role="alert">{erroAtributo}</p>}

      {aRenomear && (
        <div className={cn("mt-3 grid gap-3 rounded-xl border border-border bg-card p-3", ENTRA)}>
          <Campo rot="Nome do atributo">{(id) => <input id={id} value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} autoFocus />}</Campo>
          {!pendAtributo && msg(`ren:${a.id}`) && <p className="text-[15px] text-red-700 dark:text-red-400" role="alert">{msg(`ren:${a.id}`)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button id={`gn-${a.id}`} className="min-h-11 text-[15px]" disabled={aGravar || !!pendAtributo || !nome.trim() || nome.trim() === a.nome} onClick={() => onRenomear(a, nome.trim())}>Guardar nome</Button>
            <Button variant="outline" className="min-h-11 text-[15px]" disabled={aGravar || !!pendAtributo} onClick={() => fechar(`ren-${a.id}`)}>Cancelar</Button>
          </div>
          {pendAtributo && <Confirmar p={pendAtributo} aGravar={aGravar} erro={msg(`ren:${a.id}`)} onConfirmar={onConfirmar} onVoltar={onVoltarConfirmar} />}
        </div>
      )}

      <div id={painel}>
        {aberta && (a.tipo === "medida" ? (
          <p className={cn(NOTA, "mt-3")}>Medida fixa: 1D, 2D ou 3D, em cm ou mm. Em 1D escolhe-se uma dimensão (largura, altura, comprimento ou espessura) e o seu valor; em 2D a largura e o comprimento; em 3D também a espessura. Escreve-se em cada produto; não tem lista de opções nem cor.</p>
        ) : (
          <>
            {/* 25/11: «Tem aspeto» (só se a base já o devolve, e só com products.edit): muda-se a qualquer momento; desligar não apaga o que as opções já têm */}
            {podeEditar && a.aspetoDisponivel && (
              <div className="mt-3 grid gap-0.5">
                <label className="flex min-h-11 items-center gap-2 text-[15px]">
                  {/* aria-disabled (e não disabled): um controlo desactivado perde o foco do teclado ao gravar; assim o foco fica e o clique é só ignorado */}
                  <input type="checkbox" checked={a.temAspeto} aria-disabled={aGravar} onChange={(e) => { if (!aGravar) onAspeto(a, e.target.checked); }} className="h-5 w-5 accent-primary" />
                  Tem aspeto (metal e superfície)
                </label>
                <span className="pl-7 text-sm text-muted-foreground">Cada opção diz se é de metal e a superfície por omissão (polida, acetinada, escovada, mate). Desligar não apaga o que já está escrito.</span>
              </div>
            )}
            {a.opcoes.length > 0 ? (
              <div className="mt-3 grid gap-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input type="search" aria-label={`Pesquisar opção em ${a.nome}`} placeholder="Pesquisar opção" value={q} onChange={(e) => setQ(e.target.value)} className={cn(CAMPO, "pl-9")} />
                </div>
                {/* sempre montada: quem pesquisa ouve quantas opções ficam */}
                <p role="status" className={NOTA}>{anuncio}</p>
                {pesquisa && podeEditar && vistas.length > 0 && <p id={razaoId} className={NOTA}>Limpe a pesquisa para reordenar.</p>}
                {vistas.length > 0 && <div role="region" aria-label={`Opções de ${a.nome}`} tabIndex={0}
                  className="max-h-72 overflow-y-auto overscroll-contain rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                  <ul className="grid gap-2">
                    {vistas.map(({ o, i }) => {
                      const pendOpcao = pend?.t === "opcao" && pend.opcao.id === o.id ? pend : null;
                      const total = a.opcoes.length;
                      const semMover = pesquisa; // a razão é a pesquisa; os extremos continuam a usar `disabled`
                      return (
                        <li key={o.id} className="grid gap-2 rounded-xl bg-muted/50 p-2 pl-3">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {a.temHex && <AmostraOpcao foto={o.foto} hex={o.hex} nome={o.nome} />}
                            <span className={cn("min-w-0 break-words text-[15px] font-medium", !o.ativo && "text-foreground/75")}>{o.nome}{!o.ativo && " (desativada)"}</span>
                            <SiglaTexto sigla={o.sigla} />
                            {a.temAspeto && resumoDoAspeto(o.metal, o.superficie) && <span className="text-sm text-foreground/75">{resumoDoAspeto(o.metal, o.superficie)}</span>}
                            {a.temHex && (o.hex || !o.foto) && <span className="text-sm text-foreground/75 tabular-nums">{o.hex ?? "sem hex"}</span>}
                            {o.usados != null && <span className="text-sm text-foreground/75">{produtos(o.usados)}</span>}
                            {podeEditar && (
                              <span className="ml-auto flex flex-wrap items-center gap-1">
                                <button id={`sub-${o.id}`} type="button" aria-label={`Subir ${o.nome}, posição ${i + 1} de ${total}`} disabled={!semMover && (aGravar || i === 0)}
                                  aria-disabled={semMover || undefined} aria-describedby={semMover ? razaoId : undefined} onClick={() => { if (!semMover) onMover(a, i, -1); }} className={cn(BOTAO_ICONE, ARIA_DESLIGADO)}>
                                  <ChevronUp className="h-5 w-5" aria-hidden="true" />
                                </button>
                                <button id={`desc-${o.id}`} type="button" aria-label={`Descer ${o.nome}, posição ${i + 1} de ${total}`} disabled={!semMover && (aGravar || i === total - 1)}
                                  aria-disabled={semMover || undefined} aria-describedby={semMover ? razaoId : undefined} onClick={() => { if (!semMover) onMover(a, i, 1); }} className={cn(BOTAO_ICONE, ARIA_DESLIGADO)}>
                                  <ChevronDown className="h-5 w-5" aria-hidden="true" />
                                </button>
                                <button id={`sig-${o.id}`} type="button" aria-label={`Mudar a sigla de ${o.nome}`} aria-expanded={aberto?.t === "siglaOpcao" && aberto.id === o.id} className={ICONE_PROTEGIDO}
                                  {...protegido(aGravar ? "A guardar…" : null, `rz-sig-${o.id}`, () => abrir({ t: "siglaOpcao", id: o.id }))}>
                                  <Tag className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <Razao id={`rz-sig-${o.id}`}>{aGravar ? "A guardar…" : null}</Razao>
                                <button id={`ed-${o.id}`} type="button" aria-label={`Editar ${o.nome}`} aria-expanded={aberto?.t === "editarOpcao" && aberto.id === o.id} disabled={aGravar} onClick={() => abrir({ t: "editarOpcao", id: o.id })} className={BOTAO_ICONE}>
                                  <Pencil className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <button id={`act-${o.id}`} type="button" aria-label={`${o.ativo ? "Desativar" : "Reativar"} ${o.nome}`} disabled={aGravar} onClick={() => onAtivar(a, o, !o.ativo)} className={cn(BOTAO_TEXTO, "border-transparent")}>
                                  {o.ativo ? "Desativar" : "Reativar"}
                                </button>
                              </span>
                            )}
                          </div>
                          {podeEditar && a.temFoto && (
                            <FotoDaOpcao o={o} outras={a.opcoes} org={org} bloqueado={aGravar} erro={msg(`foto:${o.id}`)} correr={correr} aoAcabar={() => onFoco(`fa-${o.id}`)} />
                          )}
                          {podeEditar && aberto?.t === "siglaOpcao" && aberto.id === o.id && (
                            <FormSigla rotulo="Sigla da opção" inicial={o.sigla} exigeLetra={false} aGravar={aGravar} erro={msg(`sig:${o.id}`)} idGuardar={`gs-${o.id}`}
                              onEnviar={(s) => onSigla(o, s)} onCancelar={() => fechar(`sig-${o.id}`)} />
                          )}
                          {podeEditar && aberto?.t === "editarOpcao" && aberto.id === o.id && (
                            <>
                              <OpcaoForm temHex={a.temHex} temFoto={a.temFoto} temAspeto={a.temAspeto} inicial={{ nome: o.nome, hex: o.hex, foto: o.foto, metal: o.metal, superficie: o.superficie }} rotulo="Guardar opção" criar={false} bloqueado={aGravar || !!pendOpcao}
                                erro={pendOpcao ? null : msg(`ed:${o.id}`)} idGuardar={`gu-${o.id}`}
                                onEnviar={(n, h, asp) => onPedirGravar(o, n, h, asp)} onCancelar={() => fechar(`ed-${o.id}`)} />
                              {pendOpcao && <Confirmar p={pendOpcao} aGravar={aGravar} erro={msg(`ed:${o.id}`)} onConfirmar={onConfirmar} onVoltar={onVoltarConfirmar} />}
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>}
              </div>
            ) : <p className={cn(NOTA, "mt-3")}>Ainda não tem opções.</p>}
            {podeEditar && (
              <div className="mt-3 grid gap-3">
                <div>
                  <button id={`nova-${a.id}`} type="button" aria-label={`Nova opção em ${a.nome}`} aria-expanded={aCriar} onClick={() => abrir({ t: "novaOpcao", id: a.id })} className={cn(BOTAO_TEXTO, "border-dashed")}>
                    <Plus className="h-4 w-4" aria-hidden="true" />Nova opção…
                  </button>
                </div>
                {aCriar && <OpcaoForm temHex={a.temHex} temFoto={a.temFoto} temAspeto={a.temAspeto} inicial={{ nome: "", hex: null }} rotulo="Criar opção" criar bloqueado={aGravar} erro={msg(`nova:${a.id}`)} idGuardar={`gc-${a.id}`}
                  onEnviar={(n, h, asp) => onNovaOpcao(a, n, h, asp)} onCancelar={() => fechar(`nova-${a.id}`)} />}
              </div>
            )}
          </>
        ))}
      </div>
    </section>
  );
}
