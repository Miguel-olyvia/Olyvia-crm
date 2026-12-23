// «Ver como» (23/12/2026, só administradores): escolher uma pessoa e ver a plataforma como ela a vê. Quem tem conta abre o menu e os ecrãs
// com as permissões dela; o técnico, o cliente e o fornecedor abrem o ecrã próprio de cada um.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useCompany } from "@/contexts/CompanyContext";
import { toast } from "@/hooks/use-toast";
import { mensagemErro, useClientes, useEscopoBms } from "@/hooks/bms/useBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { lerVistaDe, useContasDaEquipa } from "@/hooks/bms/useVerComoBms";
import { cn } from "@/lib/utils";
import { verComo } from "@/lib/verComo";
import { CARTAO, Cabecalho, Carregando, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "../pecas";
import { GRUPOS_VER, lerGrupoVer, porEmpresa, procurar, type EntradaDaEquipa, type GrupoVer } from "./regrasVerComo";

const TOM_GRUPO: Record<GrupoVer, Tom> = { equipa: "azul", tecnicos: "menta", clientes: "pessego", fornecedores: "lilas" };

export function PaginaVerComo() {
  const { pronto, ehMae } = useEscopoBms(), [params, setParams] = useSearchParams(), grupo = lerGrupoVer(params.get("v")), [procura, setProcura] = useState("");
  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="O «Ver como» está na BMG Services" texto="Muda para a BMG Services para o abrir." />;
  const Grupo = { equipa: Equipa, tecnicos: Tecnicos, clientes: Clientes, fornecedores: Fornecedores }[grupo];
  return (
    <div className="space-y-6">
      <Cabecalho titulo="Ver como" descricao="Escolhe uma pessoa e vê a plataforma como ela a vê." />
      <Pastilhas className="max-sm:[&>button]:px-2 max-sm:[&>button]:text-sm" rotulo="Quem" valor={grupo} opcoes={GRUPOS_VER} aoMudar={(g) => { setParams({ v: g }, { replace: true }); setProcura(""); }} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[15px] text-muted-foreground">{GRUPOS_VER.find((g) => g.id === grupo)?.explica}</p>
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={procura} onChange={(e) => setProcura(e.target.value)} aria-label="Procurar" placeholder="Procurar" className="h-11 rounded-full border-0 bg-card pl-10 shadow-cartao" />
        </div>
      </div>
      <Grupo procura={procura} />
    </div>
  );
}

function Equipa({ procura }: { procura: string }) {
  const { org } = useEscopoBms(), q = useContasDaEquipa(), { companies, activeCompany, setActiveCompany } = useCompany(), navegar = useNavigate(), [aAbrir, setAAbrir] = useState<string | null>(null);
  // enquanto se lê, a pessoa pode mudar de ecrã ou de empresa: nesse caso já não se abre nada
  const onde = useRef<string | null>(null);
  useEffect(() => { onde.current = activeCompany?.id ?? null; return () => { onde.current = null; }; }, [activeCompany?.id]);
  if (q.isLoading) return <Carregando />;
  if (!q.data) return <ErroLeitura erro={q.error} />;
  if (q.data.semSql) return <Vazio titulo="Falta ligar o «Ver como»" texto="Esta base ainda não o tem. Falta correr o «BMG 15». Os técnicos e os clientes já se podem ver." />;
  const abrir = async (e: EntradaDaEquipa) => {
    const empresa = companies.find((c) => c.id === e.empresaId);
    if (!org || !empresa) return void toast({ variant: "destructive", title: "A tua conta não abre essa empresa." });
    setAAbrir(`${e.conta.id}${e.empresaId}`);
    try {
      const vista = await lerVistaDe(org, e.conta, e.empresaId);
      if (onde.current !== activeCompany?.id) return;
      if (activeCompany?.id !== empresa.id) setActiveCompany(empresa);
      verComo({ ...vista, papel: e.papeis }, org);
      navegar("/home");
    } catch (erro) { setAAbrir(null); toast({ variant: "destructive", title: mensagemErro(erro) }); }
  };
  const grupos = porEmpresa(procurar(q.data.contas, procura, (c) => [c.nome, c.email, ...c.papeis.flatMap((p) => [p.papel, p.empresa])]), org ?? "");
  if (!grupos.length) return <Vazio titulo={procura.trim() ? "Ninguém com essas palavras" : "Ainda ninguém tem conta"} />;
  return (
    <div className="space-y-6">
      {grupos.map((g) => (
        <section key={g.id} aria-label={g.nome} className="space-y-3">
          <h2 className="text-lg font-semibold">{g.nome}</h2>
          <Grelha>{g.pessoas.map((e, i) => <Pessoa key={e.conta.id} i={i} tom={TOM_GRUPO.equipa} nome={e.conta.nome} detalhe={e.conta.sou_eu ? `${e.papeis} · és tu` : e.papeis} parado={e.conta.sou_eu || !!aAbrir} aAbrir={aAbrir === `${e.conta.id}${e.empresaId}`} aoTocar={() => void abrir(e)} />)}</Grelha>
        </section>
      ))}
    </div>
  );
}

function Tecnicos({ procura }: { procura: string }) {
  const q = useTecnicosBeta(), navegar = useNavigate();
  return <Simples q={q} procura={procura} grupo="tecnicos" vazio="Ainda não há técnicos" onde={(t) => [t.nome, t.empresa_nome, ...t.oficios]} linha={(t) => ({ id: t.pessoa_id, nome: t.nome, detalhe: [t.empresa_nome, t.subcontratado ? "de fora" : null].filter(Boolean).join(" · ") })} abrir={(t) => navegar(`/bmg/pulse?tec=${t.pessoa_id}`)} />;
}
function Clientes({ procura }: { procura: string }) {
  const q = useClientes(), navegar = useNavigate();
  return <Simples q={q} procura={procura} grupo="clientes" vazio="Ainda não há clientes" onde={(c) => [c.nome]} linha={(c) => ({ id: c.id, nome: c.nome, detalhe: "Portal do cliente" })} abrir={(c) => navegar(`/bmg/portal/${c.id}`)} />;
}
function Fornecedores({ procura }: { procura: string }) {
  const q = useFornecedores(), navegar = useNavigate();
  if (q.data?.semSql) return <Vazio titulo="Falta ligar os fornecedores" texto="Esta base ainda não os tem. Falta correr o «BMG 14»." />;
  return <Simples q={{ data: q.data?.fornecedores, isLoading: q.isLoading, error: q.error }} procura={procura} grupo="fornecedores" vazio="Ainda não há fornecedores" onde={(f) => [f.nome, f.zona]} linha={(f) => ({ id: f.id, nome: f.nome, detalhe: f.zona ?? "Portal do fornecedor" })} abrir={(f) => navegar(`/bmg/fornecedores?f=${f.id}&ver=portal`)} />;
}

function Simples<T>({ q, procura, grupo, vazio, onde, linha, abrir }: {
  q: { data: T[] | undefined; isLoading: boolean; error: unknown }; procura: string; grupo: GrupoVer; vazio: string;
  onde: (x: T) => (string | null | undefined)[]; linha: (x: T) => { id: string; nome: string; detalhe: string }; abrir: (x: T) => void;
}) {
  if (q.isLoading) return <Carregando />;
  if (!q.data) return <ErroLeitura erro={q.error} />;
  const lista = procurar(q.data, procura, onde);
  if (!lista.length) return <Vazio titulo={procura.trim() ? "Ninguém com essas palavras" : vazio} />;
  return <Grelha>{lista.map((x, i) => { const { id, ...l } = linha(x); return <Pessoa key={id} i={i} tom={TOM_GRUPO[grupo]} {...l} aoTocar={() => abrir(x)} />; })}</Grelha>;
}

const Grelha = ({ children }: { children: ReactNode }) => <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>;

function Pessoa({ i, tom, nome, detalhe, parado, aAbrir, aoTocar }: { i: number; tom: Tom; nome: string; detalhe: string; parado?: boolean; aAbrir?: boolean; aoTocar: () => void }) {
  const letras = nome.split(/\s+/).filter((p) => /^\p{Lu}/u.test(p)), iniciais = [letras[0], letras.length > 1 ? letras[letras.length - 1] : null].map((p) => p?.[0] ?? "").join("") || nome.slice(0, 1).toUpperCase();
  return (
    <li style={ordem(Math.min(i, 12))} className="bms-entra min-w-0">
      <button type="button" disabled={parado} onClick={aoTocar} className={cn(CARTAO, "bms-mola flex h-full min-h-16 w-full items-center gap-3 p-4 text-left", parado ? "opacity-60" : "bms-levanta")}>
        <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-bold", TOM[tom])}>{iniciais}</span>
        <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{nome}</span><span className="block break-words text-sm text-muted-foreground">{detalhe}</span></span>
        {aAbrir ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-label="A abrir" /> : <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </button>
    </li>
  );
}
