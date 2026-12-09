// 9/12 (Rúben: «permitas importar um contrato e a planta e fotos e ele gera todo o plano de obra etc»). O ecrã «Importar obra», a partir dos
// Negócios: (1) juntar a proposta e o contrato, as plantas e as fotografias; (2) a Olyvia lê tudo (função importar-obra) e liga cada linha ao
// Catálogo pelo SKU; quem importa revê o cliente, as divisões, as linhas e os totais; (3) cria o negócio já aceite, com o contrato assinado,
// o orçamento repartido pelas divisões e o plano da obra por aprovar, e anexa os ficheiros. Nada vai ao cliente.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Camera, CheckCircle2, FileText, Loader2, Map as Planta, Search, Trash2, Upload, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { eur, nfmt } from "../motor";
import { lerDocumentosDaObra, lerFotosDaObra, produtosPorSku, type FicheiroObra } from "../real/importarObraReal";
import { ehImagem, ehPdf, ehPptx, type Papel } from "./ficheiros";
import { daBaseAoOrcamento, divisaoDaLinha, ligarLinhas, linhasIgnoradas, medDaDivisao, nomesDivisoes, obraParaMotor, skusDeProdutos, textoPagamento, totaisDasLinhas, type ServicoCat } from "./ligar";
import type { DivisaoLida, FotoLida, LeadParaObra, LinhaImportada, ObraImportada, ObraLida } from "./tipos";

/** 9/12: sem documentos (só fotografias, ou nada): a obra começa vazia e preenche-se no ecrã. */
const OBRA_VAZIA: ObraLida = { cliente: { nome: null, telefone: null, email: null, rua: null, codigo_postal: null, localidade: null }, referencias: null,
  divisoes: [], linhas: [], totais: {}, pagamento: [], resumo: "", avisos: [] };
const divisaoNova = (tipo: string, nome: string): DivisaoLida =>
  ({ nome, tipo, area_m2: null, pe_direito_m: null, pavimento_m2: null, revestimento_m2: null, escolhas: null, notas: null });

export interface PropsImportarObra {
  aberto: boolean;
  fechar: () => void;
  org: string | null;
  servicos: readonly ServicoCat[];
  /** Cria o negócio (a ação do motor), espera a gravação e anexa os ficheiros. Devolve o número e o que não ficou anexado. */
  criar: (m: ObraImportada, fs: FicheiroObra[], aoPasso: (t: string) => void) => Promise<{ id: number; falhas: string[]; avisos?: string[] } | null>;
  /** Abre o negócio criado (a gestão da obra, com o plano). */
  abrirObra: (id: number) => void;
  /** 9/12: as leads em aberto, sem proposta aceite, que podem receber a obra (o mesmo negócio, sem criar outro). */
  leads?: readonly LeadParaObra[];
}

const semAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** As leads que batem com o que se escreveu (nome, número, telefone ou email), até 8. */
export function procurarLeads(leads: readonly LeadParaObra[], q: string): LeadParaObra[] {
  const p = semAcentos(q.trim());
  if (!p) return leads.slice(0, 8);
  const dig = p.replace(/\D/g, "");
  return leads.filter((l) => semAcentos(l.nome).includes(p) || String(l.id) === p || semAcentos(l.email).includes(p)
    || (dig.length >= 3 && l.tel.replace(/\D/g, "").includes(dig))).slice(0, 8);
}

type Etapa = "ficheiros" | "rever" | "feito";
const CAIXA = "rounded-2xl border border-border bg-card p-4";
const ROTULO = "text-sm font-medium text-muted-foreground";

/** 9/12: os dados da lead valem para a pessoa (nome e contactos); a morada da obra vem dos ficheiros quando a trazem. Um nome diferente nos
 *  ficheiros fica nos avisos (pode ser o contrato de outra pessoa). */
export function comLead(o: ObraLida, l: LeadParaObra): ObraLida {
  const c = o.cliente;
  // «Paulo Peralta» na lead e «Paulo Manuel de Barros Peralta» no contrato é a mesma pessoa: basta que as palavras do nome mais curto estejam no outro
  const pal = (t: string) => semAcentos(t).split(/\s+/).filter((w) => w.length > 2);
  const [curto, longo] = [pal(c.nome ?? ""), pal(l.nome)].sort((a, b) => a.length - b.length);
  const outro = c.nome && curto.length && !curto.every((w) => longo.includes(w)) ? [`O nome nos ficheiros (${c.nome}) não é o da lead (${l.nome}). Confirme que é a mesma pessoa.`] : [];
  return { ...o, cliente: { nome: l.nome, telefone: l.tel || c.telefone, email: l.email || c.email, rua: c.rua || l.morada, codigo_postal: c.codigo_postal || l.cp, localidade: c.localidade || l.localidade },
    avisos: [...outro, ...(o.avisos ?? [])] };
}

function proximaSegunda(): string {
  const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

export function ImportarObra({ aberto, fechar, org, servicos, criar, abrirObra, leads = [] }: PropsImportarObra) {
  const [etapa, setEtapa] = useState<Etapa>("ficheiros");
  const [fs, setFs] = useState<FicheiroObra[]>([]);
  const [passo, setPasso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [obra, setObra] = useState<ObraLida | null>(null);
  const [linhas, setLinhas] = useState<LinhaImportada[]>([]);
  const [fotos, setFotos] = useState<FotoLida[]>([]);
  const [errosFotos, setErrosFotos] = useState<string[]>([]);
  const [semConsulta, setSemConsulta] = useState<string[]>([]);
  const [conferido, setConferido] = useState(false);
  const [inicio, setInicio] = useState(proximaSegunda());
  const [feito, setFeito] = useState<{ id: number; falhas: string[]; avisos?: string[] } | null>(null);
  // 9/12: a obra pode ir para uma lead que já existe (o mesmo negócio); senão cria-se o cliente e o negócio pelos ficheiros
  const [paraLead, setParaLead] = useState(false);
  const [lead, setLead] = useState<LeadParaObra | null>(null);
  const [procura, setProcura] = useState("");
  const achadas = useMemo(() => procurarLeads(leads, procura), [leads, procura]);
  const aCorrer = passo !== null;

  const repor = () => { setEtapa("ficheiros"); setFs([]); setObra(null); setLinhas([]); setFotos([]); setErrosFotos([]); setSemConsulta([]); setConferido(false); setErro(null); setPasso(null); setFeito(null); setInicio(proximaSegunda()); setParaLead(false); setLead(null); setProcura(""); };
  const sair = () => { if (aCorrer) return; fechar(); if (etapa === "feito") repor(); };

  const juntar = (lista: FileList | null, papel: Papel) => {
    if (!lista) return;
    const serve = (f: File) => (papel === "foto" ? ehImagem(f) : ehPdf(f) || ehPptx(f) || ehImagem(f));
    const novos = [...lista].filter(serve).map((f) => ({ f, papel }));
    const recusados = [...lista].filter((f) => !serve(f)).map((f) => f.name);
    setErro(recusados.length ? `Não ${recusados.length === 1 ? "entrou" : "entraram"}: ${recusados.join(", ")}. ${papel === "foto" ? "Nas fotografias, só imagens." : "Só PDF, PowerPoint (.pptx) ou imagem."}` : null);
    setFs((x) => [...x, ...novos.filter((n) => !x.some((y) => y.f.name === n.f.name && y.f.size === n.f.size && y.papel === n.papel))]);
  };

  const ler = async () => {
    if (!org) return;
    setErro(null);
    try {
      // sem documentos, não se chama o Gemini para eles: a obra começa vazia (uma casa de banho, que se muda no ecrã)
      const lida = fs.some((x) => x.papel !== "foto") ? (await lerDocumentosDaObra(org, fs, setPasso)).obra : { ...OBRA_VAZIA, divisoes: [divisaoNova("casa de banho", "Casa de banho")] };
      const o = lead ? comLead(lida, lead) : lida;
      const skus = skusDeProdutos(o, servicos);
      const pr = skus.length ? await produtosPorSku(org, skus, setPasso) : { produtos: new Map(), semConsulta: new Set<string>() };
      const fotosF = fs.filter((x) => x.papel === "foto").map((x) => x.f);
      const fl = fotosF.length ? await lerFotosDaObra(org, fotosF, nomesDivisoes(o), setPasso) : { fotos: [], erros: [] };
      setObra(o); setLinhas(ligarLinhas(o, servicos, pr.produtos, pr.semConsulta)); setFotos(fl.fotos); setErrosFotos(fl.erros);
      setSemConsulta([...pr.semConsulta]); setConferido(false);
      setEtapa("rever");
    } catch (e) {
      setErro((e as Error).message);
    } finally { setPasso(null); }
  };

  const divs = useMemo(() => (obra ? nomesDivisoes(obra) : []), [obra]);
  // sem o contrato assinado (só um PDF sem «proposta» no nome conta, como ao anexar): fica como venda direta aceite
  const semContrato = !fs.some((x) => x.papel === "contrato" && ehPdf(x.f) && !/propost/i.test(x.f.name));
  const m = useMemo(() => (obra ? { ...obraParaMotor(obra, linhas, { inicio, semContrato }), ...(lead ? { negocioId: lead.id } : {}) } : null), [obra, linhas, inicio, semContrato, lead]);
  const estimar = linhas.length === 0;
  const comPacote = (obra?.divisoes ?? []).some((d) => daBaseAoOrcamento(medDaDivisao(d)));
  const T = useMemo(() => totaisDasLinhas(linhas, m?.desconto ?? 0), [linhas, m?.desconto]);
  const doc = obra?.totais ?? {};
  const difTotal = doc.total_com_iva != null ? Math.round((T.total - doc.total_com_iva) * 100) / 100 : null;
  const ignoradas = useMemo(() => (obra ? linhasIgnoradas(obra) : []), [obra]);
  const comIvaDuvida = linhas.filter((l) => l.avisoIva);
  // o que pede uma confirmação antes de criar: o total não bate ou não há total para conferir, IVA por confirmar, linhas que não entram
  const precisaConferir = estimar ? ignoradas.length > 0
    : difTotal == null || Math.abs(difTotal) > 0.05 || comIvaDuvida.length > 0 || ignoradas.length > 0 || semConsulta.length > 0;
  const mudarDivisaoObra = (i: number, x: Partial<DivisaoLida>) =>
    setObra((o) => (o ? { ...o, divisoes: o.divisoes.map((d, k) => (k === i ? { ...d, ...x } : d)) } : o));

  const mudarCliente = (k: keyof ObraLida["cliente"], v: string) => setObra((o) => (o ? { ...o, cliente: { ...o.cliente, [k]: v } } : o));
  const mudarDivisao = (i: number, z: string) => setLinhas((L) => L.map((l) => (l.i === i ? { ...l, divisao: divisaoDaLinha(z, divs) } : l)));
  const fotosEnviadas = fs.filter((x) => x.papel === "foto");

  const confirmar = async () => {
    if (!m) return;
    setErro(null);
    try {
      const r = await criar(m, fs, setPasso);
      if (r) { setFeito(r); setEtapa("feito"); } else setErro("A obra não foi criada. Veja o aviso no canto do ecrã.");
    } catch (e) { setErro((e as Error).message); } finally { setPasso(null); }
  };

  const nServ = linhas.filter((l) => l.alvo.tipo === "servico").length, nProd = linhas.filter((l) => l.alvo.tipo === "produto").length;
  const livres = linhas.filter((l) => l.alvo.tipo === "livre");

  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v) sair(); }}>
      <DialogContent className="max-h-[94vh] w-[calc(100vw-1rem)] max-w-3xl overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        <DialogHeader className="space-y-1 text-left">
          <DialogTitle className="text-xl">Importar uma obra já vendida</DialogTitle>
          <DialogDescription>
            {etapa === "ficheiros" && "Junte o que tiver: a proposta, o contrato, as plantas, as fotografias. A Olyvia lê tudo e leva a obra direta à gestão da obra."}
            {etapa === "rever" && `Confira o que a Olyvia leu. Ao criar, o negócio fica ${semContrato ? "aceite como venda direta, sem contrato" : "aceite, com o contrato assinado"}, e o plano da obra por aprovar.`}
            {etapa === "feito" && "A obra está criada. O plano espera pela aprovação das Operações."}
          </DialogDescription>
        </DialogHeader>

        {etapa === "ficheiros" && (
          <div className="space-y-3">
            <section className={CAIXA} aria-labelledby="imp-para-quem">
              <h3 id="imp-para-quem" className="mb-3 text-base font-semibold">Para quem é a obra?</h3>
              <div className="grid gap-2 sm:grid-cols-2" role="group" aria-labelledby="imp-para-quem">
                <Button variant={paraLead ? "outline" : "default"} aria-pressed={!paraLead} className="min-h-[44px] justify-start whitespace-normal text-left"
                  onClick={() => { setParaLead(false); setLead(null); }} disabled={aCorrer}>Um cliente novo (o dos ficheiros)</Button>
                <Button variant={paraLead ? "default" : "outline"} aria-pressed={paraLead} className="min-h-[44px] justify-start whitespace-normal text-left"
                  onClick={() => setParaLead(true)} disabled={aCorrer || !leads.length}>Uma lead que já existe</Button>
              </div>
              {paraLead && lead && (
                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-3 rounded-xl bg-muted/50 p-3">
                  <UserRound className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium">{lead.nome} <span className="font-normal text-muted-foreground">· N.º {lead.id}</span></p>
                    <p className="break-words text-sm text-muted-foreground">{[lead.fase, lead.servico, lead.localidade].filter(Boolean).join(" · ")}</p>
                  </div>
                  <Button variant="outline" className="min-h-[44px]" onClick={() => setLead(null)} disabled={aCorrer}>Trocar</Button>
                </div>
              )}
              {paraLead && !lead && (
                <div className="mt-3 space-y-2">
                  <label className="relative block">
                    <span className="sr-only">Procurar a lead</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input type="search" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder="Nome, n.º, telefone ou email"
                      className="min-h-[44px] w-full min-w-0 rounded-lg border border-input bg-background pl-9 pr-3 text-[15px]" />
                  </label>
                  {achadas.length ? (
                    <ul className="divide-y divide-border rounded-xl border border-border" aria-label="Leads em aberto">
                      {achadas.map((l) => (
                        <li key={l.id}>
                          <button type="button" onClick={() => setLead(l)} className="flex min-h-[44px] w-full min-w-0 flex-col items-start px-3 py-2 text-left hover:bg-muted">
                            <span className="break-words font-medium">{l.nome} <span className="font-normal text-muted-foreground">· N.º {l.id}</span></span>
                            <span className="break-words text-sm text-muted-foreground">{[l.fase, l.servico, l.localidade].filter(Boolean).join(" · ")}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">Nenhuma lead em aberto com «{procura}».</p>}
                </div>
              )}
              {paraLead && <p className="mt-2 text-sm text-muted-foreground">A obra entra nesse negócio, com a mesma pessoa e o mesmo comercial. Só aparecem as que ainda não têm proposta aceite.</p>}
            </section>
            <Zona papel="contrato" titulo="Proposta e contrato" ajuda="A proposta em PDF (com as linhas e os preços) e o contrato assinado." icone={<FileText className="h-5 w-5" aria-hidden="true" />}
              aceita=".pdf,.pptx,image/*" fs={fs} juntar={juntar} tirar={(x) => setFs((L) => L.filter((y) => y !== x))} desligado={aCorrer} />
            <Zona papel="planta" titulo="Plantas" ajuda="Uma por divisão: PowerPoint, PDF ou imagem." icone={<Planta className="h-5 w-5" aria-hidden="true" />}
              aceita=".pdf,.pptx,image/*" fs={fs} juntar={juntar} tirar={(x) => setFs((L) => L.filter((y) => y !== x))} desligado={aCorrer} />
            <Zona papel="foto" titulo="Fotografias" ajuda="Do local, antes da obra. A Olyvia diz de que divisão é cada uma." icone={<Camera className="h-5 w-5" aria-hidden="true" />}
              aceita="image/*" fs={fs} juntar={juntar} tirar={(x) => setFs((L) => L.filter((y) => y !== x))} desligado={aCorrer} />
            {erro && <Erro>{erro}</Erro>}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button variant="outline" className="min-h-[44px]" onClick={sair} disabled={aCorrer}>Cancelar</Button>
              <Button className="min-h-[44px]" onClick={() => void ler()} disabled={aCorrer || !org || (paraLead && !lead)}>
                {aCorrer ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}
                {fs.length ? "Ler os ficheiros" : "Continuar sem ficheiros"}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {!fs.some((x) => x.papel === "contrato") ? "Sem a proposta, o orçamento estima-se pelas medidas de cada divisão, com os preços do Catálogo. " : ""}
              {semContrato ? "Sem o contrato assinado, o negócio fica como venda direta aceite e segue para a gestão da obra." : ""}
            </p>
            {passo && <p role="status" className="text-sm text-muted-foreground">{passo}</p>}
          </div>
        )}

        {etapa === "rever" && obra && m && (
          <div className="min-w-0 space-y-4">
            <section className={CAIXA} aria-labelledby="imp-cliente">
              <h3 id="imp-cliente" className="mb-3 text-base font-semibold">Cliente e morada da obra</h3>
              {lead && <p className="mb-3 text-sm text-muted-foreground">A obra entra no negócio N.º {lead.id} de {lead.nome}, que já existe. O nome fica o da ficha; a morada pode acertar-se aqui.</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo rotulo="Nome" valor={obra.cliente.nome ?? ""} mudar={(v) => mudarCliente("nome", v)} soLeitura={!!lead} />
                <Campo rotulo="Telefone" valor={obra.cliente.telefone ?? ""} mudar={(v) => mudarCliente("telefone", v)} tipo="tel" />
                <Campo rotulo="Email" valor={obra.cliente.email ?? ""} mudar={(v) => mudarCliente("email", v)} tipo="email" />
                <Campo rotulo="Morada" valor={obra.cliente.rua ?? ""} mudar={(v) => mudarCliente("rua", v)} />
                <Campo rotulo="Código postal" valor={obra.cliente.codigo_postal ?? ""} mudar={(v) => mudarCliente("codigo_postal", v)} />
                <Campo rotulo="Localidade" valor={obra.cliente.localidade ?? ""} mudar={(v) => mudarCliente("localidade", v)} />
              </div>
              {m.refs.length > 0 && <p className="mt-3 text-sm text-muted-foreground">Referências: {m.refs.join(" · ")}</p>}
            </section>

            {estimar ? (
              <section className={CAIXA} aria-labelledby="imp-divs">
                <h3 id="imp-divs" className="text-base font-semibold">Divisões e medidas</h3>
                <p className="mb-3 text-sm text-muted-foreground">Sem as linhas da proposta, o orçamento faz-se por estas medidas, com os preços do Catálogo (como depois de uma visita). Em branco, vale a medida típica.</p>
                <ul className="space-y-3">
                  {obra.divisoes.map((d, k) => {
                    const e = medDaDivisao(d);
                    return (
                      <li key={k} className="rounded-xl bg-muted/50 p-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Campo rotulo="Nome" valor={d.nome} mudar={(v) => mudarDivisaoObra(k, { nome: v })} />
                          <label className="flex min-w-0 flex-col gap-1">
                            <span className={ROTULO}>Tipo</span>
                            <select className="min-h-[44px] rounded-lg border border-input bg-background px-2 text-[15px]" value={d.tipo} onChange={(ev) => mudarDivisaoObra(k, { tipo: ev.target.value })}>
                              <option value="casa de banho">Casa de banho</option><option value="cozinha">Cozinha</option><option value="pavimento">Pavimento (só o chão)</option><option value="outra">Outra (sem orçamento)</option>
                            </select>
                          </label>
                          <Campo rotulo={`Pavimento (m²)${e.lid ? ` · típico ${nfmt(e.med.pav)}` : e.pavimento ? " · obrigatório" : ""}`} tipo="number" valor={d.pavimento_m2 != null ? String(d.pavimento_m2) : ""}
                            mudar={(v) => mudarDivisaoObra(k, { pavimento_m2: v === "" ? null : Number(v.replace(",", ".")) })} />
                          {!e.pavimento && (
                            <Campo rotulo={`Paredes a revestir (m²)${e.lid ? ` · típico ${nfmt(e.med.par)}` : ""}`} tipo="number" valor={d.revestimento_m2 != null ? String(d.revestimento_m2) : ""}
                              mudar={(v) => mudarDivisaoObra(k, { revestimento_m2: v === "" ? null : Number(v.replace(",", ".")) })} />
                          )}
                        </div>
                        {obra.divisoes.length > 1 && (
                          <Button variant="ghost" className="mt-2 min-h-[44px]" onClick={() => setObra((o) => (o ? { ...o, divisoes: o.divisoes.filter((_, j) => j !== k) } : o))}>
                            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />Tirar esta divisão
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <Button variant="outline" className="mt-3 min-h-[44px]" onClick={() => setObra((o) => (o ? { ...o, divisoes: [...o.divisoes, divisaoNova("casa de banho", `Casa de banho ${o.divisoes.length + 1}`)] } : o))}>
                  Juntar uma divisão
                </Button>
                {!comPacote && <Erro>Junte pelo menos uma casa de banho, uma cozinha ou um pavimento com os m²: é por elas que se estima o orçamento.</Erro>}
              </section>
            ) : (
            <section className={CAIXA} aria-labelledby="imp-divs">
              <h3 id="imp-divs" className="mb-2 text-base font-semibold">{divs.length === 1 ? "1 divisão" : `${divs.length} divisões`}</h3>
              <ul className="space-y-2">
                {m.divisoes.map((d) => {
                  const nL = linhas.filter((l) => l.divisao === d.nome).length, nF = fotos.filter((f) => f.divisao === d.nome).length;
                  const medidas = [d.area_m2 ? `${nfmt(d.area_m2)} m²` : "", d.pe_direito_m ? `pé direito ${nfmt(d.pe_direito_m)} m` : "", d.pavimento_m2 ? `pavimento ${nfmt(d.pavimento_m2)} m²` : "", d.revestimento_m2 ? `revestimento ${nfmt(d.revestimento_m2)} m²` : ""].filter(Boolean);
                  return (
                    <li key={d.nome} className="rounded-xl bg-muted/50 px-3 py-2">
                      <p className="font-medium">{d.nome} <span className="font-normal text-muted-foreground">· {nL} {nL === 1 ? "linha" : "linhas"}{nF ? ` · ${nF} ${nF === 1 ? "fotografia" : "fotografias"}` : ""}</span></p>
                      {medidas.length > 0 && <p className="text-sm text-muted-foreground">{medidas.join(" · ")}</p>}
                      {d.escolhas && <p className="text-sm text-muted-foreground break-words">{d.escolhas}</p>}
                    </li>
                  );
                })}
              </ul>
            </section>
            )}

            {!estimar && (<>
            <section className={CAIXA} aria-labelledby="imp-linhas">
              <h3 id="imp-linhas" className="text-base font-semibold">{linhas.length} linhas do contrato</h3>
              <p className="mb-3 text-sm text-muted-foreground">
                {nServ} {nServ === 1 ? "serviço" : "serviços"} (dão as tarefas do plano) · {nProd} {nProd === 1 ? "produto" : "produtos"} (vão à encomenda) · {livres.length} {livres.length === 1 ? "linha livre" : "linhas livres"}
              </p>
              <ul className="divide-y divide-border">
                {linhas.map((l) => (
                  <li key={l.i} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[15px]">
                        <Etiqueta tipo={l.alvo.tipo} />{" "}{l.alvo.tipo === "servico" ? l.alvo.n : l.alvo.tipo === "produto" ? l.alvo.produto.n : l.d}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {l.sku ? `${l.sku} · ` : ""}{nfmt(l.q)} {l.un} × {eur(l.pu)} € · IVA {l.iva}%{l.porque ? ` · ${l.porque}` : ""}
                      </p>
                      {l.avisoIva && <p className="text-sm font-medium text-warning-foreground">{l.avisoIva}</p>}
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      {divs.length > 1 && (
                        <label className="min-w-0">
                          <span className="sr-only">Divisão de {l.d}</span>
                          <select className="min-h-[44px] max-w-[11rem] rounded-lg border border-input bg-background px-2 text-sm" value={l.divisao ?? ""} onChange={(e) => mudarDivisao(l.i, e.target.value)}>
                            {divs.map((z) => <option key={z} value={z}>{z}</option>)}
                          </select>
                        </label>
                      )}
                      <span className="shrink-0 tabular-nums font-medium">{eur(l.q * l.pu)} €</span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className={CAIXA} aria-labelledby="imp-totais">
              <h3 id="imp-totais" className="mb-2 text-base font-semibold">Totais</h3>
              <dl className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-[15px]">
                <dt className={ROTULO}></dt><dd className={cn(ROTULO, "text-right")}>Olyvia</dd><dd className={cn(ROTULO, "text-right")}>Proposta</dd>
                <dt>Subtotal sem IVA</dt><dd className="text-right tabular-nums">{eur(T.subtotal)} €</dd><dd className="text-right tabular-nums">{doc.subtotal_sem_iva != null ? `${eur(doc.subtotal_sem_iva)} €` : "—"}</dd>
                <dt>Desconto</dt><dd className="text-right tabular-nums">{nfmt(m.desconto)}%</dd><dd className="text-right tabular-nums">{doc.desconto_valor ? `${eur(Math.abs(doc.desconto_valor))} €` : doc.desconto_pct ? `${nfmt(doc.desconto_pct)}%` : "—"}</dd>
                <dt>Total com IVA</dt><dd className="text-right font-semibold tabular-nums">{eur(T.total)} €</dd><dd className="text-right font-semibold tabular-nums">{doc.total_com_iva != null ? `${eur(doc.total_com_iva)} €` : "—"}</dd>
              </dl>
              {difTotal == null
                ? <Erro>A Olyvia não encontrou o total na proposta: não há com que conferir. Confira as linhas antes de criar.</Erro>
                : Math.abs(difTotal) <= 0.05
                ? <p className="mt-2 flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />O total bate com a proposta.</p>
                : <Erro>O total da Olyvia difere {eur(Math.abs(difTotal))} € da proposta. Confira as linhas antes de criar.</Erro>}
              {obra.pagamento.length > 0 && <p className="mt-2 text-sm text-muted-foreground">Pagamento: {textoPagamento(obra.pagamento)}</p>}
            </section>
            </>)}

            {fotosEnviadas.length > 0 && (
              <section className={CAIXA} aria-labelledby="imp-fotos">
                <h3 id="imp-fotos" className="mb-2 text-base font-semibold">Fotografias</h3>
                {errosFotos.length > 0 && <Erro>Algumas fotografias não foram vistas (ficam sem divisão, mas são guardadas na mesma): {errosFotos.join(" · ")}</Erro>}
                <ul className="mt-2 space-y-1 text-sm">
                  {fotosEnviadas.map((x, k) => {
                    const lf = fotos.find((f) => f.i === k);
                    return <li key={x.f.name + k} className="break-words"><span className="font-medium">{lf?.divisao ?? "Sem divisão"}</span> · {lf?.descricao ?? x.f.name}</li>;
                  })}
                </ul>
              </section>
            )}

            {(obra.avisos.length > 0 || livres.length > 0 || ignoradas.length > 0 || comIvaDuvida.length > 0 || semConsulta.length > 0) && (
              <section className="rounded-2xl border border-warning/40 bg-warning/10 p-4" aria-labelledby="imp-avisos">
                <h3 id="imp-avisos" className="mb-1 flex items-center gap-2 text-base font-semibold"><AlertTriangle className="h-4 w-4" aria-hidden="true" />A ver</h3>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {obra.avisos.map((a) => <li key={a}>{a}</li>)}
                  {ignoradas.length > 0 && <li>{ignoradas.length === 1 ? "1 linha não entra" : `${ignoradas.length} linhas não entram`} no orçamento: {ignoradas.join("; ")}.</li>}
                  {comIvaDuvida.length > 0 && <li>Confira o IVA de {comIvaDuvida.length === 1 ? "1 linha" : `${comIvaDuvida.length} linhas`}: {comIvaDuvida.map((l) => `${l.sku ?? l.d} (${l.avisoIva})`).join("; ")}.</li>}
                  {semConsulta.length > 0 && <li>Não consegui consultar o Catálogo para {semConsulta.join(", ")}: essas linhas ficam livres. Volte a ler os documentos para tentar outra vez.</li>}
                  {livres.length > 0 && <li>{livres.length === 1 ? "1 linha fica livre" : `${livres.length} linhas ficam livres`} (entram no orçamento com o preço do contrato, mas não dão tarefas no plano): {livres.map((l) => l.sku ?? l.d).join(", ")}.</li>}
                </ul>
              </section>
            )}

            <section className={CAIXA}>
              <label className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-medium">Início previsto da obra</span>
                <input type="date" className="min-h-[44px] rounded-lg border border-input bg-background px-3" value={inicio} onChange={(e) => setInicio(e.target.value)} />
              </label>
            </section>

            {precisaConferir && (
              <label className="flex min-h-[44px] items-start gap-3 rounded-2xl border border-warning/40 p-3 text-[15px]">
                <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={conferido} onChange={(e) => setConferido(e.target.checked)} />
                <span>Conferi as linhas, o IVA e o total. Criar a obra assim.</span>
              </label>
            )}
            {erro && <Erro>{erro}</Erro>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="min-h-[44px]" onClick={() => setEtapa("ficheiros")} disabled={aCorrer}>Voltar aos ficheiros</Button>
              <Button className="min-h-[44px]" onClick={() => void confirmar()} disabled={aCorrer || !(obra.cliente.nome ?? "").trim() || (estimar && !comPacote) || (precisaConferir && !conferido)}>
                {aCorrer && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}Criar a obra e o plano
              </Button>
            </div>
            {passo && <p role="status" className="text-sm text-muted-foreground">{passo}</p>}
          </div>
        )}

        {etapa === "feito" && feito && (
          <div className="space-y-4">
            <p className="flex items-start gap-2 text-[15px]"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
              <span>{lead ? `A obra entrou no negócio ${feito.id}` : `Negócio ${feito.id} criado`}, {semContrato ? "aceite como venda direta" : "com o contrato assinado"} e com o plano da obra por aprovar. {feito.falhas.length ? "Os outros ficheiros ficaram no negócio." : "Os ficheiros ficaram no negócio."}</span></p>
            {(feito.avisos ?? []).map((a) => <Erro key={a}>{a}</Erro>)}
            {feito.falhas.length > 0 && <Erro>Não ficaram: {feito.falhas.join(" · ")}</Erro>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="min-h-[44px]" onClick={() => { repor(); }}>Importar outra</Button>
              <Button className="min-h-[44px]" onClick={() => { const id = feito.id; repor(); fechar(); abrirObra(id); }}>Ver a obra</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Zona({ papel, titulo, ajuda, icone, aceita, fs, juntar, tirar, desligado }: {
  papel: Papel; titulo: string; ajuda: string; icone: ReactNode; aceita: string; fs: FicheiroObra[];
  juntar: (l: FileList | null, p: Papel) => void; tirar: (x: FicheiroObra) => void; desligado: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const meus = fs.filter((x) => x.papel === papel);
  const [sobre, setSobre] = useState(false);
  return (
    <section className={cn(CAIXA, sobre && "border-primary bg-primary/5")} aria-label={titulo}
      onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)}
      onDrop={(e) => { e.preventDefault(); setSobre(false); if (!desligado) juntar(e.dataTransfer.files, papel); }}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-primary">{icone}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{titulo}</p>
          <p className="text-sm text-muted-foreground">{ajuda}</p>
        </div>
        <Button variant="outline" className="min-h-[44px] shrink-0" onClick={() => input.current?.click()} disabled={desligado}>Escolher</Button>
        <input ref={input} type="file" multiple accept={aceita} className="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { juntar(e.target.files, papel); e.target.value = ""; }} />
      </div>
      {meus.length > 0 && (
        <ul className="mt-3 space-y-1">
          {meus.map((x) => (
            <li key={x.f.name + x.f.size} className="flex items-center gap-2 rounded-lg bg-muted/50 pl-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{x.f.name}</span>
              <Button variant="ghost" size="icon" className="h-[44px] w-[44px] shrink-0" aria-label={`Tirar ${x.f.name}`} onClick={() => tirar(x)} disabled={desligado}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Campo({ rotulo, valor, mudar, tipo = "text", soLeitura = false }: { rotulo: string; valor: string; mudar: (v: string) => void; tipo?: string; soLeitura?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={ROTULO}>{rotulo}</span>
      <input type={tipo} readOnly={soLeitura} className={cn("min-h-[44px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-[15px]", soLeitura && "bg-muted/50 text-muted-foreground")} value={valor} onChange={(e) => mudar(e.target.value)} />
    </label>
  );
}

function Etiqueta({ tipo }: { tipo: LinhaImportada["alvo"]["tipo"] }) {
  const t = { servico: ["Serviço", "bg-primary/10 text-primary"], produto: ["Produto", "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100"], livre: ["Livre", "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"] }[tipo];
  return <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", t[1])}>{t[0]}</span>;
}

function Erro({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-2 flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{children}</p>;
}
