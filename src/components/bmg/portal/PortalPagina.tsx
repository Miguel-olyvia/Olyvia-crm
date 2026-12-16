// BMG-Services (fase 5): a gestão do Portal do cliente (/edificios/portal, bmg.portal.gerir na dona), ligada à base
// (bmg_ler_portal_acessos, bmg_portal_ler). Quatro separadores:
//  - Acessos: por edifício, criar/alterar, «Convidar» (Edge Function bmg-portal: cria/liga a conta e envia o email; se a função
//    falhar, o toast mostra a mensagem), suspender/reativar, revogar (com confirmação e motivo) e «pode aprovar estimativas».
//  - Pedidos recebidos: responder, recusar (confirmação + resposta) e converter em ocorrência; e as ocorrências do portal ainda
//    por atribuir.
//  - Registos de acesso: as datas de cada acesso (convite, conta, privacidade, último acesso, revogação). O registo detalhado
//    (bmg_portal_registos) fica na base para o RGPD e não tem leitura no ecrã.
//  - Ver como o cliente: a página do portal de um edifício como o cliente a vê (bmg_portal_ler em modo gestão, só leitura).
// O servidor decide sempre; os erros das RPC aparecem em toast com a mensagem do servidor.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Ban, KeyRound, Mail, Pause, Pencil, Play, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Campo } from "@/components/frota/campos";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import {
  useConvidarPortal, useGuardarAcessoPortal, usePortalAcessos, usePortalPreVisualizacao, usePortalRelatorioGestao, useRevogarAcessoPortal,
  useSuspenderAcessoPortal, useTratarPedidoPortal, type AcaoPedido,
} from "@/hooks/bmg/usePortalGestao";
import {
  ROTULO_ESTADO_ACESSO, ROTULO_ESTADO_PEDIDO, ROTULO_SERVICO_PORTAL, type AcessoPortal, type EstadoAcessoPortal, type LeituraPortalAcessos,
  type PedidoPortalGestao, type RespostaConvite, type ServicoPortal,
} from "@/hooks/bmg/tiposF5";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, Seccao, Selo, Tabela, Vazio, fData, fDataHora } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { Separadores } from "../edificio/Separadores";
import { DocumentoRelatorio } from "../relatorio/DocumentoRelatorio";
import { VistaPortal } from "./VistaPortal";

type Sep = "acessos" | "pedidos" | "registos" | "ver";
const ID_BASE = "bmg-portal";
const TOM_ACESSO: Record<EstadoAcessoPortal, "ok" | "info" | "warn" | "neutral"> = { ativo: "ok", convidado: "info", suspenso: "warn", revogado: "neutral" };
const TOM_PEDIDO: Record<PedidoPortalGestao["estado"], "ok" | "info" | "warn" | "neutral"> = { pendente: "warn", convertido: "info", respondido: "ok", recusado: "neutral" };

export function PortalPagina() {
  const { dados, carregando, emPreparacao, erro, recarregar } = usePortalAcessos();
  const [sep, setSep] = useState<Sep>("acessos");
  useEffect(() => { const antes = document.title; document.title = "Olyvia · Portal do cliente"; return () => { document.title = antes; }; }, []);
  const pendentes = (dados?.pedidos ?? []).filter((p) => p.estado === "pendente").length;

  return (
    <div className="space-y-6" data-testid="bmg-portal">
      <Cabecalho titulo="Portal do cliente"
        texto="Quem da administração do condomínio entra no portal, os pedidos que chegam por lá e a pré-visualização do que o cliente vê. Tudo o que o cliente vê diz só BMG-Services." />
      {emPreparacao ? <EmPreparacao texto="O portal do cliente ainda não está ligado à base de dados desta empresa." />
        : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} />
        : carregando || !dados ? <Carregando />
        : (
          <>
            <Separadores<Sep> rotulo="Secções do portal" idBase={ID_BASE} valor={sep} aoMudar={setSep} itens={[
              { id: "acessos", rotulo: "Acessos", contador: { n: dados.utilizadores.filter((u) => u.estado !== "revogado").length, tom: "suave" } },
              { id: "pedidos", rotulo: "Pedidos recebidos", contador: pendentes ? { n: pendentes, tom: "alerta", rotulo: `${pendentes} por tratar` } : null },
              { id: "registos", rotulo: "Registos de acesso" },
              { id: "ver", rotulo: "Ver como o cliente" },
            ]} />
            <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="bmg-entra focus:outline-none" key={sep}>
              {sep === "acessos" ? <SeparadorAcessos d={dados} />
                : sep === "pedidos" ? <SeparadorPedidos d={dados} />
                : sep === "registos" ? <SeparadorRegistos d={dados} />
                : <SeparadorVer />}
            </div>
          </>
        )}
    </div>
  );
}

/* ------------------------------------------------------------------ acessos ------------------------------------------------------------------ */

function SeparadorAcessos({ d }: { d: LeituraPortalAcessos }) {
  const [form, setForm] = useState<Partial<AcessoPortal> | null>(null);
  const [convite, setConvite] = useState<AcessoPortal | null>(null);
  const [revogar, setRevogar] = useState<AcessoPortal | null>(null);
  const [credenciais, setCredenciais] = useState<RespostaConvite | null>(null);
  const suspender = useSuspenderAcessoPortal();
  const lista = d.utilizadores ?? [];
  return (
    <Seccao titulo="Acessos ao portal" texto="Uma conta por pessoa da administração; vê só os edifícios escolhidos"
      acoes={<Button type="button" size="sm" className="gap-1.5" onClick={() => setForm({})}><Plus className="h-4 w-4" aria-hidden="true" />Novo acesso</Button>}>
      {!lista.length ? <Vazio titulo="Ainda sem acessos ao portal." texto="Crie um acesso e envie o convite: o cliente entra com email e password em /auth." /> : (
        <Tabela>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Pessoa</TableHead><TableHead>Edifícios</TableHead><TableHead>Estado</TableHead><TableHead>Aprova estimativas</TableHead>
              <TableHead>Último acesso</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {lista.map((u) => {
                const revogado = u.estado === "revogado";
                const eds = u.edificios.filter((e) => !e.ate || e.ate >= new Date().toISOString().slice(0, 10));
                return (
                  <TableRow key={u.id} className={revogado ? "opacity-70" : undefined}>
                    <TableCell>
                      <b className="font-semibold">{u.nome}</b>{u.demo ? <span className="ms-1 text-xs text-muted-foreground">[DEMO]</span> : null}
                      <span className="block text-xs text-muted-foreground">{u.email}{u.telefone ? ` · ${u.telefone}` : ""}</span>
                      {u.entidade || u.cargo ? <span className="block text-xs text-muted-foreground">{[u.cargo, u.entidade].filter(Boolean).join(" · ")}</span> : null}
                    </TableCell>
                    <TableCell>{eds.length ? eds.map((e) => e.nome).join(", ") : "—"}</TableCell>
                    <TableCell>
                      <Selo tom={TOM_ACESSO[u.estado] ?? "neutral"}>{ROTULO_ESTADO_ACESSO[u.estado] ?? u.estado}</Selo>
                      {u.estado === "convidado" && !u.tem_conta ? <span className="block text-xs text-muted-foreground">{u.convidado_em ? `convite a ${fData(u.convidado_em)}` : "convite por enviar"}</span> : null}
                      {revogado && u.revogado_motivo ? <span className="block text-xs text-muted-foreground">{u.revogado_motivo}</span> : null}
                      {u.pedidos_pendentes ? <span className="block text-xs text-amber-700 dark:text-amber-400">{u.pedidos_pendentes} {u.pedidos_pendentes === 1 ? "pedido pendente" : "pedidos pendentes"}</span> : null}
                    </TableCell>
                    <TableCell>{u.pode_aprovar ? "Sim (código SMS)" : "Não"}</TableCell>
                    <TableCell>{u.ultimo_acesso_em ? fDataHora(u.ultimo_acesso_em) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {!revogado ? (
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          {u.estado !== "suspenso" ? (
                            <Button type="button" size="sm" variant="outline" className="gap-1.5" aria-label={`${u.tem_conta ? "Reenviar o convite a" : "Convidar"} ${u.nome}`} onClick={() => setConvite(u)}>
                              <Mail className="h-4 w-4" aria-hidden="true" />{u.tem_conta ? "Reenviar convite" : "Convidar"}
                            </Button>
                          ) : null}
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar o acesso de ${u.nome}`} onClick={() => setForm(u)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" disabled={suspender.isPending}
                            aria-label={u.estado === "suspenso" ? `Reativar o acesso de ${u.nome}` : `Suspender o acesso de ${u.nome}`}
                            onClick={() => suspender.mutate({ id: u.id, suspender: u.estado !== "suspenso" })}>
                            {u.estado === "suspenso" ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                          </Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-destructive" aria-label={`Revogar o acesso de ${u.nome}`} onClick={() => setRevogar(u)}>
                            <Ban className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </span>
                      ) : <span className="text-xs text-muted-foreground">revogado a {fData(u.revogado_em)}</span>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Tabela>
      )}
      {form ? <FormAcesso inicial={form} aoFechar={() => setForm(null)} aoCriado={(u) => setConvite(u)} /> : null}
      {convite ? <DialogoConvite u={convite} aoFechar={() => setConvite(null)} aoCredenciais={setCredenciais} /> : null}
      {revogar ? <DialogoRevogar u={revogar} aoFechar={() => setRevogar(null)} /> : null}
      {credenciais ? <DialogoCredenciais r={credenciais} aoFechar={() => setCredenciais(null)} /> : null}
    </Seccao>
  );
}

function FormAcesso({ inicial, aoFechar, aoCriado }: { inicial: Partial<AcessoPortal>; aoFechar: () => void; aoCriado: (u: AcessoPortal) => void }) {
  const org = useOrgAtiva();
  const guardar = useGuardarAcessoPortal();
  const { edificios } = useCarteira();
  const novo = !inicial.id;
  const hoje = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({
    nome: inicial.nome ?? "", email: inicial.email ?? "", telefone: inicial.telefone ?? "", entidade: inicial.entidade ?? "", cargo: inicial.cargo ?? "",
    pode_aprovar: !!inicial.pode_aprovar,
    edificios: new Set((inicial.edificios ?? []).filter((e) => !e.ate || e.ate >= hoje).map((e) => e.edificio_id)),
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const alternar = (id: string) => setF((x) => { const s = new Set(x.edificios); if (s.has(id)) s.delete(id); else s.add(id); return { ...x, edificios: s }; });
  return (
    <DialogoAcao titulo={novo ? "Novo acesso ao portal" : `Alterar o acesso de ${inicial.nome}`} acao={novo ? "Criar acesso" : "Guardar"} largo ocupado={guardar.isPending} aoFechar={aoFechar}
      descricao={<p>Dados mínimos (RGPD). O telemóvel só serve para o código SMS de aprovar estimativas.{inicial.tem_conta ? " Com a conta já criada, o email não muda." : ""}</p>}
      aoConfirmar={async () => {
        const e: Record<string, string> = {};
        if (!f.nome.trim()) e.nome = "Indique o nome.";
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) e.email = "Email inválido.";
        if (f.telefone.trim() && !/^\+?[0-9 ]{9,20}$/.test(f.telefone.trim())) e.telefone = "Telemóvel inválido (9 a 20 dígitos).";
        if (f.pode_aprovar && !f.telefone.trim()) e.telefone = "Para aprovar estimativas é preciso o telemóvel (código SMS).";
        if (!f.edificios.size) e.edificios = "Escolha pelo menos um edifício.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        const id = await guardar.mutateAsync({
          ...(novo ? { organization_id: org ?? undefined } : { id: inicial.id }),
          nome: f.nome.trim(), email: f.email.trim().toLowerCase(), telefone: f.telefone.trim() || null, entidade: f.entidade.trim() || null,
          cargo: f.cargo.trim() || null, pode_aprovar: f.pode_aprovar, edificios: [...f.edificios],
        });
        if (novo && id) aoCriado({ id, nome: f.nome.trim(), email: f.email.trim().toLowerCase(), tem_conta: false } as AcessoPortal);
      }}>
      <Campo rotulo="Nome" erro={erros.nome}>{(a) => <Input {...a} maxLength={200} value={f.nome} onChange={(e) => m("nome", e.target.value)} />}</Campo>
      <Campo rotulo="Email" erro={erros.email}>{(a) => <Input {...a} type="email" maxLength={254} disabled={!!inicial.tem_conta} value={f.email} onChange={(e) => m("email", e.target.value)} />}</Campo>
      <Campo rotulo="Telemóvel" erro={erros.telefone}>{(a) => <Input {...a} type="tel" maxLength={40} placeholder="+351 9…" value={f.telefone} onChange={(e) => m("telefone", e.target.value)} />}</Campo>
      <Campo rotulo="Cargo">{(a) => <Input {...a} maxLength={120} placeholder="Ex.: Administradora" value={f.cargo} onChange={(e) => m("cargo", e.target.value)} />}</Campo>
      <Campo rotulo="Entidade" largo>{(a) => <Input {...a} maxLength={200} placeholder="Administração do condomínio…" value={f.entidade} onChange={(e) => m("entidade", e.target.value)} />}</Campo>
      <div className="flex items-start gap-2 sm:col-span-2">
        <Checkbox id="pa-aprovar" checked={f.pode_aprovar} onCheckedChange={(v) => m("pode_aprovar", v === true)} />
        <label htmlFor="pa-aprovar" className="text-sm">Pode aprovar estimativas <span className="text-muted-foreground">(com código SMS enviado para o telemóvel)</span></label>
      </div>
      <fieldset className="grid gap-1 sm:col-span-2" aria-describedby={erros.edificios ? "pa-eds-erro" : undefined}>
        <legend className="mb-1 text-sm font-medium">Edifícios que vê</legend>
        <div className="grid max-h-52 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
          {edificios.map((b) => (
            <label key={b.id} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
              <Checkbox checked={f.edificios.has(b.id)} onCheckedChange={() => alternar(b.id)} aria-label={b.nome} />{b.nome}
            </label>
          ))}
        </div>
        {erros.edificios ? <p id="pa-eds-erro" role="alert" className="text-sm text-destructive">{erros.edificios}</p> : null}
      </fieldset>
    </DialogoAcao>
  );
}

function DialogoConvite({ u, aoFechar, aoCredenciais }: { u: AcessoPortal; aoFechar: () => void; aoCredenciais: (r: RespostaConvite) => void }) {
  const convidar = useConvidarPortal();
  const [nova, setNova] = useState(false);
  return (
    <DialogoAcao titulo={u.tem_conta ? `Reenviar o convite a ${u.nome}` : `Convidar ${u.nome} para o portal`} acao="Enviar convite" aOcupado="A enviar…"
      ocupado={convidar.isPending} aoFechar={aoFechar}
      descricao={<p>Cria (ou liga) a conta do portal para <b>{u.email}</b> e envia o email com o endereço de entrada ({window.location.origin}/auth). A conta não é utilizadora do CRM. Emails de colaboradores são recusados.</p>}
      aoConfirmar={async () => {
        const r = await convidar.mutateAsync({ id: u.id, novaPassword: nova });
        if (r?.temp_password) aoCredenciais(r);
      }}>
      {u.tem_conta ? (
        <div className="flex items-start gap-2 sm:col-span-2">
          <Checkbox id="cv-nova" checked={nova} onCheckedChange={(v) => setNova(v === true)} />
          <label htmlFor="cv-nova" className="text-sm">Gerar uma password nova <span className="text-muted-foreground">(só nas contas criadas pelo portal BMG; aparece aqui para a entregar em mão)</span></label>
        </div>
      ) : null}
    </DialogoAcao>
  );
}

function DialogoCredenciais({ r, aoFechar }: { r: RespostaConvite; aoFechar: () => void }) {
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" aria-hidden="true" />Password temporária</DialogTitle>
          <DialogDescription>Entregue-a em mão ao cliente. Não volta a aparecer.</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-2 text-sm">
          <div><dt className="text-muted-foreground">Email</dt><dd className="font-semibold">{r.email}</dd></div>
          <div><dt className="text-muted-foreground">Password</dt><dd className="font-mono text-base">{r.temp_password}</dd></div>
          <div><dt className="text-muted-foreground">Entrada</dt><dd>{r.login_url}</dd></div>
        </dl>
        <DialogFooter><Button type="button" onClick={aoFechar}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoRevogar({ u, aoFechar }: { u: AcessoPortal; aoFechar: () => void }) {
  const revogar = useRevogarAcessoPortal();
  const [motivo, setMotivo] = useState("");
  return (
    <DialogoAcao titulo={`Revogar o acesso de ${u.nome}?`} acao="Revogar acesso" destrutiva ocupado={revogar.isPending} aoFechar={aoFechar}
      descricao={<><p>O cliente deixa de entrar logo e as ligações aos edifícios terminam hoje. Não se desfaz: para voltar a dar acesso, crie um acesso novo.</p><p>Os dados pessoais são anonimizados 12 meses depois (RGPD).</p></>}
      aoConfirmar={() => revogar.mutateAsync({ id: u.id, motivo: motivo.trim() || null })}>
      <Campo rotulo="Motivo (opcional)" largo>{(a) => <Textarea {...a} rows={2} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

/* ------------------------------------------------------------------ pedidos ------------------------------------------------------------------ */

function SeparadorPedidos({ d }: { d: LeituraPortalAcessos }) {
  const [acao, setAcao] = useState<{ p: PedidoPortalGestao; a: AcaoPedido } | null>(null);
  const pedidos = d.pedidos ?? [];
  const porAtribuir = d.por_atribuir ?? [];
  return (
    <div className="space-y-8">
      <Seccao titulo="Pedidos recebidos" texto="As avarias passam logo a ocorrência; os pedidos esperam aqui que a gestão responda, recuse ou converta">
        {!pedidos.length ? <Vazio titulo="Sem pedidos nos últimos 90 dias." /> : (
          <ul className="grid gap-2">
            {pedidos.map((p) => (
              <li key={p.id} className="rounded-2xl border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Selo tom={TOM_PEDIDO[p.estado]}>{ROTULO_ESTADO_PEDIDO[p.estado] ?? p.estado}</Selo>
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{p.tipo === "avaria" ? "Avaria" : "Pedido"}{p.urgente ? " · urgente" : ""}</span>
                    </div>
                    <h3 className="mt-1 font-semibold">{p.titulo}</h3>
                    <p className="text-sm text-muted-foreground">
                      {[p.edificio_nome, p.espaco_nome, p.servico ? ROTULO_SERVICO_PORTAL[p.servico] : null, p.autor_nome, fDataHora(p.criado_em)].filter(Boolean).join(" · ")}
                    </p>
                    {p.descricao ? <p className="mt-1 text-sm">{p.descricao}</p> : null}
                    {p.resposta ? <p className="mt-1 text-sm"><b>Resposta:</b> {p.resposta}</p> : null}
                    {p.ocorrencia_id ? (
                      <p className="mt-1 text-sm"><Link className="underline underline-offset-2" to={`/edificios/${p.edificio_id}?separador=ocorrencias&ocorrencia=${p.ocorrencia_id}`}>Abrir a ocorrência {p.ocorrencia_numero ?? ""}</Link></p>
                    ) : null}
                    {p.tratado_em && p.estado !== "convertido" ? <p className="text-xs text-muted-foreground">Tratado a {fDataHora(p.tratado_em)}{p.tratado_por_nome ? ` por ${p.tratado_por_nome}` : ""}</p> : null}
                  </div>
                  {p.estado === "pendente" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" onClick={() => setAcao({ p, a: "converter" })}>Converter em ocorrência</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setAcao({ p, a: "responder" })}>Responder</Button>
                      <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => setAcao({ p, a: "recusar" })}>Recusar</Button>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Seccao>
      <Seccao titulo="Ocorrências do portal por atribuir" texto="Chegaram pelo portal e ainda não têm responsável">
        {!porAtribuir.length ? <p className="text-sm text-muted-foreground">Nenhuma por atribuir.</p> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow><TableHead>Ocorrência</TableHead><TableHead>Edifício</TableHead><TableHead>Empresa</TableHead><TableHead>Registada</TableHead><TableHead>Gestor FM</TableHead></TableRow></TableHeader>
              <TableBody>
                {porAtribuir.map((o) => (
                  <TableRow key={o.ocorrencia_id}>
                    <TableCell><Link className="font-semibold underline-offset-2 hover:underline" to={`/edificios/${o.edificio_id}?separador=ocorrencias&ocorrencia=${o.ocorrencia_id}`}>{o.numero ? `${o.numero} · ` : ""}{o.titulo}</Link></TableCell>
                    <TableCell>{o.edificio_nome}</TableCell>
                    <TableCell>{o.empresa ?? "—"}</TableCell>
                    <TableCell>{fDataHora(o.criada_em)}</TableCell>
                    <TableCell>{o.gestor_nome ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </Seccao>
      {acao ? <DialogoTratar p={acao.p} acao={acao.a} aoFechar={() => setAcao(null)} /> : null}
    </div>
  );
}

function DialogoTratar({ p, acao, aoFechar }: { p: PedidoPortalGestao; acao: AcaoPedido; aoFechar: () => void }) {
  const tratar = useTratarPedidoPortal();
  const [resposta, setResposta] = useState("");
  const [servico, setServico] = useState<ServicoPortal | "">(p.servico ?? "");
  const [prioridade, setPrioridade] = useState<"alta" | "media" | "baixa">(p.urgente ? "alta" : "media");
  const [erro, setErro] = useState<string | undefined>();
  const converter = acao === "converter";
  const titulo = converter ? "Converter em ocorrência" : acao === "responder" ? "Responder ao pedido" : "Recusar o pedido?";
  return (
    <DialogoAcao titulo={titulo} acao={converter ? "Criar a ocorrência" : acao === "responder" ? "Enviar resposta" : "Recusar pedido"} destrutiva={acao === "recusar"}
      ocupado={tratar.isPending} aoFechar={aoFechar}
      descricao={<><p><b>{p.titulo}</b> · {p.edificio_nome}</p>{acao === "recusar" ? <p>O cliente vê a recusa e o motivo no portal. Não se desfaz.</p> : converter ? <p>A ocorrência fica «por atribuir», na empresa do serviço escolhido (ou na manutenção). O SLA vem do contrato.</p> : null}</>}
      aoConfirmar={() => {
        if (!converter && !resposta.trim()) { setErro(acao === "recusar" ? "Indique o motivo da recusa." : "Escreva a resposta."); throw new Error("validação"); }
        setErro(undefined);
        return tratar.mutateAsync({ id: p.id, acao, resposta: resposta.trim() || null, ...(converter ? { servico: servico || null, prioridade } : {}) });
      }}>
      {converter ? (
        <>
          <Campo rotulo="Serviço">{(a) => <NativeSelect {...a} value={servico} onValueChange={(v) => setServico(v as ServicoPortal | "")}
            options={[{ value: "", label: "Manutenção (por omissão)" }, ...(Object.keys(ROTULO_SERVICO_PORTAL) as ServicoPortal[]).map((s) => ({ value: s, label: ROTULO_SERVICO_PORTAL[s] }))]} />}</Campo>
          <Campo rotulo="Prioridade">{(a) => <NativeSelect {...a} value={prioridade} onValueChange={(v) => setPrioridade(v as "alta" | "media" | "baixa")}
            options={[{ value: "alta", label: "Alta" }, { value: "media", label: "Média" }, { value: "baixa", label: "Baixa" }]} />}</Campo>
        </>
      ) : null}
      <Campo rotulo={converter ? "Nota ao cliente (opcional)" : acao === "recusar" ? "Motivo (o cliente vê)" : "Resposta (o cliente vê)"} erro={erro} largo>
        {(a) => <Textarea {...a} rows={3} maxLength={2000} value={resposta} onChange={(e) => setResposta(e.target.value)} />}
      </Campo>
    </DialogoAcao>
  );
}

/* ------------------------------------------------------------------ registos ------------------------------------------------------------------ */

function SeparadorRegistos({ d }: { d: LeituraPortalAcessos }) {
  const lista = d.utilizadores ?? [];
  return (
    <Seccao titulo="Registos de acesso" texto="As datas de cada acesso ao portal. O registo detalhado de cada entrada e ato fica guardado 24 meses (RGPD).">
      {!lista.length ? <Vazio titulo="Sem acessos." /> : (
        <Tabela>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Pessoa</TableHead><TableHead>Convidado</TableHead><TableHead>Conta ligada</TableHead><TableHead>Privacidade aceite</TableHead>
              <TableHead>Último acesso</TableHead><TableHead>Revogado</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {lista.map((u) => (
                <TableRow key={u.id}>
                  <TableCell><b className="font-semibold">{u.nome}</b><span className="block text-xs text-muted-foreground">{ROTULO_ESTADO_ACESSO[u.estado]}</span></TableCell>
                  <TableCell>{u.convidado_em ? fDataHora(u.convidado_em) : "—"}</TableCell>
                  <TableCell>{u.conta_ligada_em ? fDataHora(u.conta_ligada_em) : "—"}</TableCell>
                  <TableCell>{u.privacidade_em ? fDataHora(u.privacidade_em) : "—"}</TableCell>
                  <TableCell>{u.ultimo_acesso_em ? fDataHora(u.ultimo_acesso_em) : "—"}</TableCell>
                  <TableCell>{u.revogado_em ? fDataHora(u.revogado_em) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
      )}
    </Seccao>
  );
}

/* ------------------------------------------------------------------ ver como o cliente ------------------------------------------------------------------ */

function SeparadorVer() {
  const { edificios, carregando } = useCarteira();
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const id = escolhido && edificios.some((b) => b.id === escolhido) ? escolhido : edificios[0]?.id ?? null;
  const { dados, carregando: aCarregar, erro, recarregar } = usePortalPreVisualizacao(id);
  const [relatorio, setRelatorio] = useState<{ mes: string | null } | null>(null);
  const opcoes = useMemo(() => edificios.map((b) => ({ value: b.id, label: b.nome })), [edificios]);
  if (carregando) return <Carregando />;
  if (!edificios.length) return <Vazio titulo="Sem edifícios para pré-visualizar." texto="O portal mostra um edifício da carteira como o cliente o vê." />;
  return (
    <div className="space-y-4">
      <label className="flex max-w-sm flex-col gap-1 text-sm">
        <span className="font-semibold">Ver como o cliente de</span>
        <NativeSelect value={id ?? ""} onValueChange={setEscolhido} options={opcoes} />
      </label>
      {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : aCarregar || !dados ? <Carregando /> : (
        <VistaPortal p={dados} aoAbrirRelatorio={(mes) => setRelatorio({ mes })} topo={<span>Pré-visualização · só leitura</span>} />
      )}
      {relatorio && id ? <DialogoRelatorioPortal edificio={id} mes={relatorio.mes} aoFechar={() => setRelatorio(null)} /> : null}
    </div>
  );
}

/** O relatório enviado de um mês (o último, sem mês), em diálogo. Gestão: bmg_portal_ler_relatorio em modo pré-visualização. */
function DialogoRelatorioPortal({ edificio, mes, aoFechar }: { edificio: string; mes: string | null; aoFechar: () => void }) {
  const { dados, carregando, erro } = usePortalRelatorioGestao(edificio, mes, true);
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Relatório mensal enviado</DialogTitle>
          <DialogDescription>O documento congelado que o cliente vê no portal.</DialogDescription>
        </DialogHeader>
        {erro ? <ErroLeitura erro={erro} /> : carregando || !dados ? <Carregando /> : (
          <DocumentoRelatorio doc={dados.documento} versao={dados.versao} enviadoEm={dados.enviado_em} retificacao={dados.retificacao} />
        )}
      </DialogContent>
    </Dialog>
  );
}
