// Os técnicos com o que falta a cada um para trabalhar (23/12/2026). Tocar numa pessoa abre a lista do que falta: a zona e as especialidades
// acertam-se aqui; o resto é dos recursos humanos, e cada linha leva ao sítio certo da ficha.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, CircleAlert, Mail, Phone, Plus, Star, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useCompany } from "@/contexts/CompanyContext";
import { toast } from "@/hooks/use-toast";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useAcertarTecnico } from "@/hooks/bms/usePessoalBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Campo, Chip, MaisDetalhes, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { estadoDaPessoa, faltas, juntarOficio, oficiosDaEmpresa, porEmpresas, type PessoaDaCasa } from "./regrasPessoal";

type Vista = "todas" | "falta" | "prontas";
type Estrelas = ReadonlyMap<string, { media: number }>;

export function PessoasProntas({ pessoas, empresas, estrelas }: { pessoas: readonly PessoaDaCasa[]; empresas: readonly { id: string; nome: string }[]; estrelas: Estrelas }) {
  const dia = hoje(), grupos = porEmpresas(pessoas, empresas, dia), [vista, setVista] = useState<Vista>("todas"), [aberta, setAberta] = useState<string | null>(null);
  const tecnicos = grupos.flatMap((g) => g.pessoas), prontas = grupos.reduce((s, g) => s + g.prontas, 0), viva = pessoas.find((p) => p.id === aberta);
  const passa = (p: PessoaDaCasa) => vista === "todas" || (estadoDaPessoa(p, dia) === "pronta") === (vista === "prontas");
  const irAoRh = useIrAoRh();
  return (
    <div className="space-y-8">
      {tecnicos.length ? <Pastilhas rotulo="Quem mostrar" valor={vista} aoMudar={setVista} opcoes={[{ id: "todas", nome: "Todos", n: tecnicos.length }, { id: "falta", nome: "Falta algo", n: tecnicos.length - prontas }, { id: "prontas", nome: "Prontos", n: prontas }]} /> : null}
      {grupos.map((g) => {
        const lista = g.pessoas.filter(passa);
        if (vista !== "todas" && !lista.length) return null;
        return (
          <section key={g.id} aria-labelledby={`emp-${g.id}`} className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
              <h2 id={`emp-${g.id}`} className="text-2xl font-semibold">{g.nome}</h2>
              {g.pessoas.length ? <p className="text-sm text-muted-foreground">{g.prontas === g.pessoas.length ? "Todos prontos" : `${g.prontas} de ${g.pessoas.length} prontos`}</p> : null}
            </div>
            {lista.length ? (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {lista.map((p, i) => <Cartao key={p.id} p={p} i={i} dia={dia} estrelas={estrelas.get(p.id)?.media} abrir={() => setAberta(p.id)} />)}
              </ul>
            ) : (
              <div className={cn(CARTAO, "flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between")}>
                <p className="text-[15px]">Ainda não há técnicos nesta empresa.</p>
                <BotaoSecundario onClick={() => irAoRh(g.id, "/rh-exemplo/pessoas")}><Plus className="h-4 w-4" aria-hidden="true" />Juntar pessoas</BotaoSecundario>
              </div>
            )}
            {vista === "todas" && g.fora.length ? <Fora l={g.fora} abrir={setAberta} /> : null}
          </section>
        );
      })}
      {!grupos.length ? <Vazio titulo="Ainda não há pessoas." texto="Entram pelos recursos humanos de cada empresa." /> : null}
      {viva ? <JanelaPessoa key={viva.id} p={viva} dia={dia} conhecidos={oficiosDaEmpresa(pessoas, viva.empresa_id)} fechar={() => setAberta(null)} irAoRh={irAoRh} /> : null}
    </div>
  );
}

function Cartao({ p, i, dia, estrelas, abrir }: { p: PessoaDaCasa; i: number; dia: string; estrelas?: number; abrir: () => void }) {
  const l = faltas(p, dia), impede = l.some((f) => f.impede);
  return (
    <li style={ordem(Math.min(i, 12))} className="bms-entra">
      <button type="button" onClick={abrir} className={cn(CARTAO, "bms-mola bms-levanta flex h-full w-full items-start gap-3 p-4 text-left")}>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0 break-words text-lg font-bold">{p.nome}</span>
            {estrelas !== undefined ? <Chip tom="aviso"><Star className="h-3 w-3 fill-current" aria-hidden="true" />{estrelas.toLocaleString("pt-PT")}<span className="sr-only"> de 5 estrelas</span></Chip> : null}
          </span>
          <span className="block break-words text-sm text-muted-foreground">{[p.cargo ?? "Sem função", p.zona, p.fornecedor ? "de fora" : null].filter(Boolean).join(" · ")}</span>
          <span className="mt-3 flex flex-wrap gap-1.5">
            {l.length ? l.slice(0, 3).map((f) => <Chip key={f.id} tom={f.impede ? "alerta" : "aviso"}>{f.curto}</Chip>) : <Chip tom="ok"><Check className="h-3 w-3" aria-hidden="true" />Pronto</Chip>}
            {l.length > 3 ? <Chip>Mais {l.length - 3}</Chip> : null}
          </span>
          {impede ? <span className="mt-2 block text-sm font-semibold">Ainda não recebe serviços</span> : null}
        </span>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}

function Fora({ l, abrir }: { l: readonly PessoaDaCasa[]; abrir: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <MaisDetalhes rotulo={l.length === 1 ? "Uma pessoa que não recebe serviços" : `${l.length} pessoas que não recebem serviços`} aberto={aberto} aoMudar={setAberto}>
      <ul className="flex flex-wrap gap-2">
        {l.map((p) => <li key={p.id}><button type="button" onClick={() => abrir(p.id)} className="bms-mola min-h-11 rounded-full bg-card px-4 text-left text-sm font-semibold shadow-cartao">{p.nome}<span className="font-normal text-muted-foreground"> · {p.cargo ?? "sem função"}</span></button></li>)}
      </ul>
    </MaisDetalhes>
  );
}

/** Cada empresa tem os seus recursos humanos: abre-se a empresa certa antes de lá ir. */
function useIrAoRh() {
  const { companies, activeCompany, setActiveCompany } = useCompany(), navegar = useNavigate();
  return (empresaId: string, para: string) => {
    if (activeCompany?.id !== empresaId) {
      const e = companies.find((c) => c.id === empresaId);
      if (!e) return void toast({ variant: "destructive", title: "A tua conta não abre os recursos humanos dessa empresa." });
      setActiveCompany(e);
      toast({ title: `Mudaste para a ${e.name.replace(/\s*Beta$/, "")}`, description: "É lá que está a ficha desta pessoa." });
    }
    navegar(para);
  };
}

function JanelaPessoa({ p, dia, conhecidos, fechar, irAoRh }: { p: PessoaDaCasa; dia: string; conhecidos: readonly string[]; fechar: () => void; irAoRh: (empresa: string, para: string) => void }) {
  const acertar = useAcertarTecnico(), daFuncao = new Set(p.oficios_da_funcao.map((o) => o.toLowerCase()));
  const [zona, setZona] = useState(p.zona ?? ""), [oficios, setOficios] = useState<string[]>(p.oficios), [novo, setNovo] = useState(""), [erro, setErro] = useState<string | null>(null);
  const l = faltas(p, dia), noRh = l.filter((f) => f.rh), podeAqui = p.recebe && p.pode_editar;
  const tem = (o: string) => oficios.some((x) => x.toLowerCase() === o.toLowerCase());
  const juntar = () => { setOficios((x) => juntarOficio(x, novo)); setNovo(""); };
  const gravar = async () => {
    // o que ficou escrito sem se juntar também conta
    const todos = juntarOficio(oficios, novo);
    setErro(null);
    try { await acertar.mutateAsync({ pessoa: p.id, zona: zona.trim(), oficios: todos }); fechar(); } catch (e) { setErro(mensagemErro(e)); }
  };
  return (
    <JanelaForm etiqueta={p.empresa} titulo={p.nome} descricao={p.cargo ?? "Sem função"} erro={erro} aGravar={acertar.isPending} aoSubmeter={gravar} fechar={fechar} semGravar={!podeAqui}>
      <section aria-label="O que falta" className="space-y-2">
        {noRh.length ? noRh.map((f) => (
          <div key={f.id} className={cn(CARTAO, "flex flex-wrap items-center gap-x-3 p-4 sm:flex-nowrap")}>
            <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[f.impede ? "alerta" : "aviso"])}><CircleAlert className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-0"><span className="block font-bold">{f.curto}</span><span className="block text-sm text-muted-foreground">{f.porque}</span></span>
            <BotaoLigeiro type="button" onClick={() => irAoRh(p.empresa_id, f.rh!)} className="shrink-0 max-sm:ml-8 max-sm:text-primary">{f.botao}<ArrowRight className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
          </div>
        )) : (
          <p className={cn("flex items-center gap-2 rounded-3xl p-4 font-semibold", TOM.ok)}><Check className="h-5 w-5 shrink-0" aria-hidden="true" />{p.recebe ? "Já pode receber serviços." : "Nos recursos humanos está tudo."}</p>
        )}
      </section>
      {podeAqui ? (
        <>
          <Campo id="pe-zona" rotulo="Zona" ajuda="Onde costuma trabalhar."><Input id="pe-zona" className="h-11" value={zona} maxLength={120} placeholder="Ex.: Lisboa" onChange={(e) => setZona(e.target.value)} /></Campo>
          <div className="space-y-3">
            <Campo id="pe-oficio" rotulo="Especialidades" ajuda={daFuncao.size ? "As que já vêm com a função mudam-se na função." : "O que sabe fazer."}>
              <div className="flex gap-2">
                <Input id="pe-oficio" className="h-11" value={novo} maxLength={80} placeholder="Ex.: AVAC" onChange={(e) => setNovo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && novo.trim()) { e.preventDefault(); juntar(); } }} />
                <BotaoSecundario type="button" disabled={!novo.trim()} onClick={juntar} className="shrink-0">Juntar</BotaoSecundario>
              </div>
            </Campo>
            <ul className="flex flex-wrap gap-2">
              {oficios.map((o) => (
                <li key={o}>
                  <button type="button" disabled={daFuncao.has(o.toLowerCase())} onClick={() => setOficios((x) => x.filter((y) => y !== o))} aria-label={daFuncao.has(o.toLowerCase()) ? `${o}, vem com a função` : `Tirar ${o}`} className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", TOM.azul)}>
                    {o}{daFuncao.has(o.toLowerCase()) ? null : <X className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </li>
              ))}
              {conhecidos.filter((o) => !tem(o)).slice(0, 12).map((o) => (
                <li key={o}><button type="button" onClick={() => setOficios((x) => juntarOficio(x, o))} aria-label={`Juntar ${o}`} className="bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full bg-card px-4 text-sm font-semibold shadow-cartao"><Plus className="h-4 w-4" aria-hidden="true" />{o}</button></li>
              ))}
            </ul>
          </div>
        </>
      ) : p.recebe ? <p className="text-sm text-muted-foreground">A zona e as especialidades mudam-se com a permissão de editar pessoas nesta empresa.</p> : null}
      {p.telefone || p.email ? (
        <p className="flex flex-wrap gap-x-5 text-sm">
          {p.telefone ? <a href={`tel:${p.telefone}`} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary"><Phone className="h-4 w-4" aria-hidden="true" />{p.telefone}</a> : null}
          {p.email ? <a href={`mailto:${p.email}`} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 break-all font-semibold text-primary"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{p.email}</a> : null}
        </p>
      ) : null}
    </JanelaForm>
  );
}
