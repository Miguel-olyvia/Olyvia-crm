// Fornecedores e subcontratados (23/12/2026): as empresas de fora que trabalham para a BMG Services, o que fazem e as pessoas que
// mandam. Cada uma tem um portal próprio; aqui dá-se a ligação e aceita-se o que propõem. Um técnico aceite atribui-se como os da casa.
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronRight, Eye, Handshake, Link2, Pencil, Plus, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  useApagarFornecedor, useCriarLigacaoParceiro, useDecidirServico, useDecidirTecnico, useDesligarParceiro, useFornecedores, useGravarFornecedor, useGravarServico, useJuntarTecnico, useRetirarTecnico,
  useTirarServico, type DadosFornecedor, type Fornecedores,
} from "@/hooks/bms/useFornecedoresBms";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, Chip, ChipServico, ErroLeitura, Etiqueta, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { PartilharLigacao } from "../portal/LigacaoDoPortal";
import { diaLisboa, normalizar } from "../tarefas/regrasTarefas";
import { JanelaMotivo, JanelaServico, JanelaTecnico, LinhaServico, LinhaTecnico, useGravarJanela } from "./pecasFornecedor";
import { PortalVistoPelaEquipa } from "./PortalVistoPelaEquipa";
import { TIPOS_FORNECEDOR, ligacaoDoParceiro, ordenarTecnicos, textoParaFornecedor, textoParaTecnico, type Fornecedor, type LigacaoFornecedor, type ServicoFornecedor, type TecnicoFornecedor } from "./regrasFornecedores";

const NOME_ESPERA = { por_aprovar: "Por decidir", aprovado: "Ativo" } as const;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
type Janela =
  | { que: "fornecedor"; f: Fornecedor | null } | { que: "ligacao"; f: Fornecedor; t: TecnicoFornecedor | null } | { que: "servico"; f: Fornecedor; s: ServicoFornecedor | null } | { que: "tecnico"; f: Fornecedor; t: TecnicoFornecedor | null }
  | { que: "nao"; t?: TecnicoFornecedor; s?: ServicoFornecedor } | { que: "retirar"; t: TecnicoFornecedor };

export function PaginaFornecedores() {
  const navegar = useNavigate(), { ehMae, pronto } = useEscopoBms(), q = useFornecedores({ refazerMs: 60_000 }), [params, setParams] = useSearchParams(), [janela, setJanela] = useState<Janela | null>(null);
  const aberto = q.data?.fornecedores.find((f) => f.id === params.get("f")) ?? null;
  const abrir = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set("f", id); else p.delete("f"); setParams(p); };
  if (!pronto) return <Carregando />;
  if (aberto && params.get("ver") === "portal") return <PortalVistoPelaEquipa key={aberto.id} f={aberto} doOverview={params.get("de") === "overview"} voltar={() => { if (params.get("de") === "overview") return navegar("/bmg/overview?v=fornecedores"); const p = new URLSearchParams(params); p.delete("ver"); setParams(p); }} />;
  if (!ehMae) return <Vazio titulo="Os fornecedores estão na BMG Services" texto="Muda para a BMG Services para os ver." />;
  return (
    <div className="space-y-6">
      {q.isLoading ? <Carregando /> : q.error || !q.data ? <ErroLeitura erro={q.error} /> : q.data.semSql ? <Vazio titulo="Falta ligar os fornecedores" texto="Esta base ainda não os tem. Falta correr o «BMG 14»." />
        : aberto ? <Ficha f={aberto} d={q.data} voltar={() => abrir(null)} abrir={setJanela} verPortal={() => { const p = new URLSearchParams(params); p.set("ver", "portal"); setParams(p); }} /> : <Lista d={q.data} escolher={abrir} abrir={setJanela} perdido={!!params.get("f")} />}
      {janela ? <Janelas j={janela} d={q.data} fechar={() => setJanela(null)} criado={abrir} /> : null}
    </div>
  );
}

function PorDecidir({ servicos, tecnicos, nomeDe, abrir }: { servicos: ServicoFornecedor[]; tecnicos: TecnicoFornecedor[]; nomeDe?: (id: string) => string; abrir: (j: Janela) => void }) {
  const servico = useDecidirServico(), tecnico = useDecidirTecnico(), ocupado = servico.isPending || tecnico.isPending;
  if (!servicos.length && !tecnicos.length) return null;
  const botoes = (sim: () => void, nao: () => void, nome: string) => (
    <>
      <BotaoPrincipal type="button" disabled={ocupado} aria-label={`Aceitar ${nome}`} onClick={sim}><Check className="h-4 w-4" aria-hidden="true" />Aceitar</BotaoPrincipal>
      <BotaoLigeiro type="button" disabled={ocupado} aria-label={`Não aceitar ${nome}`} onClick={nao}><X className="h-4 w-4" aria-hidden="true" />Não aceitar</BotaoLigeiro>
    </>
  );
  return (
    <section aria-labelledby="por-decidir" className="space-y-2">
      <h2 id="por-decidir" className="px-1 text-lg font-semibold">À espera da tua decisão</h2>
      <ul className={cn(CARTAO, "bms-entra divide-y divide-border/50 overflow-hidden")}>
        {tecnicos.map((t) => <LinhaTecnico key={t.id} tecnico={t} nomes={NOME_ESPERA} detalhe={nomeDe?.(t.fornecedor_id!)}>{botoes(() => tecnico.mutate({ id: t.id, nome: t.nome, aceitar: true, motivo: null }), () => abrir({ que: "nao", t }), t.nome)}</LinhaTecnico>)}
        {servicos.map((s) => <LinhaServico key={s.id} servico={s} nomeEstado={nomeDe?.(s.fornecedor_id!) ?? "Por decidir"}>{botoes(() => servico.mutate({ id: s.id, visto: s.updated_at, aceitar: true, motivo: null }), () => abrir({ que: "nao", s }), s.nome)}</LinhaServico>)}
      </ul>
    </section>
  );
}

function Lista({ d, escolher, abrir, perdido }: { d: Fornecedores; escolher: (id: string) => void; abrir: (j: Janela) => void; perdido: boolean }) {
  const [procura, setProcura] = useState(""), termo = normalizar(procura.trim()), nome = useMemo(() => new Map(d.fornecedores.map((f) => [f.id, f.nome])), [d.fornecedores]);
  const doF = (id: string) => ({ servicos: d.servicos.filter((s) => s.fornecedor_id === id), tecnicos: d.tecnicos.filter((t) => t.fornecedor_id === id) });
  const visiveis = d.fornecedores.filter((f) => !termo || normalizar([f.nome, f.zona, ...doF(f.id).servicos.map((s) => s.nome), ...doF(f.id).tecnicos.map((t) => t.nome)].filter(Boolean).join(" ")).includes(termo));
  const novo = <BotaoPrincipal onClick={() => abrir({ que: "fornecedor", f: null })}><Plus className="h-5 w-5" aria-hidden="true" />Novo fornecedor</BotaoPrincipal>;
  return (
    <>
      <Cabecalho titulo="Fornecedores" descricao="As empresas de fora que trabalham connosco. Cada uma gere os seus serviços e técnicos no próprio portal." acoes={d.fornecedores.length ? novo : undefined} />
      {perdido ? <p role="status" className="text-sm text-muted-foreground">Esse fornecedor já não existe.</p> : null}
      <PorDecidir servicos={d.servicos.filter((s) => s.estado === "proposto")} tecnicos={d.tecnicos.filter((t) => t.estado === "por_aprovar")} nomeDe={(id) => nome.get(id) ?? ""} abrir={abrir} />
      {d.fornecedores.length > 6 ? (
        <div className="relative sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={procura} onChange={(e) => setProcura(e.target.value)} aria-label="Procurar" placeholder="Nome, serviço ou zona" className="h-11 rounded-full border-0 bg-card pl-10 shadow-cartao" />
        </div>
      ) : null}
      {d.fornecedores.length === 0 ? <Vazio titulo="Ainda não há fornecedores" texto="Junta o primeiro e envia-lhe o portal: é lá que indica os serviços e os técnicos." acao={novo} />
        : visiveis.length === 0 ? <Vazio titulo="Nenhum fornecedor com essas palavras" /> : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visiveis.map((f, i) => {
              const x = doF(f.id), areas = [...new Set([...x.servicos.filter((s) => s.estado === "aceite").map((s) => s.servico), ...x.tecnicos.filter((t) => t.estado === "aprovado").map((t) => t.servico)])], ativos = x.tecnicos.filter((t) => t.estado === "aprovado").length;
              return (
                <li key={f.id} style={ordem(i)} className="bms-entra min-w-0">
                  <button type="button" onClick={() => escolher(f.id)} className={cn(CARTAO, "bms-mola bms-levanta flex h-full w-full flex-col gap-3 p-5 text-left")}>
                    <span className="flex w-full items-start gap-3">
                      <span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM.azul)}><Handshake className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1"><span className="block break-words text-lg font-bold leading-snug">{f.nome}</span><span className="block text-sm text-muted-foreground">{[TIPOS_FORNECEDOR.find((t) => t.id === f.tipo)?.nome, f.zona].filter(Boolean).join(" · ")}</span></span>
                      <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </span>
                    {areas.length ? <span className="flex flex-wrap gap-1.5">{areas.map((a) => <ChipServico key={a} servico={a} />)}</span> : null}
                    <span className="mt-auto text-sm text-muted-foreground">{[ativos ? plural(ativos, "técnico ativo", "técnicos ativos") : "Sem técnicos ativos", d.ligacoes.some((l) => l.fornecedor_id === f.id && !l.tecnico_id) ? null : "Sem portal"].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </>
  );
}

function Ficha({ f, d, voltar, abrir, verPortal }: { f: Fornecedor; d: Fornecedores; voltar: () => void; abrir: (j: Janela) => void; verPortal: () => void }) {
  const servicos = d.servicos.filter((s) => s.fornecedor_id === f.id), tecnicos = ordenarTecnicos(d.tecnicos.filter((t) => t.fornecedor_id === f.id)), portal = d.ligacoes.find((l) => l.fornecedor_id === f.id && !l.tecnico_id) ?? null;
  const certos = servicos.filter((s) => s.estado !== "proposto"), decididos = tecnicos.filter((t) => t.estado !== "por_aprovar");
  const contactos = [f.contacto_nome, f.telefone, f.email, f.nif ? `NIF ${f.nif}` : null].filter(Boolean);
  return (
    <>
      <button type="button" onClick={voltar} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Todos os fornecedores</button>
      <Cabecalho etiqueta={[TIPOS_FORNECEDOR.find((t) => t.id === f.tipo)?.nome, f.zona].filter(Boolean).join(" · ")} titulo={f.nome} descricao={contactos.length ? contactos.join(" · ") : "Ainda sem contactos."}
        acoes={<BotaoSecundario onClick={() => abrir({ que: "fornecedor", f })}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</BotaoSecundario>} />
      {f.notas ? <p className="max-w-2xl whitespace-pre-wrap break-words text-[15px]">{f.notas}</p> : null}
      <section aria-label="Portal do fornecedor" className={cn(CARTAO, "bms-entra flex flex-col gap-4 p-5 sm:flex-row sm:items-center")}>
        <span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[portal ? "ok" : "aviso"])}><Link2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><h2 className="font-bold">Portal do fornecedor</h2><p className="text-sm text-muted-foreground">{frasePortal(portal)}</p></div>
        <BotaoLigeiro type="button" onClick={verPortal}><Eye className="h-4 w-4" aria-hidden="true" />Ver como ele vê</BotaoLigeiro>
        {portal ? <BotaoSecundario onClick={() => abrir({ que: "ligacao", f, t: null })}>Ligação</BotaoSecundario> : <BotaoPrincipal onClick={() => abrir({ que: "ligacao", f, t: null })}>Dar o portal</BotaoPrincipal>}
      </section>
      <PorDecidir servicos={servicos.filter((s) => s.estado === "proposto")} tecnicos={tecnicos.filter((t) => t.estado === "por_aprovar")} abrir={abrir} />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <Bloco titulo="Técnicos" botao="Juntar técnico" aoJuntar={() => abrir({ que: "tecnico", f, t: null })} vazio={decididos.length ? null : "Ainda não há técnicos aceites."}>
          {decididos.map((t) => (
            <LinhaTecnico key={t.id} tecnico={t} nomes={NOME_ESPERA} detalhe={t.estado === "aprovado" ? (t.ligacao ? (t.ligacao.ultima_visita_em ? `Abriu a agenda a ${dataPorExtenso(diaLisboa(t.ligacao.ultima_visita_em))}` : "Tem a ligação e ainda não a abriu") : "Ainda não tem a ligação para a agenda") : null}>
              {t.estado === "aprovado" ? <BotaoSecundario type="button" aria-label={`Ligação de ${t.nome}`} onClick={() => abrir({ que: "ligacao", f, t })}><Link2 className="h-4 w-4" aria-hidden="true" />Agenda</BotaoSecundario> : null}
              <BotaoLigeiro type="button" aria-label={`${t.estado === "aprovado" ? "Editar" : "Voltar a propor"} ${t.nome}`} onClick={() => abrir({ que: "tecnico", f, t })}>{t.estado === "aprovado" ? "Editar" : "Voltar a propor"}</BotaoLigeiro>
              {t.estado === "aprovado" ? <BotaoLigeiro type="button" aria-label={`Retirar ${t.nome}`} onClick={() => abrir({ que: "retirar", t })}>Retirar</BotaoLigeiro> : null}
            </LinhaTecnico>
          ))}
        </Bloco>
        <Bloco titulo="Serviços e preços" botao="Juntar serviço" aoJuntar={() => abrir({ que: "servico", f, s: null })} vazio={certos.length ? null : "Ainda não há serviços aceites."}>
          {certos.map((s) => <LinhaServico key={s.id} servico={s}><BotaoLigeiro type="button" aria-label={`Editar ${s.nome}`} onClick={() => abrir({ que: "servico", f, s })}>Editar</BotaoLigeiro></LinhaServico>)}
        </Bloco>
      </div>
    </>
  );
}
const frasePortal = (l: LigacaoFornecedor | null) => (!l ? "Ainda não tem ligação. Sem ela, é a equipa que junta tudo à mão." : l.ultima_visita_em ? `Entrou pela última vez a ${dataPorExtenso(diaLisboa(l.ultima_visita_em))}.` : `Tem ligação desde ${dataPorExtenso(diaLisboa(l.created_at))} e ainda não entrou.`);

function Bloco({ titulo, botao, aoJuntar, vazio, children }: { titulo: string; botao: string; aoJuntar: () => void; vazio: string | null; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1"><h2 className="text-lg font-semibold">{titulo}</h2><BotaoLigeiro type="button" onClick={aoJuntar}><Plus className="h-4 w-4" aria-hidden="true" />{botao}</BotaoLigeiro></div>
      {vazio ? <p className={cn(CARTAO, "p-5 text-sm text-muted-foreground")}>{vazio}</p> : <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>{children}</ul>}
    </section>
  );
}

function Janelas({ j, d, fechar, criado }: { j: Janela; d: Fornecedores | undefined; fechar: () => void; criado: (id: string) => void }) {
  const servico = useGravarServico(), tirar = useTirarServico(), tecnico = useJuntarTecnico(), decidirT = useDecidirTecnico(), decidirS = useDecidirServico(), retirar = useRetirarTecnico();
  switch (j.que) {
    case "fornecedor": return <JanelaFornecedor f={j.f} fechar={fechar} criado={criado} />;
    case "ligacao": return <JanelaLigacao f={j.f} t={j.t} viva={d?.ligacoes.find((l) => l.fornecedor_id === j.f.id && l.tecnico_id === (j.t?.id ?? null)) ?? null} fechar={fechar} />;
    case "servico": return (
      <JanelaServico servico={j.s} fechar={fechar} gravar={(form) => servico.mutateAsync({ id: j.s?.id ?? null, fornecedor: j.f.id, form })}
        acaoExtra={j.s ? <BotaoLigeiro type="button" className="text-destructive" disabled={tirar.isPending} onClick={() => void tirar.mutateAsync(j.s!.id).then(fechar, () => undefined)}>Retirar</BotaoLigeiro> : undefined} />
    );
    case "tecnico": return <JanelaTecnico tecnico={j.t} nota="Fica por decidir: aceita-o a seguir para poder receber serviços." fechar={fechar} gravar={(form) => tecnico.mutateAsync({ id: j.t?.id ?? null, fornecedor: j.f.id, form })} />;
    case "nao": return (
      <JanelaMotivo titulo={`Não aceitar ${j.t?.nome ?? j.s?.nome}`} descricao="O fornecedor vê o motivo no portal." botao="Não aceitar" exemplo={j.t ? "Por exemplo: falta o certificado" : "Por exemplo: preço acima do combinado"} fechar={fechar}
        gravar={(motivo) => (j.t ? decidirT.mutateAsync({ id: j.t.id, nome: j.t.nome, aceitar: false, motivo }) : decidirS.mutateAsync({ id: j.s!.id, visto: j.s!.updated_at, aceitar: false, motivo }))} />
    );
    case "retirar": return <JanelaMotivo titulo={`Retirar ${j.t.nome}`} descricao="Deixa de receber serviços e a agenda dele deixa de abrir. O que tinha marcado fica sem técnico. O fornecedor vê o motivo." botao="Retirar" obrigatorio={false} fechar={fechar} gravar={(motivo) => retirar.mutateAsync({ id: j.t.id, motivo: motivo || null })} />;
  }
}

function JanelaFornecedor({ f, fechar, criado }: { f: Fornecedor | null; fechar: () => void; criado: (id: string) => void }) {
  const [v, setV] = useState({ nome: f?.nome ?? "", tipo: f?.tipo ?? "fornecedor", nif: f?.nif ?? "", contacto_nome: f?.contacto_nome ?? "", email: f?.email ?? "", telefone: f?.telefone ?? "", zona: f?.zona ?? "", notas: f?.notas ?? "" } as Record<keyof DadosFornecedor, string>);
  const gravarF = useGravarFornecedor(), apagar = useApagarFornecedor(), { erro, aGravar, gravar } = useGravarJanela(fechar), [certo, setCerto] = useState(false);
  const linha = (k: keyof DadosFornecedor, rotulo: string, x: React.ComponentProps<typeof Input> = {}) => <Campo id={`f-${k}`} rotulo={rotulo}><Input id={`f-${k}`} value={v[k]} maxLength={200} onChange={(e) => setV((a) => ({ ...a, [k]: e.target.value }))} className="h-11" {...x} /></Campo>;
  const nif = v.nif.replace(/\s/g, "").toUpperCase(), ou = (x: string) => x.trim() || null;
  const falta = !v.nome.trim() ? "Falta o nome da empresa." : nif && !/^[0-9A-Z]{5,15}$/.test(nif) ? "O NIF não está bem escrito." : null;
  return (
    <JanelaForm titulo={f ? "Editar fornecedor" : "Novo fornecedor"} descricao={f ? undefined : "Basta o nome. O resto pode o fornecedor completar no portal dele."} erro={erro} aGravar={aGravar} fechar={fechar}
      aoSubmeter={() => gravar(falta, async () => { const id = await gravarF.mutateAsync({ id: f?.id ?? null, dados: { nome: v.nome.trim(), tipo: v.tipo as Fornecedor["tipo"], nif: ou(nif), contacto_nome: ou(v.contacto_nome), email: ou(v.email), telefone: ou(v.telefone), zona: ou(v.zona), notas: ou(v.notas) } }); if (!f) criado(id); })}
      acaoExtra={f ? certo ? <BotaoLigeiro type="button" className="text-destructive" disabled={apagar.isPending} onClick={() => void apagar.mutateAsync(f.id).then(fechar, () => setCerto(false))}>Apagar mesmo</BotaoLigeiro> : <BotaoLigeiro type="button" onClick={() => setCerto(true)}>Apagar</BotaoLigeiro> : undefined}>
      {linha("nome", "Nome da empresa")}
      <Pastilhas rotulo="Tipo" valor={v.tipo as Fornecedor["tipo"]} opcoes={TIPOS_FORNECEDOR} aoMudar={(tipo) => setV((a) => ({ ...a, tipo }))} />
      <div className="grid gap-5 sm:grid-cols-2">{linha("contacto_nome", "Com quem falar")}{linha("telefone", "Telefone", { type: "tel", maxLength: 40 })}{linha("email", "Email", { type: "email" })}{linha("zona", "Zona")}{linha("nif", "NIF", { maxLength: 20 })}</div>
      <Campo id="f-notas" rotulo="Notas da equipa" ajuda="O fornecedor não as vê."><Textarea id="f-notas" value={v.notas} maxLength={4000} rows={3} onChange={(e) => setV((a) => ({ ...a, notas: e.target.value }))} /></Campo>
    </JanelaForm>
  );
}

/** A ligação do fornecedor, ou a de um técnico dele. O código só se vê quando se cria. */
function JanelaLigacao({ f, t, viva, fechar }: { f: Fornecedor; t: TecnicoFornecedor | null; viva: LigacaoFornecedor | null; fechar: () => void }) {
  const criar = useCriarLigacaoParceiro(), desligar = useDesligarParceiro(), [url, setUrl] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), alvo = { fornecedor: f.id, tecnico: t?.id ?? null };
  const gerar = () => { setErro(null); criar.mutateAsync(alvo).then((c) => setUrl(ligacaoDoParceiro(window.location.origin, c)), (e) => setErro(mensagemErro(e))); };
  return (
    <JanelaForm etiqueta={f.nome} titulo={t ? `A agenda de ${t.nome}` : "O portal do fornecedor"} semGravar erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar}
      descricao={t ? "Os serviços marcados, a morada, o edifício em 3D e o check-in. Abre no telemóvel, sem conta." : "Os serviços que faz, os técnicos e a agenda. Abre no telemóvel, sem conta e sem palavra-passe."}>
      {url ? (
        <PartilharLigacao url={url} assunto={t ? "A sua agenda da BMG Services" : "O vosso portal da BMG Services"} texto={t ? textoParaTecnico(t.nome, url) : textoParaFornecedor(f.contacto_nome, url)} telefone={t ? t.telefone : f.telefone} email={t ? t.email : f.email}
          quem={t ? "Quem a tiver vê a agenda deste técnico e age em nome dele." : "Quem a tiver age em nome deste fornecedor."} />
      ) : (
        <div className={cn(CARTAO, "space-y-3 p-5")}>
          {viva ? <p className="text-sm">{t ? (viva.ultima_visita_em ? `Abriu a agenda pela última vez a ${dataPorExtenso(diaLisboa(viva.ultima_visita_em))}.` : "Ainda não a abriu.") : frasePortal(viva)} Por segurança, a ligação não volta a aparecer.</p> : null}
          <BotaoPrincipal type="button" className="w-full" disabled={criar.isPending} onClick={gerar}>{criar.isPending ? "A criar…" : viva ? "Criar uma ligação nova" : "Criar a ligação"}</BotaoPrincipal>
          {viva ? <p className="text-sm text-muted-foreground">Criar outra faz a antiga deixar de abrir.{t ? "" : " Desligar fecha também as agendas dos técnicos dele."}</p> : null}
          {viva ? <BotaoLigeiro type="button" className="w-full" disabled={desligar.isPending} onClick={() => void desligar.mutateAsync(alvo).then(fechar, () => undefined)}>Desligar</BotaoLigeiro> : null}
        </div>
      )}
    </JanelaForm>
  );
}
