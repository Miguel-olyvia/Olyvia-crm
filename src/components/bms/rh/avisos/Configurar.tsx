// O que cada empresa escolhe: quem recebe os emails, os contactos de fora, os prazos, os documentos pedidos, os conjuntos de
// equipamento e as listas de passos. Grava-se por partes, cada uma na sua janela.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCargos } from "@/hooks/useCargos";
import { useLocaisTrabalho } from "@/hooks/useLocaisTrabalho";
import { hrRpc } from "@/lib/hr/hrDb";
import { TIPOS_EQUIPAMENTO } from "@/components/rh-exemplo/lib/equipamentos";
import { cn } from "@/lib/utils";
import { Campo, Pastilhas } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useAcoesRh, useConfigRh, useDaEmpresa, useLeitura, type ConfigRh } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, LINHA, Seccao, Visto } from "../pecasRh";
import { TIPOS_DOCUMENTO } from "../processos/Documentos";
import { COLUNAS_KIT, type Kit } from "../processos/Equipamento";
import { ENTRADA_CAMPO, ESCOLHA } from "../processos/contexto";
import { TIPOS_AVISO } from "../regrasAvisos";
import { CONTACTOS } from "../textosProntos";
import { emailsDoTexto, NOMES_EQUIPAMENTO } from "./contas";

type Parte = "emails" | "contactos" | "numeros" | "avisos";
interface Modelo { id: string; processo: Processo; chave: string; titulo: string; ajuda: string | null; dias: number; ordem: number; ativo: boolean }
type Processo = "admissao" | "acolhimento" | "saida";
const PROCESSOS: readonly { id: Processo; nome: string }[] = [{ id: "admissao", nome: "Antes de entrar" }, { id: "acolhimento", nome: "Primeiros dias" }, { id: "saida", nome: "Saída" }];
const numero = (t: string): number | null => { const n = Number(t.replace(/[\s€]/g, "").replace(",", ".")); return t.trim() === "" ? null : Number.isFinite(n) && n >= 0 ? n : NaN; };
const virgula = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));
const quando = (d: number) => (d === 0 ? "no próprio dia" : `${Math.abs(d)} ${Math.abs(d) === 1 ? "dia" : "dias"} ${d < 0 ? "antes" : "depois"}`);

export function Configurar() {
  const { estado, existe, config, reler } = useConfigRh();
  const { org, criar, mudar } = useAcoesRh();
  const [parte, setParte] = useState<Parte | null>(null);
  const [r, setR] = useState<Record<string, string>>({});
  const [desligados, setDesligados] = useState<string[]>([]);
  const [ligado, setLigado] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  if (estado !== "pronto") return <Seccao titulo="Configurar"><AvisoDeLeitura estado={estado} reler={reler} /></Seccao>;

  const gravarConfig = (x: Partial<ConfigRh>) => (existe ? mudar("hr_rh_config", org as string, x, "organization_id") : criar("hr_rh_config", x));
  const abrir = (p: Parte) => {
    setErro(null);
    setDesligados(config.avisos_desligados);
    setLigado(p === "emails" ? config.emails_ativos : config.ferias_automaticas);
    setR(p === "emails" ? { para: config.emails_para.join("\n") } : p === "contactos" ? { ...config.contactos } : {
      mapa: String(config.mapa_dia), alteracoes: String(config.alteracoes_dia), ferias: virgula(Number(config.ferias_dias)), formacao: virgula(Number(config.formacao_horas)),
      minimo: virgula(config.salario_minimo === null ? null : Number(config.salario_minimo)), compensacao: virgula(config.compensacao_dias_ano === null ? null : Number(config.compensacao_dias_ano)),
    });
    setParte(p);
  };
  const gravar = async () => {
    let x: Partial<ConfigRh>;
    if (parte === "emails") {
      const { emails, maus } = emailsDoTexto(r.para ?? "");
      if (maus.length) return setErro(`Isto não é um email: ${maus.join(", ")}`);
      x = { emails_ativos: ligado, emails_para: emails };
    } else if (parte === "contactos") {
      const maus = CONTACTOS.filter((c) => (r[c.id] ?? "").trim() && emailsDoTexto(r[c.id]).maus.length);
      if (maus.length) return setErro(`Reveja o email de: ${maus.map((c) => c.nome.toLowerCase()).join(", ")}.`);
      x = { contactos: Object.fromEntries(CONTACTOS.map((c) => [c.id, (r[c.id] ?? "").trim()]).filter(([, v]) => v)) };
    } else if (parte === "avisos") x = { avisos_desligados: desligados };
    else {
      const n = { mapa: numero(r.mapa ?? ""), alt: numero(r.alteracoes ?? ""), fer: numero(r.ferias ?? ""), form: numero(r.formacao ?? ""), min: numero(r.minimo ?? ""), comp: numero(r.compensacao ?? "") };
      if (Object.values(n).some((v) => Number.isNaN(v))) return setErro("Há um campo que não é um número.");
      const dia = (v: number | null) => v !== null && Number.isInteger(v) && v >= 1 && v <= 28;
      if (!dia(n.mapa) || !dia(n.alt)) return setErro("Os dias do mês vão de 1 a 28.");
      if (n.fer === null || n.form === null) return setErro("Faltam os dias de férias ou as horas de formação.");
      if (n.min === 0) return setErro("O salário mínimo tem de ser maior do que zero. Se não o sabe, deixe vazio.");
      x = { mapa_dia: n.mapa as number, alteracoes_dia: n.alt as number, ferias_automaticas: ligado, ferias_dias: n.fer, formacao_horas: n.form, salario_minimo: n.min, compensacao_dias_ano: n.comp };
    }
    setAGravar(true);
    const g = await gravarConfig(x);
    setAGravar(false);
    if (g.erro) setErro(g.erro);
    else setParte(null);
  };
  const campo = (id: string, rotulo: string, ajuda?: string) => <Campo id={`cf-${id}`} rotulo={rotulo} ajuda={ajuda}><Input id={`cf-${id}`} inputMode="decimal" className={ENTRADA_CAMPO} value={r[id] ?? ""} onChange={(e) => setR({ ...r, [id]: e.target.value })} /></Campo>;
  const ligar = (rotulo: string, ajuda: string) => <label className="flex min-h-11 items-center justify-between gap-4 rounded-2xl bg-muted/50 px-4 py-3"><span><span className="block font-semibold">{rotulo}</span><span className="block text-sm text-muted-foreground">{ajuda}</span></span><Switch checked={ligado} onCheckedChange={setLigado} /></label>;
  const contactosFeitos = CONTACTOS.filter((c) => config.contactos[c.id]).length;
  return (
    <div className="space-y-4">
      <Seccao titulo="Avisos e contactos">
        <ul className="space-y-2">
          <Opcao titulo="Emails" texto={!config.emails_ativos ? "Desligados. Os avisos ficam só na Olyvia." : config.emails_para.length ? `Um resumo por dia para ${config.emails_para.join(", ")}` : "Um resumo por dia para quem gere contratos nesta empresa"} aoAbrir={() => abrir("emails")} />
          <Opcao titulo="Contactos de fora" texto={`${contactosFeitos} de ${CONTACTOS.length} preenchidos: contabilidade, medicina, seguradora e outros`} aoAbrir={() => abrir("contactos")} />
          <Opcao titulo="Prazos e valores" texto={`Mapa até dia ${config.mapa_dia}, mudanças até dia ${config.alteracoes_dia}, ${Number(config.ferias_dias).toLocaleString("pt-PT")} dias de férias, ${config.salario_minimo === null ? "salário mínimo por preencher" : `mínimo de ${Number(config.salario_minimo).toLocaleString("pt-PT")} €`}`} aoAbrir={() => abrir("numeros")} />
          <Opcao titulo="Que avisos quer receber" texto={config.avisos_desligados.length ? `${config.avisos_desligados.length} desligados` : "Todos ligados"} aoAbrir={() => abrir("avisos")} />
        </ul>
      </Seccao>
      <DocumentosExtra config={config} gravarConfig={gravarConfig} />
      <Conjuntos />
      <ListasDePassos />
      {parte ? (
        <JanelaForm titulo={{ emails: "Emails", contactos: "Contactos de fora", numeros: "Prazos e valores", avisos: "Que avisos quer receber" }[parte]} erro={erro} aGravar={aGravar} aoSubmeter={gravar} fechar={() => setParte(null)}>
          {parte === "emails" ? <>{ligar("Enviar os avisos por email", "Um email por dia, só quando há novidades")}<Campo id="cf-para" rotulo="Quem recebe" ajuda="Um email por linha. Vazio: recebe quem gere os contratos desta empresa."><Textarea id="cf-para" rows={4} className="rounded-2xl" value={r.para ?? ""} onChange={(e) => setR({ ...r, para: e.target.value })} /></Campo></> : null}
          {parte === "contactos" ? CONTACTOS.map((c) => <Campo key={c.id} id={`cf-${c.id}`} rotulo={c.nome} ajuda={c.ajuda}><Input id={`cf-${c.id}`} type="email" className={ENTRADA_CAMPO} value={r[c.id] ?? ""} onChange={(e) => setR({ ...r, [c.id]: e.target.value })} /></Campo>) : null}
          {parte === "numeros" ? <>
            <div className="grid gap-4 sm:grid-cols-2">{campo("mapa", "Mapa salarial até ao dia")}{campo("alteracoes", "Mudanças de salário até ao dia")}{campo("formacao", "Horas de formação por ano")}{campo("ferias", "Dias de férias por ano")}{campo("minimo", "Salário mínimo", "Para avisar quem fica abaixo.")}{campo("compensacao", "Compensação: dias por ano", "Quando um contrato a termo acaba. Vazio: os 24 da lei.")}</div>
            {ligar("Dar as férias sozinha", "2 dias por mês no primeiro ano e o total a 1 de janeiro")}
          </> : null}
          {parte === "avisos" ? <ul className="space-y-1">{TIPOS_AVISO.map((t) => <li key={t.id} className="flex min-h-14 items-center gap-3"><Visto feito={!desligados.includes(t.id)} rotulo={t.nome} onClick={() => setDesligados((d) => (d.includes(t.id) ? d.filter((x) => x !== t.id) : [...d, t.id]))} /><span><span className="block font-semibold">{t.nome}</span><span className="block text-sm text-muted-foreground">{t.texto}</span></span></li>)}</ul> : null}
        </JanelaForm>
      ) : null}
    </div>
  );
}
function Opcao({ titulo, texto, aoAbrir }: { titulo: string; texto: string; aoAbrir: () => void }) {
  return <li className={`${LINHA} !flex-nowrap`}><div className="min-w-0 flex-1"><p className="font-semibold">{titulo}</p><p className="break-words text-sm text-muted-foreground">{texto}</p></div><Button type="button" variant="ghost" className={BOTAO} aria-label={`Mudar ${titulo.toLowerCase()}`} onClick={aoAbrir}>Mudar</Button></li>;
}

/** Documentos a mais, por local ou por cargo (o aeroporto pede registo criminal; a equipa volante, carta de condução). */
const EXTRA = ["carta_conducao", "registo_criminal", "registo_criminal_origem"] as const;
function DocumentosExtra({ config, gravarConfig }: { config: Omit<ConfigRh, "organization_id">; gravarConfig: (x: Partial<ConfigRh>) => Promise<{ erro: string | null }> }) {
  const { cargos } = useCargos();
  const { locais } = useLocaisTrabalho();
  const [f, setF] = useState<{ onde: "local" | "cargo"; id: string; docs: string[]; novo: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const nome = (onde: "local" | "cargo", id: string) => (onde === "local" ? locais.find((l) => l.id === id)?.nome : cargos.find((c) => c.id === id)?.nome) ?? "Já não existe";
  const linhas = [...Object.entries(config.docs_por_local).map(([id, docs]) => ({ onde: "local" as const, id, docs })), ...Object.entries(config.docs_por_cargo).map(([id, docs]) => ({ onde: "cargo" as const, id, docs }))];
  const gravar = async (onde: "local" | "cargo", id: string, docs: string[]) => {
    const { [id]: _, ...resto } = onde === "local" ? config.docs_por_local : config.docs_por_cargo;
    const novo = docs.length ? { ...resto, [id]: docs } : resto;
    return gravarConfig(onde === "local" ? { docs_por_local: novo } : { docs_por_cargo: novo });
  };
  return (
    <Seccao titulo="Documentos a mais" texto="Para um cliente ou uma função que pede mais do que o normal." acoes={<Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setF({ onde: "local", id: "", docs: [], novo: true }); }}><Plus className="h-4 w-4" aria-hidden="true" />Juntar</Button>}>
      {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há nenhum.</p> : null}
      <ul className="space-y-2">{linhas.map((l) => <li key={`${l.onde}${l.id}`} className={LINHA}><div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{nome(l.onde, l.id)}</p><p className="text-sm text-muted-foreground">{l.docs.map((d) => TIPOS_DOCUMENTO[d]?.nome ?? d).join(", ")}</p></div><Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setF({ ...l, novo: false }); }}>Mudar</Button></li>)}</ul>
      {f ? (
        <JanelaForm titulo="Documentos a mais" erro={erro} aGravar={aGravar} fechar={() => setF(null)}
          acaoExtra={f.novo ? undefined : <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(gravar(f.onde, f.id, []), "Retirado").then((bem) => bem && setF(null))}>Retirar</Button>}
          aoSubmeter={async () => {
            if (!f.id) return setErro(f.onde === "local" ? "Escolha o local." : "Escolha o cargo.");
            if (f.docs.length === 0) return setErro("Escolha pelo menos um documento.");
            setAGravar(true);
            const g = await gravar(f.onde, f.id, f.docs);
            setAGravar(false);
            if (g.erro) setErro(g.erro);
            else setF(null);
          }}>
          {f.novo ? <Pastilhas rotulo="Para quem" valor={f.onde} opcoes={[{ id: "local", nome: "Um local" }, { id: "cargo", nome: "Um cargo" }]} aoMudar={(onde) => setF({ ...f, onde, id: "" })} /> : null}
          <Campo id="de-id" rotulo={f.onde === "local" ? "Local" : "Cargo"}><select id="de-id" className={ESCOLHA} disabled={!f.novo} value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })}><option value="">Escolha</option>{(f.onde === "local" ? locais : cargos).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>
          <ul>{EXTRA.map((d) => <li key={d} className="flex min-h-12 items-center gap-3"><Visto feito={f.docs.includes(d)} rotulo={TIPOS_DOCUMENTO[d].nome} onClick={() => setF({ ...f, docs: f.docs.includes(d) ? f.docs.filter((x) => x !== d) : [...f.docs, d] })} />{TIPOS_DOCUMENTO[d].nome}</li>)}</ul>
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}

function Conjuntos() {
  const kits = useDaEmpresa<Kit>("hr_kits_equipamento", COLUNAS_KIT);
  const { cargos } = useCargos();
  const { criar, mudar, apagarModelo } = useAcoesRh();
  const [f, setF] = useState<(Omit<Kit, "id"> & { id?: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const [aApagar, setAApagar] = useState(false);
  const abrir = (k: NonNullable<typeof f>) => { setErro(null); setAApagar(false); setF(k); };
  const porItem = (i: number, x: Partial<Kit["itens"][number]>) => f && setF({ ...f, itens: f.itens.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  return (
    <Seccao titulo="Farda e equipamento por função" texto="O que se entrega de uma vez a quem entra." acoes={<Button type="button" variant="secondary" className={BOTAO} onClick={() => abrir({ nome: "", cargo_ids: [], itens: [{ tipo: "fardamento", descricao: "" }], documentos: [] })}><Plus className="h-4 w-4" aria-hidden="true" />Conjunto</Button>}>
      <AvisoDeLeitura estado={kits.estado} reler={kits.reler} />
      {kits.estado === "pronto" && kits.dados.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há conjuntos.</p> : null}
      <ul className="space-y-2">{kits.dados.map((k) => <li key={k.id} className={LINHA}><div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{k.nome}</p><p className="text-sm text-muted-foreground">{k.itens.map((i) => i.descricao).join(", ")}</p>{k.cargo_ids.length === 0 ? <p className="text-sm text-amber-800 dark:text-amber-200">Falta dizer que cargos o recebem</p> : null}</div><Button type="button" variant="ghost" className={BOTAO} onClick={() => abrir(k)}>Mudar</Button></li>)}</ul>
      {f ? (
        <JanelaForm larga titulo={f.id ? "Mudar o conjunto" : "Novo conjunto"} erro={erro} aGravar={aGravar} fechar={() => setF(null)}
          acaoExtra={f.id ? <Button type="button" variant="ghost" className={cn(BOTAO, aApagar && "text-destructive")} onClick={() => (aApagar ? void dizer(apagarModelo("hr_kits_equipamento", f.id as string), "Conjunto apagado").then((bem) => bem && setF(null)) : setAApagar(true))}>{aApagar ? "Apagar mesmo" : "Apagar"}</Button> : undefined}
          aoSubmeter={async () => {
            const itens = f.itens.map((i) => ({ ...i, descricao: i.descricao.trim() })).filter((i) => i.descricao);
            if (f.nome.trim().length < 2) return setErro("Dê um nome ao conjunto.");
            if (itens.length === 0) return setErro("Junte pelo menos uma coisa.");
            const linha = { nome: f.nome.trim(), cargo_ids: f.cargo_ids, itens, documentos: f.documentos };
            setAGravar(true);
            const g = f.id ? await mudar("hr_kits_equipamento", f.id, linha) : await criar("hr_kits_equipamento", linha);
            setAGravar(false);
            if (g.erro) setErro(g.erro);
            else setF(null);
          }}>
          <Campo id="kit-n" rotulo="Nome"><Input id="kit-n" maxLength={120} className={ENTRADA_CAMPO} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
          <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">O que leva</legend>
            {f.itens.map((i, n) => (
              <div key={n} className="flex flex-wrap items-center gap-2">
                <select aria-label="Tipo" className={cn(ESCOLHA, "w-40")} value={i.tipo} onChange={(e) => porItem(n, { tipo: e.target.value })}>{TIPOS_EQUIPAMENTO.map((t) => <option key={t} value={t}>{NOMES_EQUIPAMENTO[t] ?? t}</option>)}</select>
                <Input aria-label="Descrição" maxLength={120} className={cn(ENTRADA_CAMPO, "min-w-0 flex-1 basis-40")} value={i.descricao} onChange={(e) => porItem(n, { descricao: e.target.value })} />
                <button type="button" aria-label={`Retirar ${i.descricao || "esta linha"}`} className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:text-destructive" onClick={() => setF({ ...f, itens: f.itens.filter((_, j) => j !== n) })}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </div>
            ))}
            <Button type="button" variant="ghost" className={BOTAO} onClick={() => setF({ ...f, itens: [...f.itens, { tipo: "fardamento", descricao: "" }] })}><Plus className="h-4 w-4" aria-hidden="true" />Outra coisa</Button>
          </fieldset>
          <fieldset><legend className="mb-1 text-sm font-semibold">Quem o recebe</legend>
            {cargos.filter((c) => c.activo).length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há cargos.</p> : null}
            <ul className="max-h-56 overflow-y-auto">{cargos.filter((c) => c.activo || f.cargo_ids.includes(c.id)).map((c) => <li key={c.id} className="flex min-h-11 items-center gap-3"><Visto feito={f.cargo_ids.includes(c.id)} rotulo={c.nome} onClick={() => setF({ ...f, cargo_ids: f.cargo_ids.includes(c.id) ? f.cargo_ids.filter((x) => x !== c.id) : [...f.cargo_ids, c.id] })} />{c.nome}</li>)}</ul>
          </fieldset>
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}

function ListasDePassos() {
  const [processo, setProcesso] = useState<Processo>("admissao");
  const base = useLeitura<Omit<Modelo, "id" | "ativo">>(["tarefas-base"], async () => { const { data, error } = await hrRpc("hr_tarefas_base", {}); if (error) throw error; return (data ?? []) as Omit<Modelo, "id" | "ativo">[]; });
  const meus = useDaEmpresa<Modelo>("hr_tarefas_modelos", "id, processo, chave, titulo, ajuda, dias, ordem, ativo");
  const { criar, mudar } = useAcoesRh();
  const [f, setF] = useState<{ id?: string; chave: string; titulo: string; dias: string; antes: boolean; ordem: number; ajuda: string | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  // O que a empresa mudou ganha à lista de base, passo a passo.
  const linhas = [
    ...base.dados.filter((b) => b.processo === processo).map((b): Omit<Modelo, "id"> & { id?: string } => meus.dados.find((m) => m.processo === processo && m.chave === b.chave) ?? { ...b, ativo: true }),
    ...meus.dados.filter((m) => m.processo === processo && !base.dados.some((b) => b.processo === processo && b.chave === m.chave)),
  ].sort((a, b) => a.dias - b.dias || a.ordem - b.ordem);
  const guardar = (l: Omit<Modelo, "id"> & { id?: string }) => {
    const linha = { processo: l.processo, chave: l.chave, titulo: l.titulo, ajuda: l.ajuda, dias: l.dias, ordem: l.ordem, ativo: l.ativo };
    return l.id ? mudar("hr_tarefas_modelos", l.id, linha) : criar("hr_tarefas_modelos", linha);
  };
  const estado = base.estado !== "pronto" ? base.estado : meus.estado;
  return (
    <Seccao titulo="Listas de passos" texto="Aparecem sozinhas quando alguém entra ou sai. As mudanças valem para as próximas pessoas." acoes={estado === "pronto" ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setF({ chave: crypto.randomUUID(), titulo: "", dias: "0", antes: processo === "admissao", ordem: 999, ajuda: null }); }}><Plus className="h-4 w-4" aria-hidden="true" />Passo</Button> : undefined}>
      <Pastilhas rotulo="Que lista" valor={processo} opcoes={PROCESSOS} aoMudar={setProcesso} />
      <AvisoDeLeitura estado={estado} reler={() => { base.reler(); meus.reler(); }} />
      {estado === "pronto" ? <ul className="divide-y divide-border/50">{linhas.map((l) => (
        <li key={l.chave} className="flex min-h-14 flex-wrap items-center gap-3 py-2">
          <Visto feito={l.ativo} rotulo={`Usar «${l.titulo}»`} disabled={aGravar} onClick={async () => { setAGravar(true); await dizer(guardar({ ...l, ativo: !l.ativo }), l.ativo ? "Este passo deixa de aparecer" : "Este passo volta a aparecer"); setAGravar(false); }} />
          <div className={cn("min-w-0 flex-1 basis-44", !l.ativo && "text-muted-foreground line-through")}><p className="font-medium">{l.titulo}</p><p className="text-sm text-muted-foreground">{quando(l.dias)} {processo === "saida" ? "do último dia" : "da entrada"}</p></div>
          <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setF({ id: l.id, chave: l.chave, titulo: l.titulo, dias: String(Math.abs(l.dias)), antes: l.dias < 0, ordem: l.ordem, ajuda: l.ajuda }); }}>Mudar</Button>
        </li>
      ))}</ul> : null}
      {f ? (
        <JanelaForm titulo="Passo da lista" descricao={PROCESSOS.find((p) => p.id === processo)?.nome} erro={erro} aGravar={aGravar} fechar={() => setF(null)}
          aoSubmeter={async () => {
            const dias = numero(f.dias);
            if (f.titulo.trim().length < 2) return setErro("Escreva o passo.");
            if (dias === null || !Number.isInteger(dias) || dias > (f.antes ? 120 : 365)) return setErro(`Escreva os dias, até ${f.antes ? 120 : 365}.`);
            setAGravar(true);
            const g = await guardar({ id: f.id, processo, chave: f.chave, titulo: f.titulo.trim(), ajuda: f.ajuda, dias: f.antes ? -dias : dias, ordem: f.ordem, ativo: true });
            setAGravar(false);
            if (g.erro) setErro(g.erro);
            else setF(null);
          }}>
          <Campo id="ps-t" rotulo="O que é preciso fazer"><Input id="ps-t" maxLength={200} className={ENTRADA_CAMPO} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></Campo>
          <Campo id="ps-d" rotulo="Quantos dias"><Input id="ps-d" inputMode="numeric" className={ENTRADA_CAMPO} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>
          <Pastilhas rotulo="Antes ou depois" valor={f.antes ? "antes" : "depois"} opcoes={[{ id: "antes", nome: "Antes" }, { id: "depois", nome: "Depois" }]} aoMudar={(v) => setF({ ...f, antes: v === "antes" })} />
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}
