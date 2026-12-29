// O que se vê para a empresa inteira: a medicina, a formação, o mapa de férias e os salários de janeiro.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PilulaRh, type TomPilula } from "@/components/rh-exemplo/visual/PilulaRh";
import { useCompany } from "@/contexts/CompanyContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useCargos } from "@/hooks/useCargos";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { cn } from "@/lib/utils";
import { lerTudo, textoDoErro, useConfigRh, useDaEmpresa, useLeitura } from "../dadosRh";
import { Alerta, AvisoDeLeitura, BOTAO, Seccao } from "../pecasRh";
import { imprimir, mapaDeFerias } from "../documentosRh";
import { ENTRADA_CAMPO, ESCOLHA, lerNumero } from "../processos/contexto";
import { dataPorExtenso } from "../regrasAvisos";
import { diasEntre } from "../regrasSaida";
import { minimoDoCargo, salarioNoDia } from "./contas";
import { useEquipaAtiva, type PessoaAtiva } from "./useEquipaAtiva";

const LINHA_LISTA = "flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const ficha = (id: string) => `/rh-exemplo/pessoas/${id}?aba=processos`;
function LinhaPessoa({ p, texto, tom, estado }: { p: PessoaAtiva; texto: string; tom: TomPilula; estado: string }) {
  return (
    <li><Link to={ficha(p.id)} className={LINHA_LISTA}>
      <span className="min-w-0 flex-1 basis-48"><span className="block truncate font-semibold">{p.nome_completo}</span><span className="block text-sm text-muted-foreground">{texto}</span></span>
      <PilulaRh tom={tom}>{estado}</PilulaRh><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
    </Link></li>
  );
}

interface Consulta { id: string; pessoa_id: string; pedida_em: string | null; marcada_para: string | null; realizada_em: string | null; proxima_em: string | null }
export function PainelMedicina() {
  const { hasPermission } = usePermissions();
  const pode = hasPermission("hr.pessoas.saude.view");
  const equipa = useEquipaAtiva(pode);
  const consultas = useDaEmpresa<Consulta>("pessoas_medicina", "id, pessoa_id, pedida_em, marcada_para, realizada_em, proxima_em", (q) => q.is("deleted_at", null), [], pode);
  const hoje = hojeEmLisboa();
  const linhas = useMemo(() => equipa.pessoas.map((p) => {
    const dela = consultas.dados.filter((c) => c.pessoa_id === p.id);
    const ultima = dela.filter((c) => c.realizada_em).sort((a, b) => (b.realizada_em ?? "").localeCompare(a.realizada_em ?? ""))[0];
    const aberta = dela.find((c) => !c.realizada_em);
    const falta = ultima?.proxima_em ? diasEntre(hoje, ultima.proxima_em) : null;
    const texto = ultima ? `Última a ${dataPorExtenso(ultima.realizada_em as string, true)}${ultima.proxima_em ? `. Próxima até ${dataPorExtenso(ultima.proxima_em, true)}` : ""}` : "Sem consulta registada";
    if (aberta) return { p, texto, peso: 1, tom: "info" as const, estado: aberta.marcada_para ? `Marcada para ${dataPorExtenso(aberta.marcada_para)}` : aberta.pedida_em ? "Pedida" : "Por pedir" };
    if (!ultima || falta === null || falta < 0) return { p, texto, peso: 0, tom: "perigo" as const, estado: ultima ? (falta === null ? "Sem data da próxima" : "Fora do prazo") : "Em falta" };
    return falta <= 60 ? { p, texto, peso: 2, tom: "aviso" as const, estado: "A acabar" } : { p, texto, peso: 3, tom: "sucesso" as const, estado: "Em dia" };
  }).sort((a, b) => a.peso - b.peso), [equipa.pessoas, consultas.dados, hoje]);
  const estado = equipa.estado !== "pronto" ? equipa.estado : consultas.estado;
  const emDia = linhas.filter((l) => l.peso >= 2).length;
  return (
    <Seccao titulo="Medicina do trabalho" texto={estado === "pronto" ? `${emDia} de ${linhas.length} em dia` : undefined}>
      <AvisoDeLeitura estado={estado} reler={() => { equipa.reler(); consultas.reler(); }} />
      {estado === "pronto" ? <ul className="space-y-1">{linhas.map((l) => <LinhaPessoa key={l.p.id} {...l} />)}</ul> : null}
    </Seccao>
  );
}

export function PainelFormacao() {
  const { hasPermission } = usePermissions();
  const pode = hasPermission("hr.pessoas.laborais.view");
  const equipa = useEquipaAtiva(pode);
  const [ano, setAno] = useState(Number(hojeEmLisboa().slice(0, 4)));
  const horas = useDaEmpresa<{ id: string; pessoa_id: string; horas: number }>("pessoas_formacoes", "id, pessoa_id, horas", (q) => q.is("deleted_at", null).gte("realizada_em", `${ano}-01-01`).lte("realizada_em", `${ano}-12-31`), [ano], pode);
  const { config } = useConfigRh();
  const alvo = Number(config.formacao_horas);
  const linhas = useMemo(() => {
    const soma = new Map<string, number>();
    horas.dados.forEach((h) => soma.set(h.pessoa_id, (soma.get(h.pessoa_id) ?? 0) + Number(h.horas)));
    return equipa.pessoas.map((p) => ({ p, h: soma.get(p.id) ?? 0 })).sort((a, b) => a.h - b.h);
  }, [equipa.pessoas, horas.dados]);
  const estado = equipa.estado !== "pronto" ? equipa.estado : horas.estado;
  return (
    <Seccao titulo="Formação" texto={estado === "pronto" ? `${linhas.filter((l) => l.h >= alvo).length} de ${linhas.length} já têm ${alvo.toLocaleString("pt-PT")} horas` : undefined} acoes={<Ano ano={ano} mudar={setAno} />}>
      <AvisoDeLeitura estado={estado} reler={() => { equipa.reler(); horas.reler(); }} />
      {estado === "pronto" ? <ul className="space-y-1">{linhas.map(({ p, h }) => <LinhaPessoa key={p.id} p={p} texto={p.cargo ?? "Sem cargo"} tom={h >= alvo ? "sucesso" : h > 0 ? "aviso" : "neutro"} estado={`${h.toLocaleString("pt-PT")} de ${alvo.toLocaleString("pt-PT")} h`} />)}</ul> : null}
    </Seccao>
  );
}

function Ano({ ano, mudar }: { ano: number; mudar: (a: number) => void }) {
  return (
    <div className="flex items-center rounded-full bg-muted/60" role="group" aria-label="Ano">
      <button type="button" aria-label="Ano anterior" className="grid h-11 w-11 place-items-center rounded-full hover:bg-muted" onClick={() => mudar(ano - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
      <span className="font-bold tabular-nums" aria-live="polite">{ano}</span>
      <button type="button" aria-label="Ano seguinte" className="grid h-11 w-11 place-items-center rounded-full hover:bg-muted" onClick={() => mudar(ano + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  );
}

export function PainelFerias() {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const pode = hasPermission("hr.ausencias.view");
  const equipa = useEquipaAtiva(pode);
  const [ano, setAno] = useState(() => { const h = hojeEmLisboa(); return Number(h.slice(0, 4)) + (h.slice(5, 7) >= "11" ? 1 : 0); });
  const pedidos = useLeitura<{ id: string; pessoa_id: string; data_inicio: string; data_fim: string }>(["mapa-ferias", ano], async (org) => {
    const tipos = await lerTudo<{ id: string }>("hr_ausencias_tipos", "id", (q) => q.eq("organization_id", org).eq("codigo", "FERIAS"));
    return tipos.length === 0 ? [] : lerTudo("pessoas_ausencias_pedidos", "id, pessoa_id, data_inicio, data_fim", (q) => q.eq("organization_id", org).in("tipo_id", tipos.map((t) => t.id)).eq("estado", "aprovado").lte("data_inicio", `${ano}-12-31`).gte("data_fim", `${ano}-01-01`).order("data_inicio", { ascending: true }));
  }, pode);
  const linhas = useMemo(() => equipa.pessoas.map((p) => ({ id: p.id, nome: p.nome_completo, periodos: pedidos.dados.filter((x) => x.pessoa_id === p.id).map((x) => ({ de: x.data_inicio, ate: x.data_fim })) })), [equipa.pessoas, pedidos.dados]);
  const estado = equipa.estado !== "pronto" ? equipa.estado : pedidos.estado;
  const semMarcar = linhas.filter((l) => l.periodos.length === 0).length;
  return (
    <Seccao titulo="Mapa de férias" texto="Tem de estar afixado de 15 de abril a 31 de outubro. Só entram férias aprovadas."
      acoes={<div className="flex flex-wrap items-center gap-2"><Ano ano={ano} mudar={setAno} /><Button type="button" className={BOTAO} disabled={estado !== "pronto" || linhas.length === 0} onClick={() => imprimir(mapaDeFerias(activeCompany?.name ?? "", ano, linhas))}><Printer className="h-4 w-4" aria-hidden="true" />Imprimir</Button></div>}>
      <AvisoDeLeitura estado={estado} reler={() => { equipa.reler(); pedidos.reler(); }} />
      {estado === "pronto" && semMarcar > 0 ? <Alerta>{semMarcar === 1 ? "Uma pessoa ainda não tem férias marcadas" : `${semMarcar} pessoas ainda não têm férias marcadas`} em {ano}.</Alerta> : null}
      {estado === "pronto" ? (
        <ul className="divide-y divide-border/50">{linhas.map((l) => (
          <li key={l.id} className="flex flex-wrap gap-x-4 gap-y-1 py-3"><span className="min-w-0 flex-1 basis-44 font-semibold">{l.nome}</span><span className={cn("flex-[2] basis-64 text-sm", l.periodos.length === 0 && "text-muted-foreground")}>{l.periodos.length ? l.periodos.map((x) => (x.de === x.ate ? dataPorExtenso(x.de) : `${dataPorExtenso(x.de)} a ${dataPorExtenso(x.ate)}`)).join("; ") : "Por marcar"}</span></li>
        ))}</ul>
      ) : null}
    </Seccao>
  );
}

const euros = (n: number) => n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
/** Todos os cargos de uma vez: o valor de hoje, o novo e o aviso de quem fica abaixo do mínimo. */
export function PainelSalarios() {
  const { hasPermission } = usePermissions();
  const podeVer = hasPermission("hr.pessoas.retribuicao.view"), podeMudar = hasPermission("hr.cargos.salario.alterar");
  const cfg = useConfigRh(), { config } = cfg;
  const { cargos, periodos, periodosLoading, periodosError, isLoading, error, definirSalario } = useCargos();
  const equipa = useEquipaAtiva(podeVer);
  const hoje = hojeEmLisboa();
  const [desde, setDesde] = useState(() => (hoje.slice(5) === "01-01" ? hoje : `${Number(hoje.slice(0, 4)) + (hoje.slice(5, 7) === "01" ? 0 : 1)}-01-01`));
  const [novos, setNovos] = useState<Record<string, string>>({});
  const [aGravar, setAGravar] = useState(false);
  const [falhas, setFalhas] = useState<Record<string, string>>({});
  const minimo = config.salario_minimo === null ? null : Number(config.salario_minimo);
  const dia = desde < hoje ? hoje : desde;
  const linhas = useMemo(() => cargos.filter((c) => c.activo).map((c) => {
    const s = salarioNoDia(periodos, c.id, dia);
    return { c, s, valor: s ? Number(s.salario_base) : null, n: equipa.pessoas.filter((p) => p.cargo_id === c.id).length, min: minimoDoCargo(minimo, c.horas_referencia === null ? null : Number(c.horas_referencia)) };
  }).sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || a.c.nome.localeCompare(b.c.nome, "pt")), [cargos, periodos, dia, equipa.pessoas, minimo]);
  if (!podeVer) return <Seccao titulo="Salários"><AvisoDeLeitura estado="sem_acesso" /></Seccao>;
  const parada = [cfg, equipa].find((l) => l.estado !== "pronto");
  if (parada) return <Seccao titulo="Salários"><AvisoDeLeitura estado={parada.estado} reler={() => { cfg.reler(); equipa.reler(); }} /></Seccao>;
  if (isLoading || periodosLoading) return <Seccao titulo="Salários"><AvisoDeLeitura estado="a_carregar" /></Seccao>;
  if (error || periodosError) return <Seccao titulo="Salários"><AvisoDeLeitura estado="erro" /></Seccao>;

  const abaixo = linhas.filter((l) => l.s?.periodicidade === "mensal" && l.min !== null && l.valor !== null && l.valor < l.min);
  const mudancas = linhas.filter((l) => (novos[l.c.id] ?? "").trim() !== "");
  const gravar = async () => {
    if (!desde || desde < hoje) return void toast.error("A mudança só pode valer de hoje em diante.");
    const mas = mudancas.filter((l) => lerNumero(novos[l.c.id]) === null);
    if (mas.length) return setFalhas(Object.fromEntries(mas.map((l) => [l.c.id, "Escreva um valor, por exemplo 950."])));
    setAGravar(true);
    const erros: Record<string, string> = {};
    let bem = 0;
    // Um a um: a base refaz os salários de quem tem cada cargo, e assim sabe-se qual falhou.
    for (const l of mudancas) {
      try {
        await definirSalario(l.c.id, lerNumero(novos[l.c.id]) as number, (l.s?.periodicidade ?? "mensal") as Parameters<typeof definirSalario>[2], desde, "Atualização dos salários");
        bem += 1;
        setNovos(({ [l.c.id]: _, ...resto }) => resto);
      } catch (e) {
        erros[l.c.id] = textoDoErro(e);
      }
    }
    setAGravar(false);
    setFalhas(erros);
    if (bem) toast.success(bem === 1 ? "Um cargo atualizado" : `${bem} cargos atualizados`);
    if (Object.keys(erros).length) toast.error("Há cargos que não ficaram gravados. O motivo está em cada um.");
  };
  return (
    <Seccao titulo="Salários por cargo" texto="Escreva só os que mudam. Quem tem o cargo passa logo a receber o valor novo a partir dessa data."
      acoes={podeMudar ? <label className="flex items-center gap-2 text-sm font-medium">Vale desde<input type="date" min={hoje} className={cn(ESCOLHA, "w-auto")} value={desde} onChange={(e) => setDesde(e.target.value)} /></label> : undefined}>
      {minimo === null ? <Alerta>Falta escrever o salário mínimo em «Configurar». Sem ele, a Olyvia não avisa quem fica abaixo.</Alerta>
        : abaixo.length ? <Alerta>{abaixo.length === 1 ? "Há um cargo" : `Há ${abaixo.length} cargos`} abaixo do salário mínimo de {euros(minimo)}, contando as horas: {abaixo.map((l) => l.c.nome).join(", ")}.
          {podeMudar ? <Button type="button" variant="secondary" className={cn(BOTAO, "mt-2 flex")} onClick={() => setNovos((n) => ({ ...n, ...Object.fromEntries(abaixo.map((l) => [l.c.id, String(l.min).replace(".", ",")])) }))}>Pôr estes no mínimo</Button> : null}</Alerta> : null}
      {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há cargos.</p> : null}
      <ul className="space-y-1">
        {linhas.map((l) => (
          <li key={l.c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-muted/40 px-4 py-3">
            <div className="min-w-0 flex-1 basis-44"><p className="font-semibold">{l.c.nome}</p><p className="text-sm text-muted-foreground">{l.n === 1 ? "1 pessoa" : `${l.n} pessoas`}{l.c.horas_referencia ? `, ${Number(l.c.horas_referencia).toLocaleString("pt-PT")} h por semana` : ""}</p></div>
            <span className="tabular-nums">{l.valor === null ? "Sem salário" : `${euros(l.valor)}${l.s?.periodicidade === "mensal" ? "" : ` por ${l.s?.periodicidade === "anual" ? "ano" : l.s?.periodicidade === "semanal" ? "semana" : "hora"}`}`}</span>
            {podeMudar ? <Input inputMode="decimal" aria-label={`Novo salário de ${l.c.nome}`} placeholder="Novo" className={cn(ENTRADA_CAMPO, "w-28 text-right")} value={novos[l.c.id] ?? ""} onChange={(e) => setNovos({ ...novos, [l.c.id]: e.target.value })} /> : null}
            {falhas[l.c.id] ? <p role="alert" className="w-full text-sm text-destructive">{falhas[l.c.id]}</p> : null}
          </li>
        ))}
      </ul>
      {podeMudar ? <Button type="button" className={BOTAO} disabled={mudancas.length === 0 || aGravar} onClick={() => void gravar()}>{aGravar ? "A gravar…" : mudancas.length ? `Gravar ${mudancas.length === 1 ? "1 cargo" : `${mudancas.length} cargos`}` : "Gravar"}</Button> : null}
    </Seccao>
  );
}
