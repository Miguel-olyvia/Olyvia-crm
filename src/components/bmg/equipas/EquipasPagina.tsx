// BMG-Services (fase 4): Equipas (/edificios/equipas), com a estrutura do protótipo (vEquipas): cabeçalho, a nota «fichas geridas no
// RH», e uma secção por empresa com o cartão de cada pessoa (bmg_ler_equipas): ofícios, carga da semana (blocos da agenda ÷ 20),
// horário vindo do RH, edifícios atribuídos (afetações e o que já lhe está atribuído nas limpezas, revisões, turnos e gestão),
// telefone e certificação. Ações com bmg.equipas.editar (permissoes.editar do servidor): atribuir a um edifício, terminar uma
// afetação e a certificação. As regras (empresa ligada ao edifício, uma afeta e uma substituta por empresa) são do servidor.
// Empresas: na gestora (BMGest) a própria e as ligadas aos edifícios da carteira; nas outras só a própria.
// «Abrir ficha no RH» só nas pessoas da empresa ativa e com hr.pessoas.view (a ficha do RH abre na empresa ativa).
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { GraduationCap, Plus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { codigoBmg, mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { useAtribuirPessoa, useEquipas, useGuardarCertificacao, useTerminarAtribuicao } from "@/hooks/bmg/useEquipas";
import type { EdificioCarteira, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import {
  ROTULO_FASE_CERT, ROTULO_FUNCAO, type AtribuicaoEdificio, type Certificacao, type FuncaoAtribuicao, type PessoaEquipa,
} from "@/hooks/bmg/tiposF4";
import { Avatar, Carregando, Cabecalho, ChipEmpresa, ErroLeitura, PERM_BMG, Selo, VazioIlustrado, fData, useTemBmg } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { NotaApoio } from "../contratos/pecasSemDados";
import { useOcorrenciasPorResolver } from "../agenda/useOcorrenciasPorResolver";
import { textoHorario } from "./regrasEquipas";
import "../edificio/ficha.css";

interface EmpresaEquipa { id: string; nome: string }

/** As empresas a mostrar: a ativa primeiro; na gestora, também as ligadas aos edifícios (sem repetir). */
export function empresasDasEquipas(ativa: EmpresaEquipa | null, gestora: boolean, ligadas: readonly { org_id: string; nome_curto: string }[]): EmpresaEquipa[] {
  const m = new Map<string, EmpresaEquipa>();
  if (ativa) m.set(ativa.id, ativa);
  if (gestora) for (const e of ligadas) if (!m.has(e.org_id)) m.set(e.org_id, { id: e.org_id, nome: e.nome_curto });
  return [...m.values()];
}

const FUNCOES_ATRIBUIR: FuncaoAtribuicao[] = ["afeta", "substituta", "tecnico", "concierge", "supervisor", "outro"];
const TOM_FASE = { em_formacao: "neutral", formado: "info", acompanhado: "warn", autonomo: "ok" } as const;

function Kv({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3 text-sm"><b className="shrink-0 font-medium text-muted-foreground">{rotulo}</b><span className="min-w-0 text-right">{children}</span></div>;
}

type Dialogo =
  | { tipo: "atribuir"; p: PessoaEquipa }
  | { tipo: "terminar"; p: PessoaEquipa; a: AtribuicaoEdificio; edificio: string }
  | { tipo: "certificar"; p: PessoaEquipa };

function SeccaoEmpresa({ empresa, ativa, abertasDe, verOcorrencias, podeAbrirRh, edificios }: {
  empresa: EmpresaEquipa;
  ativa: boolean;
  abertasDe: (pessoa: string) => number;
  verOcorrencias: boolean;
  podeAbrirRh: boolean;
  edificios: readonly EdificioCarteira[];
}) {
  const { dados, carregando, erro, recarregar } = useEquipas(empresa.id);
  const [dlg, setDlg] = useState<Dialogo | null>(null);
  const pessoas = dados?.pessoas ?? [];
  const editar = !!dados?.permissoes?.editar;
  const ligados = edificios.filter((b) => (b.empresas ?? []).some((e) => e.org_id === empresa.id && e.ativa !== false));
  const semAcesso = !!erro && codigoBmg(erro) === "BMG002";
  return (
    <section aria-label={`Equipa ${empresa.nome}`} className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ChipEmpresa nome={empresa.nome} /> {carregando || erro ? "" : `${pessoas.length} ${pessoas.length === 1 ? "pessoa" : "pessoas"}`}</h2>
      {semAcesso ? <p className="text-sm text-muted-foreground">{mensagemBmg(erro)}</p>
        : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} />
        : carregando ? <Carregando /> : pessoas.length === 0 ? (
          <VazioIlustrado titulo="Sem pessoas ativas no RH desta empresa." />
        ) : (
          <div className="bmg-grade grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
            {pessoas.map((p, i) => {
              const n = abertasDe(p.pessoa_id);
              const pct = Math.max(0, Math.min(100, Number(p.carga_pct) || 0));
              const horario = textoHorario(p.horario);
              const cert = p.certificacao;
              return (
                <article key={p.pessoa_id} className="bmg-cartao bmg-cascata flex flex-col gap-3 p-4" style={{ "--i": Math.min(i, 12) } as CSSProperties} data-testid="bmg-pessoa-equipa">
                  <div className="flex items-center gap-3">
                    <Avatar nome={p.nome} empresa={empresa.nome} tamanho={44} />
                    <div className="min-w-0"><h3 className="truncate font-semibold">{p.nome}</h3><p className="truncate text-sm text-muted-foreground">{p.cargo ?? "—"}</p></div>
                  </div>
                  {p.oficios?.length ? <div className="flex flex-wrap gap-1">{p.oficios.map((o) => <span key={o} className="bmg-chip e-gest">{o}</span>)}</div> : null}
                  <div className="bmg-carga">
                    <span>{p.blocos_semana} {p.blocos_semana === 1 ? "tarefa" : "tarefas"} esta semana{verOcorrencias && n ? ` · ${n} ${n === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : ""}</span>
                    <div className="bmg-carga-barra" role="img" aria-label={`Carga semanal ${pct} %`}><i className={pct > 80 ? "alto" : undefined} style={{ width: `${pct}%` }} /></div>
                  </div>
                  <div className="space-y-1">
                    <Kv rotulo="Horário">{horario || "—"}{p.horas_semanais ? <span className="block text-xs text-muted-foreground">{p.horas_semanais} h por semana</span> : null}</Kv>
                    <Kv rotulo="Edifícios atribuídos">
                      {p.edificios?.length ? (
                        <ul className="space-y-0.5">
                          {p.edificios.map((e) => (
                            <li key={e.edificio_id}>
                              <Link className="font-medium underline-offset-2 hover:underline" to={`/edificios/${encodeURIComponent(e.edificio_id)}`}>{e.nome}</Link>
                              <span className="text-xs text-muted-foreground"> · {(e.funcoes ?? []).map((f) => ROTULO_FUNCAO[f] ?? f).join(", ")}</span>
                              {editar ? (e.atribuicoes ?? []).map((a) => (
                                <Button key={a.id} type="button" size="icon" variant="ghost" className="ml-0.5 h-6 w-6 align-middle"
                                  aria-label={`Terminar a função ${ROTULO_FUNCAO[a.funcao] ?? a.funcao} em ${e.nome}`} onClick={() => setDlg({ tipo: "terminar", p, a, edificio: e.nome })}>
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              )) : null}
                            </li>
                          ))}
                        </ul>
                      ) : "—"}
                    </Kv>
                    <Kv rotulo="Telefone">{p.telefone ? <a className="underline-offset-2 hover:underline" href={`tel:${p.telefone.replace(/\s+/g, "")}`}>{p.telefone}</a> : "—"}</Kv>
                  </div>
                  {cert ? <BlocoCertificacao c={cert} /> : null}
                  <div className="mt-auto flex flex-wrap gap-2">
                    {editar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setDlg({ tipo: "atribuir", p })}><Plus className="h-4 w-4" aria-hidden="true" />Atribuir a edifício</Button> : null}
                    {editar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setDlg({ tipo: "certificar", p })}><GraduationCap className="h-4 w-4" aria-hidden="true" />Certificação</Button> : null}
                    {ativa && podeAbrirRh ? <Button asChild variant="outline" size="sm"><Link to={`/rh-exemplo/pessoas/${encodeURIComponent(p.pessoa_id)}`}>Abrir ficha no RH</Link></Button> : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      {dlg?.tipo === "atribuir" ? <DialogoAtribuir p={dlg.p} edificios={ligados} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "terminar" ? <DialogoTerminar p={dlg.p} a={dlg.a} edificio={dlg.edificio} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "certificar" ? <DialogoCertificacao p={dlg.p} aoFechar={() => setDlg(null)} /> : null}
    </section>
  );
}

function BlocoCertificacao({ c }: { c: Certificacao }) {
  const testes = c.testes ?? [];
  const rp = c.roleplays ?? [];
  return (
    <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-sm" data-testid="bmg-certificacao">
      <div className="flex flex-wrap items-center gap-2"><b>Certificação</b><Selo tom={TOM_FASE[c.fase] ?? "neutral"}>{ROTULO_FASE_CERT[c.fase] ?? c.fase}</Selo><span className="text-muted-foreground">dia {c.dias}</span></div>
      <p className="text-muted-foreground">
        Testes {testes.length ? testes.map((t) => `${t.modulo} ${t.nota ?? "—"} %`).join(" · ") : "—"} · roleplays {rp.filter(Boolean).length}/{rp.length} · execuções {c.execucoes}/{c.meta_execucoes}
        {c.recertificacao ? ` · recertificação a ${fData(c.recertificacao)}` : ""}
      </p>
    </div>
  );
}

function DialogoAtribuir({ p, edificios, aoFechar }: { p: PessoaEquipa; edificios: readonly EdificioCarteira[]; aoFechar: () => void }) {
  const atribuir = useAtribuirPessoa();
  const [f, setF] = useState({ edificio: "", funcao: "afeta" as FuncaoAtribuicao, desde: "", formado: "", notas: "" });
  const [erro, setErro] = useState<string>();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <DialogoAcao titulo={`Atribuir ${p.nome} a um edifício`} acao="Atribuir" ocupado={atribuir.isPending} aoFechar={aoFechar}
      descricao="A empresa da pessoa tem de estar ligada ao edifício. Cada empresa tem no máximo uma afeta e uma substituta por edifício, e não podem ser a mesma pessoa."
      aoConfirmar={() => {
        if (!f.edificio) { setErro("Escolha o edifício."); throw new Error("validação"); }
        setErro(undefined);
        return atribuir.mutateAsync({ pessoa_id: p.pessoa_id, edificio_id: f.edificio, funcao: f.funcao, desde: f.desde || null, formado_em: f.formado || null, notas: f.notas.trim() || null });
      }}>
      <Campo rotulo="Edifício" erro={erro} largo ajuda={edificios.length ? undefined : "Nenhum edifício da carteira tem esta empresa ligada."}>
        {(x) => <NativeSelect {...x} value={f.edificio} onValueChange={(v) => m("edificio", v)} placeholder="Escolha o edifício"
          options={[...edificios].sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map((b) => ({ value: b.id, label: b.nome }))} />}
      </Campo>
      <Campo rotulo="Função">{(x) => <NativeSelect {...x} value={f.funcao} onValueChange={(v) => m("funcao", v as FuncaoAtribuicao)} options={FUNCOES_ATRIBUIR.map((k) => ({ value: k, label: ROTULO_FUNCAO[k] }))} />}</Campo>
      <Campo rotulo="Desde" ajuda="Vazio = hoje.">{(x) => <Input {...x} type="date" value={f.desde} onChange={(e) => m("desde", e.target.value)} />}</Campo>
      <Campo rotulo="Formada neste edifício em">{(x) => <Input {...x} type="date" value={f.formado} onChange={(e) => m("formado", e.target.value)} />}</Campo>
      <Campo rotulo="Notas" largo>{(x) => <Textarea {...x} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoTerminar({ p, a, edificio, aoFechar }: { p: PessoaEquipa; a: AtribuicaoEdificio; edificio: string; aoFechar: () => void }) {
  const terminar = useTerminarAtribuicao();
  const [ate, setAte] = useState("");
  return (
    <DialogoAcao destrutiva titulo="Terminar a atribuição?" acao="Terminar" ocupado={terminar.isPending} aoFechar={aoFechar}
      descricao={<><p>{p.nome} · {ROTULO_FUNCAO[a.funcao] ?? a.funcao} em {edificio} (desde {fData(a.desde)}).</p><p>Se ainda não tiver começado, a atribuição é apagada.</p></>}
      aoConfirmar={() => terminar.mutateAsync({ id: a.id, ate: ate || null })}>
      <Campo rotulo="Último dia" ajuda="Vazio = ontem.">{(x) => <Input {...x} type="date" value={ate} onChange={(e) => setAte(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoCertificacao({ p, aoFechar }: { p: PessoaEquipa; aoFechar: () => void }) {
  const guardar = useGuardarCertificacao();
  const c = p.certificacao;
  const [inicio, setInicio] = useState(c?.inicio ?? "");
  const [testes, setTestes] = useState<{ modulo: string; nota: string }[]>((c?.testes ?? []).map((t) => ({ modulo: t.modulo, nota: t.nota == null ? "" : String(t.nota) })));
  const [rp, setRp] = useState<boolean[]>(c?.roleplays?.length ? [...c.roleplays] : []);
  const [exec, setExec] = useState(String(c?.execucoes ?? 0));
  const [meta, setMeta] = useState(String(c?.meta_execucoes ?? 4));
  const [recert, setRecert] = useState(c?.recertificacao ?? "");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao largo titulo={`Certificação de ${p.nome}`} acao="Guardar" ocupado={guardar.isPending} aoFechar={aoFechar}
      descricao="Formado a partir do dia 15, acompanhado a partir do dia 30 e autónomo a partir do dia 45, só com todos os testes ≥ 80 %, todos os roleplays feitos e as execuções da meta. A fase é calculada pelo servidor."
      aoConfirmar={() => {
        const ts = testes.filter((t) => t.modulo.trim());
        const notas = ts.map((t) => (t.nota.trim() === "" ? null : Number(t.nota.replace(",", "."))));
        if (notas.some((n) => n != null && (!Number.isFinite(n) || n < 0 || n > 100))) { setErro("As notas são de 0 a 100."); throw new Error("validação"); }
        const e = Number(exec), mt = Number(meta);
        if (!Number.isInteger(e) || e < 0 || !Number.isInteger(mt) || mt < 0) { setErro("Execuções e meta são números inteiros."); throw new Error("validação"); }
        setErro(undefined);
        return guardar.mutateAsync({
          pessoa_id: p.pessoa_id, inicio: inicio || null, testes: ts.map((t, i) => ({ modulo: t.modulo.trim(), nota: notas[i] ?? null })),
          roleplays: rp, execucoes: e, meta_execucoes: mt, recertificacao: recert || null,
        });
      }}>
      <Campo rotulo="Início" ajuda="Vazio = hoje.">{(x) => <Input {...x} type="date" value={inicio} onChange={(ev) => setInicio(ev.target.value)} />}</Campo>
      <Campo rotulo="Recertificação">{(x) => <Input {...x} type="date" value={recert} onChange={(ev) => setRecert(ev.target.value)} />}</Campo>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Testes</legend>
        {testes.map((t, i) => (
          <div key={i} className="flex gap-2">
            <Input aria-label={`Módulo do teste ${i + 1}`} value={t.modulo} maxLength={100} onChange={(ev) => setTestes((l) => l.map((x, j) => (j === i ? { ...x, modulo: ev.target.value } : x)))} />
            <Input aria-label={`Nota do teste ${i + 1} (%)`} className="w-24" inputMode="decimal" value={t.nota} onChange={(ev) => setTestes((l) => l.map((x, j) => (j === i ? { ...x, nota: ev.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Tirar o teste ${i + 1}`} onClick={() => setTestes((l) => l.filter((_, j) => j !== i))}><X className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setTestes((l) => [...l, { modulo: "", nota: "" }])}>Acrescentar teste</Button>
      </fieldset>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Roleplays</legend>
        <div className="flex flex-wrap gap-3">
          {rp.map((v, i) => (
            <label key={i} className="flex items-center gap-2 text-sm">
              <Checkbox checked={v} onCheckedChange={(c2) => setRp((l) => l.map((x, j) => (j === i ? c2 === true : x)))} />Roleplay {i + 1}
            </label>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setRp((l) => [...l, false])}>Acrescentar roleplay</Button>
        </div>
      </fieldset>
      <Campo rotulo="Execuções" erro={erro}>{(x) => <Input {...x} type="number" min={0} inputMode="numeric" value={exec} onChange={(ev) => setExec(ev.target.value)} />}</Campo>
      <Campo rotulo="Meta de execuções">{(x) => <Input {...x} type="number" min={0} inputMode="numeric" value={meta} onChange={(ev) => setMeta(ev.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function EquipasPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const { edificios, carregando } = useCarteira();
  const { ocorrencias } = useOcorrenciasPorResolver(verOcorrencias);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Equipas"; return () => { document.title = antes; }; }, []);

  const empresas = useMemo(() => empresasDasEquipas(
    activeCompany ? { id: activeCompany.id, nome: activeCompany.name } : null, gestora, edificios.flatMap((b) => b.empresas ?? []),
  ), [activeCompany, gestora, edificios]);
  const abertas = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of ocorrencias as OcorrenciaResumo[]) if (o.responsavel_pessoa_id && o.estado !== "resolvida") m.set(o.responsavel_pessoa_id, (m.get(o.responsavel_pessoa_id) ?? 0) + 1);
    return m;
  }, [ocorrencias]);

  return (
    <div className="space-y-6" data-testid="bmg-equipas">
      <Cabecalho
        migalha="Pessoas do RH da Olyvia"
        titulo="Equipas"
        texto="Quem trabalha em cada empresa, em que edifícios e com que carga esta semana."
      />
      <NotaApoio icone={Users}>
        Fichas geridas no módulo RH da Olyvia: o horário e o telefone vêm de lá. Aqui atribuem-se as pessoas aos edifícios; as tarefas do dia
        fazem-se nas ocorrências, limpezas, turnos e revisões.
      </NotaApoio>
      {gestora && carregando ? <Carregando /> : null}
      {empresas.length === 0 ? <VazioIlustrado titulo="Sem empresa ativa." /> : empresas.map((e) => (
        <SeccaoEmpresa key={e.id} empresa={e} ativa={e.id === activeCompany?.id} abertasDe={(id) => abertas.get(id) ?? 0}
          verOcorrencias={verOcorrencias} podeAbrirRh={tem("hr.pessoas.view")} edificios={edificios} />
      ))}
    </div>
  );
}

export default EquipasPagina;
