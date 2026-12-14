// 14/12 (Rúben, no cartão de uma equipa do separador Equipa: «ao clicar no pencil na equipa devia aparecer para criar novos users ou
// adicionar já existentes, mas num popup bonito»). A janela de uma equipa (ou empresa subcontratada):
//  · A equipa: quem já está, com os ofícios em etiquetas e se está livre nos dias desta obra; o lápis abre a ficha da pessoa aqui mesmo
//    (o lápis do chip no cartão também vem cá ter); «Tirar» pede confirmação. Em baixo, mudar o nome e desfazer a equipa.
//  · Juntar quem já existe: procura nas pessoas do RH (os técnicos de obra e, quando se escreve, as outras pessoas, que precisam do cargo
//    de técnico no RH) pelo nome, ofício, telefone ou e-mail. Diz quem já está noutra equipa (passa para esta, com confirmação), quem está
//    livre e quem tem conta. Um toque junta.
//  · Criar novo: nome, ofícios em chips (os perfis do Catálogo) e telefone opcional, como a criação rápida dos subcontratados: a pessoa
//    nasce no RH só com o núcleo, cargo de técnico de obra, sem convite (criarTecnicoNoRh). Depois abre a ficha dela, onde se põe o e-mail
//    e se dá acesso à Olyvia («Acesso à Olyvia»: a palavra-passe é a pessoa que a escolhe, pelo link). «Ficha completa do RH» abre a ficha toda.
// Grava como o resto das equipas (neg_equipas_guardar, por guardarEquipasObra). As pessoas do RH leem-se só ao abrir «Juntar» ou «Criar»
// (usePessoas, a leitura que a criação rápida já fazia); a lista da equipa vem do que a página já tem (as equipas e os técnicos).
// No telemóvel abre de baixo e ocupa o ecrã; fecha com o X, com Esc e com um toque fora.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, Check, ClipboardList, KeyRound, Loader2, Pencil, Phone, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { usePessoas } from "@/hooks/usePessoas";
import { useCargos } from "@/hooks/useCargos";
import { useCompany } from "@/contexts/CompanyContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { TECS } from "../motor";
import { orgDoModoReal } from "../acessosPortal";
import { arvoreDaEquipa, guardarEquipasObra, lerEquipasObra, useEquipasObra, type EquipaObra } from "../equipa/equipasObra";
import { rotuloOficios, type FichaTecnico } from "../equipa/tecnicos";
import { juntarNaEquipa, procurarCandidatos, renomearEquipa, textoLivre, tirarDaEquipa, type Candidato } from "../equipa/gerirEquipa";
import {
  cargoParaRapida, criarTecnicoNoRh, FichaDoTecnico, FuncoesDoTecnico, iniciais, nomeDaFuncao, nomeDoTecnico, type OficioEscolha,
} from "./NovaPessoaNaObra";

// a ficha toda do RH só carrega quando se pede (é grande)
const NovaPessoaRh = lazy(() => import("./NovaPessoaNaObra"));

type Vista = { v: "equipa" } | { v: "juntar" } | { v: "criar" } | { v: "pessoa"; id: string };

const CAMPO = "h-11 w-full rounded-xl border border-input bg-background px-3 text-[15px] outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25";
/** No telemóvel: uma folha que sobe de baixo e ocupa o ecrã; no computador, a janela ao centro. */
const FOLHA = cn(
  "flex max-h-[88dvh] flex-col gap-0 overflow-hidden border-0 p-0 sm:max-w-xl",
  "max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:h-[96dvh] max-sm:max-h-[96dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0",
  "max-sm:rounded-b-none max-sm:rounded-t-2xl",
  "max-sm:data-[state=open]:slide-in-from-bottom-full max-sm:data-[state=open]:slide-in-from-left-0 max-sm:data-[state=open]:zoom-in-100",
  "max-sm:data-[state=closed]:slide-out-to-bottom-full max-sm:data-[state=closed]:slide-out-to-left-0 max-sm:data-[state=closed]:zoom-out-100",
);

/** O registo vivo dos técnicos (TECS) com o tipo das fichas: é o mesmo array (equipa/tecnicos.ts: TECNICOS). */
const FICHAS = TECS as FichaTecnico[];
const tecDe = (id: string) => FICHAS.find((x) => x.id === id || x.pessoaRhId === id);
const nomeDe = (id: string) => tecDe(id)?.n ?? "Pessoa sem ficha de técnico";
/** Os ofícios do técnico pelos perfis do Catálogo (há nomes com « · » dentro: «Pladurista · tetos e divisórias»); sem perfis, o rótulo. */
function oficiosDe(t: FichaTecnico | undefined, nomes: ReadonlyMap<string, string>): string[] {
  if (!t) return [];
  const ks = t.perfis?.length ? t.perfis : t.perfilId ? [t.perfilId] : [];
  const L = [...new Set(ks.map((k) => nomes.get(k)).filter((x): x is string => !!x))];
  if (L.length) return L.sort((a, b) => a.localeCompare(b, "pt", { sensitivity: "base" }));
  return t.oficiosRotulo ? rotuloOficios(t).split(" · ").map((x) => x.trim()).filter(Boolean) : t.sk ? [t.sk] : [];
}
/** Quantos ofícios se mostram antes de «+N». */
const OFICIOS_VISIVEIS = 4;
const primeiro = (n: string) => n.split(" ")[0];

async function gravarEquipas(L: EquipaObra[]): Promise<string | null> {
  const org = orgDoModoReal();
  return guardarEquipasObra(org ? supabase : null, org, L);
}

export interface GerirEquipaProps {
  equipaId: string;
  /** Abre já na ficha desta pessoa (o lápis do chip). */
  pessoa?: string | null;
  fechar: () => void;
  /** Os ofícios do Catálogo (S.custos.perfis). */
  oficios: readonly OficioEscolha[];
  /** Os dias desta obra em que a pessoa está ocupada (noutra obra ou de férias). */
  diasOcupados: (id: string) => number;
  /** Um técnico criado ou mudado: entra logo na lista dos técnicos da página. */
  aoMudarTecnico: (t: FichaTecnico) => void;
  aoCriarOficio?: (o: OficioEscolha) => void;
}

export default function GerirEquipa({ equipaId, pessoa, fechar, oficios, diasOcupados, aoMudarTecnico, aoCriarOficio }: GerirEquipaProps) {
  const equipas = useEquipasObra();
  const e = equipas.find((x) => x.id === equipaId) ?? null;
  const [vista, setVista] = useState<Vista>(pessoa ? { v: "pessoa", id: pessoa } : { v: "equipa" });
  const [completa, setCompleta] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);
  const nomes = useMemo(() => new Map(oficios.map((o) => [o.id, o.n])), [oficios]);
  // cada vista começa no topo
  useEffect(() => { corpo.current?.scrollTo?.({ top: 0 }); }, [vista]);
  // a equipa foi desfeita (ou desapareceu noutra página): fecha
  useEffect(() => { if (!e || !e.ativa) fechar(); }, [e, fechar]);
  if (!e) return null;

  if (completa) {
    return (
      <Suspense fallback={null}>
        <NovaPessoaRh aberto modoInicial="completa" fechar={fechar} oficios={oficios} aoCriarTecnico={aoMudarTecnico} aoCriarOficio={aoCriarOficio} />
      </Suspense>
    );
  }

  const naEquipa = () => setVista({ v: "equipa" });
  const tPessoa = vista.v === "pessoa" ? tecDe(vista.id) : undefined;
  const titulo = vista.v === "juntar" ? `Juntar à ${e.nome}` : vista.v === "criar" ? `Novo técnico na ${e.nome}` : vista.v === "pessoa" ? tPessoa?.n ?? "Pessoa" : e.nome;
  const presos = e.membros.filter((m) => diasOcupados(m) > 0).length;
  const subtitulo = vista.v === "pessoa"
    ? `Na ${e.nome}`
    : vista.v === "juntar" ? "Procure no RH e junte com um toque."
    : vista.v === "criar" ? "Fica no RH como técnico de obra."
    : `${e.membros.length} ${e.membros.length === 1 ? "técnico" : "técnicos"} · ${presos ? `${presos} com dias ocupados nesta obra` : "Livres nos dias desta obra"}`;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) fechar(); }}>
      {/* o foco vai para a primeira ação (ou o primeiro campo), não para o X */}
      <DialogContent hideClose className={FOLHA} aria-label={titulo}
        onOpenAutoFocus={(ev) => { const x = corpo.current?.querySelector<HTMLElement>("input, button"); if (x) { ev.preventDefault(); x.focus(); } }}>
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
          {vista.v === "equipa" ? (
            <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Building2 className="h-5 w-5" /></span>
          ) : (
            <button type="button" onClick={naEquipa} aria-label={`Voltar à ${e.nome}`}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></button>
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-lg font-semibold leading-tight">{titulo}</DialogTitle>
            <DialogDescription className={cn("line-clamp-2 text-sm leading-snug sm:truncate", vista.v === "equipa" && !presos ? "text-success" : "text-muted-foreground")}>{subtitulo}</DialogDescription>
          </div>
          <DialogPrimitive.Close aria-label="Fechar" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <X className="h-5 w-5" aria-hidden="true" />
          </DialogPrimitive.Close>
        </header>
        <div ref={corpo} className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-4">
          {vista.v === "equipa" && (
            <VistaEquipa e={e} nomes={nomes} diasOcupados={diasOcupados} abrirPessoa={(id) => setVista({ v: "pessoa", id })}
              juntar={() => setVista({ v: "juntar" })} criar={() => setVista({ v: "criar" })} fechar={fechar} />
          )}
          {vista.v === "juntar" && <JuntarExistentes e={e} nomes={nomes} equipas={equipas} diasOcupados={diasOcupados} />}
          {vista.v === "criar" && (
            <CriarNovo e={e} oficios={oficios} aoCriarOficio={aoCriarOficio} completa={() => setCompleta(true)}
              criado={(t) => { aoMudarTecnico(t); setVista({ v: "pessoa", id: t.id }); }} />
          )}
          {vista.v === "pessoa" && (tPessoa ? (
            <FichaDoTecnico key={tPessoa.id} embutida tecnico={tPessoa} oficios={oficios} fechar={naEquipa} aoGravar={aoMudarTecnico} aoCriarOficio={aoCriarOficio} />
          ) : (
            <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Esta pessoa ainda não tem ficha de técnico de obra. Recarregue a página depois de lhe dar o cargo no RH.</p>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const Avatar = ({ nome, apagado = false }: { nome: string; apagado?: boolean }) => (
  <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold", apagado ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>{iniciais(nome)}</span>
);

const Etiquetas = ({ oficios }: { oficios: readonly string[] }) => {
  const resto = oficios.slice(OFICIOS_VISIVEIS);
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Ofícios">
      {oficios.length ? oficios.slice(0, OFICIOS_VISIVEIS).map((o) => <li key={o} className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground/80">{nomeDaFuncao(o)}</li>)
        : <li className="rounded-full bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground">sem ofício</li>}
      {resto.length > 0 && <li title={resto.map(nomeDaFuncao).join(", ")} className="rounded-full px-1.5 py-0.5 text-xs font-medium text-muted-foreground">+{resto.length}</li>}
    </ul>
  );
};

const Livre = ({ dias }: { dias: number }) => (
  <span className={cn("inline-flex items-center gap-1", dias > 0 ? "text-amber-800 dark:text-amber-300" : "text-success")}>
    <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", dias > 0 ? "bg-amber-500" : "bg-success")} />{textoLivre(dias)}
  </span>
);

/** Quem está na equipa, as duas formas de juntar alguém e, em baixo, o nome e desfazer a equipa. */
function VistaEquipa({ e, nomes, diasOcupados, abrirPessoa, juntar, criar, fechar }: {
  e: EquipaObra; nomes: ReadonlyMap<string, string>; diasOcupados: (id: string) => number; abrirPessoa: (id: string) => void; juntar: () => void; criar: () => void; fechar: () => void;
}) {
  const [aTirar, setATirar] = useState<string | null>(null);
  const [nome, setNome] = useState<string | null>(null);
  const [desfazer, setDesfazer] = useState(false);
  const [aGravar, setAGravar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const linhas = arvoreDaEquipa(e).flatMap(({ id, tecnicos }) => [{ id, chefe: null as string | null }, ...tecnicos.map((t) => ({ id: t, chefe: id }))]);
  const gravar = async (L: EquipaObra[], ok: string) => {
    setAGravar(true); setErro(null);
    const r = await gravarEquipas(L);
    setAGravar(false);
    if (r) { setErro(r); return false; }
    toast.success(ok);
    return true;
  };
  const tirar = async (id: string) => {
    if (await gravar(tirarDaEquipa(lerEquipasObra(), e.id, id), `${nomeDe(id)} saiu da ${e.nome}`)) setATirar(null);
  };
  const mudarNome = async () => {
    const n = (nome ?? "").replace(/\s+/g, " ").trim();
    if (!n || n === e.nome) { setNome(null); return; }
    if (await gravar(renomearEquipa(lerEquipasObra(), e.id, n), `A equipa passou a chamar-se ${n}`)) setNome(null);
  };
  const desfazerEquipa = async () => {
    if (await gravar(lerEquipasObra().map((x) => (x.id === e.id ? { ...x, ativa: false } : x)), `A ${e.nome} foi desfeita`)) fechar();
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={juntar}
          className="flex min-h-14 items-center gap-2.5 rounded-2xl bg-primary/[0.07] px-3 text-left text-sm font-semibold hover:bg-primary/[0.12]">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Users className="h-4 w-4" /></span>
          <span className="leading-tight">Juntar quem já existe</span>
        </button>
        <button type="button" onClick={criar}
          className="flex min-h-14 items-center gap-2.5 rounded-2xl bg-muted/50 px-3 text-left text-sm font-semibold hover:bg-muted">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground/70"><UserPlus className="h-4 w-4" /></span>
          <span className="leading-tight">Criar novo</span>
        </button>
      </div>

      <section aria-labelledby="equipa-quem" className="space-y-2">
        <h3 id="equipa-quem" className="text-sm font-semibold">Quem está na equipa</h3>
        {!linhas.length ? <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Ainda ninguém. Junte quem já existe ou crie um técnico novo.</p> : (
          <ul className="space-y-2">
            {linhas.map(({ id, chefe }) => {
              const t = tecDe(id), n = nomeDe(id), dias = diasOcupados(id);
              return (
                <li key={id} className={cn("rounded-2xl bg-muted/40 p-3", chefe && "ml-5 bg-muted/25")}>
                  <div className="flex items-start gap-3">
                    <Avatar nome={n} apagado={!t} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[15px] font-medium leading-tight">{n}{chefe && <span className="text-xs font-normal text-muted-foreground"> · técnico de {primeiro(nomeDe(chefe))}</span>}</p>
                      <Etiquetas oficios={oficiosDe(t, nomes)} />
                      <p className="text-xs"><Livre dias={dias} /></p>
                    </div>
                    <div className="flex shrink-0 items-center">
                      {t && (
                        <button type="button" onClick={() => abrirPessoa(id)} aria-label={`Abrir a ficha de ${n}`}
                          className="grid h-11 w-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-4 w-4" aria-hidden="true" /></button>
                      )}
                      <button type="button" onClick={() => setATirar(aTirar === id ? null : id)} aria-label={`Tirar ${n} da equipa`} aria-expanded={aTirar === id}
                        className="grid h-11 w-11 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><UserMinus className="h-4 w-4" aria-hidden="true" /></button>
                    </div>
                  </div>
                  {aTirar === id && (
                    <div role="group" aria-label={`Confirmar: tirar ${n}`} className="mt-3 space-y-2 rounded-xl bg-card p-3">
                      <p className="text-sm">Tirar <b>{primeiro(n)}</b> da {e.nome}? As tarefas que já tem nas obras ficam com {primeiro(n)}. A ficha no RH não muda.</p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button type="button" variant="ghost" className="min-h-11" onClick={() => setATirar(null)}>Cancelar</Button>
                        <Button type="button" variant="destructive" className="min-h-11" disabled={aGravar} onClick={() => void tirar(id)}>
                          {aGravar && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}Tirar da equipa
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}

      <section aria-label="A equipa" className="space-y-2 border-t border-border pt-4">
        {nome !== null ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); void mudarNome(); }}>
            <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">Nome da equipa
              <input autoFocus value={nome} onChange={(ev) => setNome(ev.target.value)} maxLength={80} className={CAMPO} />
            </label>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setNome(null)}>Cancelar</Button>
            <Button type="submit" className="min-h-11" disabled={aGravar || !nome.trim()}>Guardar</Button>
          </form>
        ) : desfazer ? (
          <div role="group" aria-label="Confirmar: desfazer a equipa" className="space-y-2 rounded-xl bg-destructive/[0.06] p-3">
            <p className="text-sm">Desfazer a <b>{e.nome}</b>? As pessoas continuam no RH e com as tarefas que têm. Só deixam de vir juntas.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setDesfazer(false)}>Cancelar</Button>
              <Button type="button" variant="destructive" className="min-h-11" disabled={aGravar} onClick={() => void desfazerEquipa()}>Desfazer a equipa</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setNome(e.nome)}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Mudar o nome</Button>
            <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive" onClick={() => setDesfazer(true)}>Desfazer a equipa</Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** Quantos se mostram de cada vez. */
const POR_PAGINA = 25;

/** Procurar nas pessoas do RH e juntar com um toque. */
function JuntarExistentes({ e, nomes, equipas, diasOcupados }: { e: EquipaObra; nomes: ReadonlyMap<string, string>; equipas: readonly EquipaObra[]; diasOcupados: (id: string) => number }) {
  const { pessoas, loading, error } = usePessoas();
  const [q, setQ] = useState("");
  const [mais, setMais] = useState(1);
  const [aPassar, setAPassar] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [juntos, setJuntos] = useState<string[]>([]);
  const candidatos = useMemo((): Candidato[] => {
    const porId = new Map(pessoas.map((p) => [p.id, p]));
    const outra = (id: string) => {
      const x = equipas.find((y) => y.ativa && y.id !== e.id && y.membros.includes(id));
      return x ? { id: x.id, nome: x.nome } : null;
    };
    const ids = new Set<string>();
    const tecnicos = FICHAS.filter((t) => !e.membros.includes(t.id)).map((t): Candidato => {
      const p = porId.get(t.pessoaRhId ?? t.id);
      ids.add(t.pessoaRhId ?? t.id); ids.add(t.id);
      return {
        id: t.id, nome: t.n, oficios: oficiosDe(t, nomes), tecnico: true, equipa: outra(t.id), diasOcupados: diasOcupados(t.id),
        tel: (p?.telefone_trabalho ?? t.tel ?? "").trim() || undefined, email: (p?.email_trabalho ?? "").trim() || undefined,
        temConta: p?.estadoAcesso === "ativo", cargo: p?.cargo ?? undefined,
      };
    });
    const outros = pessoas.filter((p) => !ids.has(p.id) && !e.membros.includes(p.id) && p.estado_registo === "activo" && !p.data_saida).map((p): Candidato => ({
      id: p.id, nome: p.nome_completo, oficios: [], tecnico: false, equipa: null, diasOcupados: 0,
      tel: p.telefone_trabalho?.trim() || undefined, email: p.email_trabalho?.trim() || undefined, temConta: p.estadoAcesso === "ativo", cargo: p.cargo ?? undefined,
    }));
    return [...tecnicos, ...outros];
  }, [pessoas, equipas, e.id, e.membros, diasOcupados, nomes]);
  const achados = useMemo(() => procurarCandidatos(candidatos, q), [candidatos, q]);
  const vistos = achados.slice(0, POR_PAGINA * mais);

  const juntar = async (c: Candidato) => {
    setAGravar(c.id); setErro(null);
    const r = await gravarEquipas(juntarNaEquipa(lerEquipasObra(), e.id, c.id));
    setAGravar(null);
    if (r) { setErro(r); return; }
    setAPassar(null);
    setJuntos((L) => [...L, c.nome]);
    toast.success(c.equipa ? `${c.nome} passou da ${c.equipa.nome} para a ${e.nome}` : `${c.nome} juntou-se à ${e.nome}`);
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input type="search" autoFocus aria-label="Procurar pelo nome, ofício, telefone ou e-mail" value={q} onChange={(ev) => { setQ(ev.target.value); setMais(1); }}
          placeholder="Nome, ofício, telefone ou e-mail" className={cn(CAMPO, "pl-9 [&::-webkit-search-cancel-button]:hidden")} />
      </div>
      {juntos.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-success/10 px-3 py-2 text-sm text-success">
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Na equipa: {juntos.join(", ")}.</span>
        </p>
      )}
      {erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
      {error && <p className="text-xs text-muted-foreground">Não foi possível ler o RH ({error}). Aparecem só os técnicos de obra.</p>}
      {!q.trim() && <p className="text-xs text-muted-foreground">Os técnicos de obra, primeiro os sem equipa e livres. Escreva para procurar em todo o RH.</p>}
      {loading && !pessoas.length && q.trim() && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A ler o RH…</p>}
      {!achados.length ? (
        <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">{q.trim() ? `Ninguém com «${q.trim()}». Pode criar um técnico novo.` : "Todos os técnicos já estão nesta equipa."}</p>
      ) : (
        <ul className="space-y-2" aria-label="Pessoas para juntar">
          {vistos.map((c) => (
            <li key={c.id} className={cn("rounded-2xl p-3", aPassar === c.id ? "bg-primary/[0.06]" : "bg-muted/40")}>
              <div className="flex items-start gap-3">
                <Avatar nome={c.nome} apagado={!c.tecnico} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[15px] font-medium leading-tight">{c.nome}</p>
                  {c.tecnico ? <Etiquetas oficios={c.oficios} /> : <p className="text-xs text-muted-foreground">{c.cargo ? `${c.cargo} · ` : ""}não é técnico de obra</p>}
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {c.tecnico && <Livre dias={c.diasOcupados} />}
                    {c.equipa && <span className="font-medium text-amber-800 dark:text-amber-300">Na {c.equipa.nome}</span>}
                    {c.temConta && <span className="inline-flex items-center gap-1"><KeyRound className="h-3 w-3" aria-hidden="true" />Tem conta</span>}
                    {c.tel && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" aria-hidden="true" />{c.tel}</span>}
                  </p>
                </div>
                {c.tecnico ? (
                  <Button type="button" size="sm" variant={c.equipa ? "outline" : "default"} className="min-h-11 shrink-0 rounded-full px-4" disabled={!!aGravar}
                    aria-label={`Juntar ${c.nome}`} onClick={() => (c.equipa ? setAPassar(aPassar === c.id ? null : c.id) : void juntar(c))}>
                    {aGravar === c.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "Juntar"}
                  </Button>
                ) : (
                  <a href={`/rh-exemplo/pessoas/${c.id}`} className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-medium text-primary hover:underline">Abrir no RH</a>
                )}
              </div>
              {aPassar === c.id && c.equipa && (
                <div role="group" aria-label={`Confirmar: passar ${c.nome}`} className="mt-3 space-y-2 rounded-xl bg-card p-3">
                  <p className="text-sm">{primeiro(c.nome)} está na <b>{c.equipa.nome}</b>. Uma pessoa só pode estar numa equipa: sai de lá e entra na {e.nome}.</p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="ghost" className="min-h-11" onClick={() => setAPassar(null)}>Cancelar</Button>
                    <Button type="button" className="min-h-11" disabled={!!aGravar} onClick={() => void juntar(c)}>Passar para a {e.nome}</Button>
                  </div>
                </div>
              )}
              {!c.tecnico && <p className="mt-2 text-xs text-muted-foreground">Para entrar numa equipa precisa do cargo de técnico de obra no RH.</p>}
            </li>
          ))}
        </ul>
      )}
      {achados.length > vistos.length && (
        <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => setMais((m) => m + 1)}>Mostrar mais ({achados.length - vistos.length})</Button>
      )}
    </div>
  );
}

/** Um técnico novo, como na criação rápida dos subcontratados: nome, ofícios e telefone. Entra logo na equipa. */
function CriarNovo({ e, oficios, aoCriarOficio, completa, criado }: {
  e: EquipaObra; oficios: readonly OficioEscolha[]; aoCriarOficio?: (o: OficioEscolha) => void; completa: () => void; criado: (t: FichaTecnico) => void;
}) {
  const { activeCompany } = useCompany();
  const { criarPessoa } = usePessoas();
  const { cargos, oficios: oficiosDosCargos, isLoading } = useCargos();
  const cargo = useMemo(() => cargoParaRapida(cargos, oficiosDosCargos), [cargos, oficiosDosCargos]);
  const [nome, setNome] = useState("");
  const [faz, setFaz] = useState<string[]>([]);
  const [tel, setTel] = useState("");
  const [novas, setNovas] = useState<OficioEscolha[]>([]);
  const [aCriar, setACriar] = useState(false);
  const [erro, setErro] = useState("");
  const lista = useMemo(() => [...oficios, ...novas.filter((x) => !oficios.some((o) => o.id === x.id))]
    .filter((o) => o.n).sort((a, b) => a.n.localeCompare(b.n, "pt", { sensitivity: "base" })), [oficios, novas]);
  const partes = nomeDoTecnico(nome, e.nome);
  const pronto = !!activeCompany?.id && !!cargo && !!partes && faz.length > 0 && !aCriar;

  const criarFuncao = async (n0: string): Promise<OficioEscolha | null> => {
    const n = n0.replace(/\s+/g, " ").trim();
    if (!n || !activeCompany?.id) return null;
    const { data, error } = await supabase.rpc("cat_guardar_perfil" as never, { p_org: activeCompany.id, p_id: null, p_nome: n, p_salario_referencia: null } as never);
    if (error || !data) { toast.error("Não foi possível criar a função", { description: error?.message ?? "Tente outra vez, ou crie-a no Catálogo." }); return null; }
    const o = { id: String(data), n };
    setNovas((L) => [...L, o]);
    aoCriarOficio?.(o);
    return o;
  };

  const criar = async () => {
    if (!pronto || !partes || !cargo || !activeCompany?.id) return;
    setACriar(true); setErro("");
    try {
      const r = await criarTecnicoNoRh({ org: activeCompany.id, criarPessoa, cargo, nome: partes, faz, lista, tel });
      const eq = await gravarEquipas(juntarNaEquipa(lerEquipasObra(), e.id, r.ficha.id));
      setACriar(false);
      const falta = [r.falha, eq ? `juntar à ${e.nome}: ${eq}` : null].filter(Boolean);
      toast.success(`${r.ficha.n} criado${eq ? "" : ` e na ${e.nome}`}`, { description: "Para lhe dar acesso à Olyvia, ponha o e-mail na ficha." });
      if (falta.length) toast.error(`Faltou: ${falta.join("; ")}.`);
      criado(r.ficha);
    } catch (x) {
      setACriar(false);
      setErro(x instanceof Error ? x.message : "Não foi possível criar.");
    }
  };

  return (
    <form className="space-y-5" onSubmit={(ev) => { ev.preventDefault(); void criar(); }}>
      <label className="grid gap-1.5 text-sm font-medium">Nome
        <input autoFocus value={nome} onChange={(ev) => setNome(ev.target.value)} maxLength={120} autoComplete="off" placeholder="Nome e apelido" className={CAMPO} />
        {nome.trim() && !nome.trim().includes(" ") && <span className="text-xs font-normal text-muted-foreground">Sem apelido, fica «{nome.trim()} {e.nome}».</span>}
      </label>
      <div className="rounded-2xl bg-muted/40 p-3 sm:p-4">
        <FuncoesDoTecnico n={1} lista={lista} escolhidas={faz} mudar={setFaz} criarFuncao={criarFuncao} />
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        <span>Telefone <span className="font-normal text-muted-foreground">(opcional)</span></span>
        <span className="relative">
          <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="tel" inputMode="tel" value={tel} onChange={(ev) => setTel(ev.target.value)} maxLength={24} autoComplete="off" placeholder="912 345 678" className={cn(CAMPO, "pl-9")} />
        </span>
      </label>
      <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        {!activeCompany?.id ? "No protótipo não se criam pessoas." : isLoading ? "A ler os cargos do RH…" : cargo
          ? <>Fica no RH com o cargo «{cargo.nome}», sem conta na Olyvia. A seguir abre a ficha: com o e-mail, pode dar-lhe acesso.</>
          : "No RH falta um cargo de técnico de obra: use a ficha completa."}
      </p>
      {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
      <div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/95 px-6 py-3 backdrop-blur">
        <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={completa}><ClipboardList className="mr-1.5 h-4 w-4" aria-hidden="true" />Ficha completa do RH</Button>
        <Button type="submit" className="order-first min-h-11 w-full px-5 sm:order-none sm:w-auto" disabled={!pronto}>
          {aCriar ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="mr-1.5 h-4 w-4" aria-hidden="true" />}Criar e juntar
        </Button>
      </div>
    </form>
  );
}
