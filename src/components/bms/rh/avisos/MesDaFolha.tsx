// No fim do separador «Contabilidade»: as horas de cada cliente (códigos 100 e 200) e o Ticket Infância do mês.
import { useMemo, useState } from "react";
import { FileDown, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompany } from "@/contexts/CompanyContext";
import { usePermissions } from "@/hooks/usePermissions";
import { downloadStandardXlsx } from "@/lib/exports/xlsxExport";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { lerTudo, textoDoErro, useAcoesRh, useDaEmpresa, useLeitura, type Consulta } from "../dadosRh";
import { Alerta, AvisoDeLeitura, BOTAO, dizer, Seccao } from "../pecasRh";
import { dataPorExtenso } from "../regrasAvisos";
import { ENTRADA_CAMPO, ESCOLHA, lerNumero } from "../processos/contexto";
import { horasPorCliente, SEM_CLIENTE } from "./contas";
import { useEquipaAtiva } from "./useEquipaAtiva";

const nomeFicheiro = (t: string) => `${t}.xlsx`.replace(/[\\/:*?"<>|]/g, " ");
const horas = (min: number) => Math.round((min / 60) * 100) / 100;
const h = (min: number) => `${horas(min).toLocaleString("pt-PT")} h`;

export function HorasPorCliente({ de, ate }: { de: string; ate: string }) {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const pode = hasPermission("hr.assiduidade.view");
  const trabalho = useLeitura<{ id: string; pessoa_id: string; data: string; local_id: string | null; minutos: number | null }>(["horas-ponto", de, ate], (org) => lerTudo("pessoas_horario_realizado", "id, pessoa_id, data, local_id, minutos", (q) => q.eq("organization_id", org).is("deleted_at", null).neq("estado", "rejeitado").gte("data", de).lte("data", ate)), pode);
  const extras = useLeitura<{ id: string; pessoa_id: string; data: string; minutos: number }>(["horas-extra", de, ate], (org) => lerTudo("pessoas_horas_extra", "id, pessoa_id, data, minutos", (q) => q.eq("organization_id", org).eq("estado", "confirmada").gte("data", de).lte("data", ate)), pode);
  const locais = useDaEmpresa<{ id: string; nome: string; tipo: string }>("hr_locais_trabalho", "id, nome, tipo", (q) => q, ["horas"], pode);
  const pessoas = useDaEmpresa<{ id: string; nome_completo: string }>("pessoas", "id, nome_completo", (q) => q, ["nomes"], pode);
  // As visitas só existem nas empresas de serviços: sem elas, contam só os locais do ponto.
  const visitas = useLeitura<{ id: string; tecnico_pessoa_id: string; checkin_em: string; checkout_em: string; cliente_id: string }>(["horas-visitas", de, ate], (org) => lerTudo("bmg_beta_tarefas", "id, tecnico_pessoa_id, checkin_em, checkout_em, cliente_id", (q) => q.or(`empresa_responsavel_id.eq.${org},organization_id.eq.${org}`).is("deleted_at", null).not("tecnico_pessoa_id", "is", null).not("checkout_em", "is", null).gte("checkin_em", `${de}T00:00:00`).lte("checkin_em", `${ate}T23:59:59`)), pode);
  const clientes = useLeitura<{ id: string; nome: string }>(["horas-clientes"], () => lerTudo("bmg_beta_clientes", "id, nome", (q) => q.is("deleted_at", null)), pode);

  const linhas = useMemo(() => {
    const nomeCliente = new Map(clientes.dados.map((c) => [c.id, c.nome]));
    const diaLisboa = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
    return horasPorCliente(
      trabalho.dados.map((t) => ({ ...t, minutos: Number(t.minutos ?? 0) })), extras.dados,
      visitas.dados.map((v) => ({ pessoa_id: v.tecnico_pessoa_id, data: diaLisboa(v.checkin_em), cliente: nomeCliente.get(v.cliente_id) ?? "Cliente retirado", minutos: Math.max(0, Math.round((Date.parse(v.checkout_em) - Date.parse(v.checkin_em)) / 60000)) })),
      new Map(locais.dados.filter((l) => l.tipo === "cliente").map((l) => [l.id, l.nome])),
    );
  }, [trabalho.dados, extras.dados, visitas.dados, clientes.dados, locais.dados]);
  const nomes = useMemo(() => new Map(pessoas.dados.map((p) => [p.id, p.nome_completo])), [pessoas.dados]);
  const leituras = [trabalho, extras, locais, pessoas];
  const estado = leituras.find((l) => l.estado !== "pronto")?.estado ?? (visitas.estado === "a_carregar" || clientes.estado === "a_carregar" ? "a_carregar" : visitas.estado === "erro" || clientes.estado === "erro" ? "erro" : "pronto");
  const semVisitas = estado === "pronto" && [visitas, clientes].some((l) => l.estado === "sem_acesso");
  return (
    <Seccao titulo="Horas por cliente" texto="Código 100 é a hora normal. Código 200 é a hora extra já confirmada."
      acoes={<Button type="button" variant="secondary" className={BOTAO} disabled={estado !== "pronto" || linhas.length === 0} onClick={() => void downloadStandardXlsx({ sheetName: "Horas por cliente", columns: [{ key: "c", header: "Cliente" }, { key: "p", header: "Nome" }, { key: "n", header: "Código 100 (horas)", type: "number" }, { key: "e", header: "Código 200 (horas)", type: "number" }], rows: linhas.flatMap((l) => l.pessoas.map((p) => ({ c: l.cliente, p: nomes.get(p.pessoa_id) ?? "", n: horas(p.normal), e: horas(p.extra) }))) }, nomeFicheiro(`Horas por cliente ${activeCompany?.name ?? ""} ${de} a ${ate}`))}><FileDown className="h-4 w-4" aria-hidden="true" />Descarregar</Button>}>
      <AvisoDeLeitura estado={estado} reler={() => [...leituras, visitas, clientes].forEach((l) => l.reler())} />
      {semVisitas ? <Alerta>A sua conta não vê as visitas aos clientes. As horas sem local ficam em «{SEM_CLIENTE}».</Alerta> : null}
      {estado === "pronto" && linhas.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há horas registadas neste mês.</p> : null}
      {estado === "pronto" ? linhas.map((l) => (
        <details key={l.cliente} className="group rounded-2xl bg-muted/40 px-4">
          <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 py-2"><span className="min-w-0 flex-1 basis-40 font-semibold">{l.cliente}</span><span className="text-sm tabular-nums text-muted-foreground">{h(l.normal)} normais{l.extra > 0 ? `, ${h(l.extra)} extra` : ""}</span></summary>
          <ul className="space-y-1 pb-3 text-sm">{l.pessoas.map((p) => <li key={p.pessoa_id} className="flex justify-between gap-3"><span className="min-w-0 truncate">{nomes.get(p.pessoa_id) ?? "Pessoa retirada"}</span><span className="shrink-0 tabular-nums">{h(p.normal)}{p.extra > 0 ? ` + ${h(p.extra)}` : ""}</span></li>)}</ul>
        </details>
      )) : null}
    </Seccao>
  );
}

const TIPO_FALTA = (f: { justificada: boolean | null }) => (f.justificada === null ? "Falta por justificar" : f.justificada ? "Falta justificada" : "Falta injustificada");
/** O registo de presenças do período da folha, dia a dia, em Excel: o que o relatório do ponto dava. Lê só quando se pede. */
export function RegistoDePresencas({ de, ate }: { de: string; ate: string }) {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const org = activeCompany?.id;
  const [ocupado, setOcupado] = useState(false);
  if (!hasPermission("hr.assiduidade.view") || !org) return null;
  const veAusencias = hasPermission("hr.ausencias.view");
  const descarregar = async () => {
    setOcupado(true);
    try {
      type Dia = { id: string; pessoa_id: string; data: string };
      const doPeriodo = <T,>(tabela: string, colunas: string, mais: (q: Consulta) => Consulta) => lerTudo<T & Dia>(tabela, `id, pessoa_id, data, ${colunas}`, (q) => mais(q.eq("organization_id", org).gte("data", de).lte("data", ate)));
      const [pessoas, ponto, extras, faltas, ausencias, tipos] = await Promise.all([
        lerTudo<{ id: string; nome_completo: string }>("pessoas", "id, nome_completo", (q) => q.eq("organization_id", org)),
        doPeriodo<{ hora_inicio: string; hora_fim: string; minutos: number | null }>("pessoas_horario_realizado", "hora_inicio, hora_fim, minutos", (q) => q.is("deleted_at", null).neq("estado", "rejeitado")),
        doPeriodo<{ minutos: number }>("pessoas_horas_extra", "minutos", (q) => q.eq("estado", "confirmada")),
        doPeriodo<{ minutos: number | null; justificada: boolean | null }>("pessoas_faltas", "minutos, justificada", (q) => q.is("anulado_em", null)),
        veAusencias ? doPeriodo<{ tipo_id: string; fraccao_dia: number }>("pessoas_ausencias_dias", "tipo_id, fraccao_dia", (q) => q.eq("estado", "aprovado")) : [],
        veAusencias ? lerTudo<{ id: string; nome: string }>("hr_ausencias_tipos", "id, nome", (q) => q.eq("organization_id", org)) : [],
      ]);
      const nomes = new Map(pessoas.map((p) => [p.id, p.nome_completo])), nomeTipo = new Map<string, string>(tipos.map((x) => [x.id, x.nome] as [string, string]));
      const linhas = new Map<string, { nome: string; data: string; picagens: string[]; trabalho: number; extra: number; falta: number; notas: Set<string> }>();
      const dia = (x: Dia) => {
        const chave = `${x.pessoa_id}|${x.data}`;
        const l = linhas.get(chave) ?? { nome: nomes.get(x.pessoa_id) ?? "Pessoa retirada", data: x.data, picagens: [], trabalho: 0, extra: 0, falta: 0, notas: new Set<string>() };
        linhas.set(chave, l);
        return l;
      };
      for (const x of ponto) { const l = dia(x); l.trabalho += Number(x.minutos ?? 0); l.picagens.push(`${x.hora_inicio.slice(0, 5)} às ${x.hora_fim.slice(0, 5)}`); }
      for (const x of extras) dia(x).extra += Number(x.minutos);
      for (const x of faltas) { const l = dia(x); l.falta += Number(x.minutos ?? 0); l.notas.add(TIPO_FALTA(x)); }
      for (const x of ausencias) dia(x).notas.add(`${nomeTipo.get(x.tipo_id) ?? "Ausência"}${Number(x.fraccao_dia) < 1 ? " (parte do dia)" : ""}`);
      if (linhas.size === 0) return void toast.info("Ainda não há registos neste período.");
      await downloadStandardXlsx({
        sheetName: "Presenças",
        columns: [{ key: "n", header: "Nome" }, { key: "d", header: "Dia" }, { key: "p", header: "Entradas e saídas" }, { key: "t", header: "Horas", type: "number" }, { key: "e", header: "Horas extra", type: "number" }, { key: "f", header: "Horas de falta", type: "number" }, { key: "o", header: "Observações" }],
        rows: [...linhas.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt") || a.data.localeCompare(b.data)).map((l) => ({ n: l.nome, d: l.data.split("-").reverse().join("/"), p: l.picagens.sort().join(", "), t: horas(l.trabalho), e: horas(l.extra), f: horas(l.falta), o: [...l.notas].join(", ") })),
      }, nomeFicheiro(`Presenças ${activeCompany?.name ?? ""} ${de} a ${ate}`));
    } catch (e) {
      toast.error(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Seccao titulo="Registo de presenças" texto={`Dia a dia, de ${dataPorExtenso(de)} a ${dataPorExtenso(ate)}: picagens, horas extra, faltas${veAusencias ? " e ausências" : ""}.`}
      acoes={<Button type="button" variant="secondary" className={BOTAO} disabled={ocupado} onClick={() => void descarregar()}><FileDown className="h-4 w-4" aria-hidden="true" />{ocupado ? "A preparar…" : "Descarregar"}</Button>} />
  );
}

export interface Beneficio { id: string; pessoa_id: string; valor: number }
export function useTicketsInfancia(mes: string) {
  const { hasPermission } = usePermissions();
  return useDaEmpresa<Beneficio>("pessoas_beneficios", "id, pessoa_id, valor", (q) => q.eq("tipo", "ticket_infancia").eq("mes", mes).is("deleted_at", null), [mes], hasPermission("hr.pessoas.retribuicao.view"));
}
const euros = (n: number) => n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });

/** `mes` é o dia 1 do mês da folha. */
export function TicketInfancia({ mes }: { mes: string }) {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const pode = hasPermission("hr.pessoas.retribuicao.edit");
  const tickets = useTicketsInfancia(mes);
  const anterior = `${mes.slice(5, 7) === "01" ? Number(mes.slice(0, 4)) - 1 : mes.slice(0, 4)}-${String(((Number(mes.slice(5, 7)) + 10) % 12) + 1).padStart(2, "0")}-01`;
  const passados = useTicketsInfancia(anterior);
  const equipa = useEquipaAtiva(tickets.estado === "pronto");
  const { criar, mudar, retirar } = useAcoesRh();
  const [f, setF] = useState<{ id?: string; pessoa: string; valor: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const nome = (id: string) => equipa.pessoas.find((p) => p.id === id)?.nome_completo ?? "Já não trabalha aqui";
  const copiaveis = passados.dados.filter((p) => equipa.pessoas.some((x) => x.id === p.pessoa_id));
  if (tickets.estado === "sem_sql" || tickets.estado === "sem_acesso") return null;
  return (
    <Seccao titulo="Ticket Infância" texto="O valor vem das faturas que a pessoa entrega. Vai também nas observações do mapa."
      acoes={pode && tickets.estado === "pronto" ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setF({ pessoa: "", valor: "" }); }}><Plus className="h-4 w-4" aria-hidden="true" />Juntar</Button> : undefined}>
      <AvisoDeLeitura estado={tickets.estado} reler={tickets.reler} />
      {tickets.estado === "pronto" && tickets.dados.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-muted-foreground">Ninguém neste mês.</p>
          {pode && copiaveis.length > 0 ? <Button type="button" variant="ghost" className={BOTAO} disabled={aGravar} onClick={async () => { setAGravar(true); for (const p of copiaveis) { const r = await criar("pessoas_beneficios", { pessoa_id: p.pessoa_id, tipo: "ticket_infancia", mes, valor: p.valor }); if (r.erro) { await dizer(Promise.resolve(r), ""); break; } } setAGravar(false); }}>Copiar do mês passado ({copiaveis.length})</Button> : null}
        </div>
      ) : null}
      {tickets.dados.length > 0 ? <>
        <ul className="divide-y divide-border/50">{tickets.dados.map((t) => <li key={t.id} className="flex items-center gap-3 py-1.5 text-sm"><span className="min-w-0 flex-1 truncate font-medium">{nome(t.pessoa_id)}</span><strong className="tabular-nums">{euros(Number(t.valor))}</strong>{pode ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setF({ id: t.id, pessoa: t.pessoa_id, valor: String(t.valor).replace(".", ",") }); }}>Mudar</Button> : null}</li>)}</ul>
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-semibold">Total {euros(tickets.dados.reduce((s, t) => s + Number(t.valor), 0))}</p>
          <Button type="button" variant="secondary" className={BOTAO} disabled={equipa.estado !== "pronto"} onClick={() => void downloadStandardXlsx({ sheetName: "Ticket Infância", columns: [{ key: "n", header: "Nome" }, { key: "v", header: "Valor (€)", type: "number" }], rows: tickets.dados.map((t) => ({ n: nome(t.pessoa_id), v: Number(t.valor) })) }, nomeFicheiro(`Ticket Infância ${activeCompany?.name ?? ""} ${mes.slice(0, 7)}`))}><FileDown className="h-4 w-4" aria-hidden="true" />Descarregar</Button></div>
      </> : null}
      {f ? (
        <JanelaForm titulo="Ticket Infância" erro={erro} aGravar={aGravar} fechar={() => setF(null)}
          acaoExtra={f.id ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(retirar("pessoas_beneficios", f.id as string), "Retirado").then((bem) => bem && setF(null))}>Retirar</Button> : undefined}
          aoSubmeter={async () => {
            const valor = lerNumero(f.valor);
            if (!f.pessoa) return setErro("Escolha a pessoa.");
            if (valor === null) return setErro("Escreva o valor, por exemplo 85,50.");
            setAGravar(true);
            const r = f.id ? await mudar("pessoas_beneficios", f.id, { valor }) : await criar("pessoas_beneficios", { pessoa_id: f.pessoa, tipo: "ticket_infancia", mes, valor });
            setAGravar(false);
            if (r.erro) setErro(r.erro);
            else setF(null);
          }}>
          <Campo id="ti-p" rotulo="Pessoa"><select id="ti-p" className={ESCOLHA} disabled={Boolean(f.id)} value={f.pessoa} onChange={(e) => setF({ ...f, pessoa: e.target.value })}><option value="">Escolha</option>{equipa.pessoas.filter((p) => f.id || !tickets.dados.some((t) => t.pessoa_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.nome_completo}</option>)}</select></Campo>
          <Campo id="ti-v" rotulo="Valor em euros"><Input id="ti-v" inputMode="decimal" className={ENTRADA_CAMPO} value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></Campo>
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}
