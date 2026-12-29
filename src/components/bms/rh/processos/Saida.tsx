// A saída de uma pessoa, do princípio ao fim: quem decide, o aviso prévio, as férias que faltam, a compensação e o acesso.
// A base muda o contrato, cria a lista de passos e fecha tudo no dia certo (rpc_hr_saida_registar).
import { useState } from "react";
import { LogOut, Mail, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { useCompany } from "@/contexts/CompanyContext";
import { useAtivosPorDevolver } from "@/hooks/ativos/useAtivosPorDevolver";
import { useFeriadosDaOrganizacao } from "@/hooks/useFeriadosDaOrganizacao";
import { eFeriado } from "@/lib/hr/ausencias";
import { hrRpc } from "@/lib/hr/hrDb";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { cn } from "@/lib/utils";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { lerTudo, useAcoesRh, useConfigRh, useLeitura } from "../dadosRh";
import { Alerta, AvisoDeLeitura, BOTAO, dizer, Ficheiros, JanelaTexto, Seccao, useFicheirosDaPessoa } from "../pecasRh";
import { cartaDeNaoRenovacao, imprimir } from "../documentosRh";
import { dataPorExtenso } from "../regrasAvisos";
import { avisoExigido, compensacao, diasDeCompensacao, diasEntre, feriasCabem, inicioDasFeriasFinais, INICIATIVAS, notaDaSaida, somarDias, type Iniciativa } from "../regrasSaida";
import { textoSaidaContabilidade, textoSaidaPessoa, type TextoPronto } from "../textosProntos";
import { contratoDaSaida, ENTRADA_CAMPO, ESCOLHA, type PessoaProcessos } from "./contexto";

export interface SaidaLinha {
  id: string; pessoa_id: string; vinculo_id: string; iniciativa: Iniciativa; motivo: string; comunicada_em: string; data_fim: string; aviso_exigido_dias: number | null; aviso_dado_dias: number;
  ferias_por_gozar: number | null; ferias_desde: string | null; desligar_acesso: boolean; acesso_desligado_em: string | null; concluida_em: string | null;
}
const COLUNAS = "id, pessoa_id, vinculo_id, iniciativa, motivo, comunicada_em, data_fim, aviso_exigido_dias, aviso_dado_dias, ferias_por_gozar, ferias_desde, desligar_acesso, acesso_desligado_em, concluida_em";
export const useSaidasDaPessoa = (pessoaId: string) => useLeitura<SaidaLinha>(["pessoas_saidas", pessoaId], (org) => lerTudo<SaidaLinha>("pessoas_saidas", COLUNAS, (q) => q.eq("organization_id", org).eq("pessoa_id", pessoaId).is("anulada_em", null).order("data_fim", { ascending: false })));

/** Os dias de férias que a pessoa ainda tem, somando os períodos. */
function useFeriasPorGozar(p: PessoaProcessos, hoje: string, ligada: boolean) {
  return useLeitura<number>(["ferias-por-gozar", p.id], async (org) => {
    const tipos = await lerTudo<{ id: string }>("hr_ausencias_tipos", "id", (q) => q.eq("organization_id", org).eq("codigo", "FERIAS"));
    if (tipos.length === 0) return [];
    const direitos = await lerTudo<{ id: string; periodo_inicio: string }>("pessoas_ausencias_direitos", "id, periodo_inicio", (q) => q.eq("organization_id", org).eq("pessoa_id", p.id).eq("tipo_id", tipos[0].id).is("deleted_at", null).lte("periodo_inicio", hoje));
    let total = 0;
    for (const periodo of new Set(direitos.map((d) => d.periodo_inicio))) {
      const { data, error } = await hrRpc("hr_ausencias_saldo", { _pessoa_id: p.id, _organization_id: org, _tipo_id: tipos[0].id, _periodo_inicio: periodo });
      if (error) throw error;
      total += Number(((data ?? []) as { disponiveis: number | null }[])[0]?.disponiveis ?? 0);
    }
    return direitos.length ? [Math.max(0, total)] : [];
  }, ligada && p.pode("hr.ausencias.direitos.view"));
}

interface Rascunho { iniciativa: Iniciativa | null; motivo: string; comunicada: string; fim: string; ferias: string; feriasDesde: string; compensacao: string; desligar: boolean }
const decimal = (t: string): number | null | "mau" => { if (t.trim() === "") return null; const n = Number(t.replace(/[\s€]/g, "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : "mau"; };
const euros = (n: number) => n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });

export function Saida({ p, nomeTipoContrato }: { p: PessoaProcessos; nomeTipoContrato: string }) {
  const org = useCompany().activeCompany?.id ?? null;
  const podeEditar = p.pode("hr.pessoas.vinculos.edit");
  const saidas = useSaidasDaPessoa(p.id);
  const hoje = hojeEmLisboa();
  const { config } = useConfigRh();
  const { feriados } = useFeriadosDaOrganizacao();
  const ferias = useFeriasPorGozar(p, hoje, podeEditar);
  const { dados: devolver, estado: estadoDevolver, refazer: relerDevolver } = useAtivosPorDevolver({ organizationId: org, pessoaId: p.id, dias: 365, enabled: podeEditar });
  const ficheiros = useFicheirosDaPessoa(p.id);
  const { chamar } = useAcoesRh();
  const [r, setR] = useState<Rascunho | null>(null);
  const [anular, setAnular] = useState<string | null>(null);
  const [texto, setTexto] = useState<TextoPronto | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);

  const v = p.vinculo;
  const contrato = v ? contratoDaSaida(v, p.antiguidade) : null;
  const saida = saidas.dados.find((s) => s.vinculo_id === v?.id) ?? (v ? undefined : saidas.dados[0]);
  const podeVerValor = p.pode("hr.pessoas.retribuicao.view");
  const valor = useLeitura<{ compensacao: number }>(["pessoas_saidas_valores", saida?.id], (o) => lerTudo("pessoas_saidas_valores", "compensacao", (q) => q.eq("organization_id", o).eq("saida_id", saida?.id), false), podeVerValor && Boolean(saida));
  const itens = devolver?.pessoas[0]?.itens.map((i) => i.nome ?? "Equipamento") ?? [];
  const semDevolver = podeEditar && !["ok", "a_carregar"].includes(estadoDevolver);
  const exigido = r?.iniciativa && contrato && r.comunicada ? avisoExigido(r.iniciativa, contrato, r.comunicada, r.fim) : null;
  const daEmpresa = config.compensacao_dias_ano === null ? null : Number(config.compensacao_dias_ano);
  const diasFerias = r ? decimal(r.ferias) : null;
  /** Há férias por gozar e não estão marcadas dentro do tempo que falta: o que ficar por gozar tem de ser pago. */
  const feriasPorPagar = Boolean(r?.comunicada && r.fim) && typeof diasFerias === "number" && diasFerias > 0 && !feriasCabem(r?.feriasDesde || null, r?.comunicada ?? "", r?.fim ?? "", hoje);
  const dado = r?.comunicada && r.fim ? diasEntre(r.comunicada, r.fim) : null;

  /** As contas que dependem da data: refazem-se quando se muda quem decide, o dia da comunicação ou o último dia. */
  const refazer = (x: Rascunho, mudouFim: boolean): Rascunho => {
    if (!x.iniciativa || !contrato || !x.comunicada) return x;
    const aviso = avisoExigido(x.iniciativa, contrato, x.comunicada);
    const fim = mudouFim ? x.fim : x.iniciativa === "termo" && contrato.dataFim ? contrato.dataFim : somarDias(x.comunicada, aviso ?? 0);
    const dias = decimal(x.ferias);
    const conjunto = new Set<string>();
    for (let i = 0; fim && i < 120; i += 1) { const d = somarDias(fim, -i); if (eFeriado(d, feriados)) conjunto.add(d); }
    const desde = typeof dias === "number" && dias > 0 && fim ? inicioDasFeriasFinais(fim, dias, conjunto) : null;
    const comp = !fim ? null : compensacao(diasDeCompensacao(x.iniciativa, contrato, x.comunicada, daEmpresa).dias, p.salarioMensal, contrato.antiguidade ?? contrato.dataInicio, fim);
    return { ...x, fim, feriasDesde: feriasCabem(desde, x.comunicada, fim, hoje) ? desde ?? "" : "", compensacao: comp === null ? "" : String(comp).replace(".", ",") };
  };
  const por = (x: Partial<Rascunho>) => setR((y) => (y ? { ...y, ...x } : y));

  const registar = async () => {
    if (!r || !v) return;
    if (!r.iniciativa) return setErro("Diga quem decidiu a saída.");
    if (r.motivo.trim().length < 3) return setErro("Escreva o motivo. A contabilidade precisa dele.");
    if (!r.comunicada || !r.fim) return setErro("Faltam as datas.");
    if (r.fim < r.comunicada) return setErro("O último dia não pode ser antes da comunicação.");
    const f = decimal(r.ferias), c = decimal(r.compensacao);
    if (f === "mau" || c === "mau") return setErro("Reveja os dias de férias e a compensação: só números.");
    setAGravar(true);
    const g = await chamar("rpc_hr_saida_registar", { p_vinculo_id: v.id, p_iniciativa: r.iniciativa, p_motivo: r.motivo.trim(), p_comunicada_em: r.comunicada, p_data_fim: r.fim, p_aviso_exigido: exigido, p_ferias: f, p_ferias_desde: r.feriasDesde || null, p_compensacao: c, p_desligar_acesso: r.desligar });
    setAGravar(false);
    if (g.erro) return setErro(g.erro);
    setR(null);
    p.mudou();
  };

  if (saidas.estado !== "pronto") return <Seccao titulo="Saída"><AvisoDeLeitura estado={saidas.estado} reler={saidas.reler} /></Seccao>;
  const parte = { nome: p.quem.nome, empresa: p.quem.empresa, cargo: p.quem.cargo };
  return (
    <>
      {saida ? (
        <Seccao titulo={saida.concluida_em ? "Saiu" : "Vai sair"} texto={notaDaSaida(saida).replace(/^./, (l) => l.toUpperCase())} acoes={<PilulaRh tom={saida.concluida_em ? "neutro" : "aviso"}>{saida.concluida_em ? "Fechada" : saida.data_fim < hoje ? "À espera da devolução" : "Em curso"}</PilulaRh>}>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
            <Dado r="Comunicado em" v={dataPorExtenso(saida.comunicada_em, true)} />
            <Dado r="Último dia" v={dataPorExtenso(saida.data_fim, true)} />
            <Dado r="Férias por gozar" v={saida.ferias_por_gozar === null ? "Por confirmar" : `${Number(saida.ferias_por_gozar).toLocaleString("pt-PT")} dias${saida.ferias_desde ? `, desde ${dataPorExtenso(saida.ferias_desde)}` : ""}`} />
            {podeVerValor && valor.estado === "erro" ? <Dado r="Compensação" v="Não foi possível ler" /> : valor.dados.length ? <Dado r="Compensação" v={euros(Number(valor.dados[0].compensacao))} /> : null}
            <Dado r="Acesso" v={saida.acesso_desligado_em ? "Desligado" : !saida.desligar_acesso ? "Fica ligado" : saida.data_fim < hoje ? "Por desligar à mão" : "Desliga-se no fim"} />
            <Dado r="Por devolver" v={itens.length ? itens.join(", ") : estadoDevolver === "ok" ? "Nada" : estadoDevolver === "a_carregar" ? "A ver…" : "Não foi possível ler"} />
          </dl>
          {semDevolver ? <Alerta>Não foi possível ver o que falta devolver. Confirme antes de enviar o email. <Button type="button" variant="secondary" className={BOTAO} onClick={relerDevolver}>Tentar outra vez</Button></Alerta> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" className={BOTAO} onClick={() => setTexto(textoSaidaPessoa(p.quem, { iniciativa: saida.iniciativa, ultimoDia: saida.data_fim, feriasDesde: saida.ferias_desde, ferias: saida.ferias_por_gozar === null ? null : Number(saida.ferias_por_gozar), devolver: itens }))}><Mail className="h-4 w-4" aria-hidden="true" />Email para a pessoa</Button>
            <Button type="button" variant="secondary" className={BOTAO} onClick={() => setTexto(textoSaidaContabilidade(p.quem, { nota: notaDaSaida(saida), ultimoDia: saida.data_fim, ferias: saida.ferias_por_gozar === null ? null : Number(saida.ferias_por_gozar), feriasDesde: saida.ferias_desde }))}><Mail className="h-4 w-4" aria-hidden="true" />Avisar a contabilidade</Button>
            {saida.iniciativa === "termo" && v ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => imprimir(cartaDeNaoRenovacao(parte, { inicio: v.data_inicio, fim: saida.data_fim }, saida.comunicada_em))}><Printer className="h-4 w-4" aria-hidden="true" />Carta de não renovação</Button> : null}
            {podeEditar && !saida.concluida_em ? <Button type="button" variant="ghost" className={cn(BOTAO, "text-muted-foreground")} onClick={() => { setErro(null); setAnular(""); }}>Anular a saída</Button> : null}
          </div>
          {podeEditar ? <Ficheiros pessoaId={p.id} area="saida" refId={saida.id} todos={ficheiros} podeEditar rotulo="Juntar a carta" /> : null}
        </Seccao>
      ) : (
        <Seccao titulo="Saída" texto={v ? `Contrato ${nomeTipoContrato.toLowerCase()}${v.data_fim ? `, até ${dataPorExtenso(v.data_fim, true)}` : ""}.` : "Esta pessoa não tem contrato em vigor."}
          acoes={v && podeEditar ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setR({ iniciativa: null, motivo: "", comunicada: hoje, fim: "", ferias: ferias.dados.length ? String(ferias.dados[0]).replace(".", ",") : "", feriasDesde: "", compensacao: "", desligar: true }); }}><LogOut className="h-4 w-4" aria-hidden="true" />Registar a saída</Button> : undefined} />
      )}
      {texto ? <JanelaTexto texto={texto} emailDaPessoa={p.email} fechar={() => setTexto(null)} /> : null}
      {anular !== null && saida ? (
        <JanelaForm titulo="Anular a saída" descricao={saida.acesso_desligado_em ? "O contrato volta às datas que tinha. O acesso já foi desligado: volte a dá-lo na ficha." : "O contrato volta às datas que tinha"} erro={erro} aGravar={aGravar} fechar={() => setAnular(null)} gravarRotulo="Anular a saída"
          aoSubmeter={async () => {
            if (anular.trim().length < 3) return setErro("Escreva o motivo.");
            setAGravar(true);
            const g = await chamar("rpc_hr_saida_anular", { p_id: saida.id, p_motivo: anular.trim() });
            setAGravar(false);
            if (g.erro) return setErro(g.erro);
            setAnular(null);
            p.mudou();
          }}>
          <Campo id="an-mot" rotulo="Motivo"><Textarea id="an-mot" rows={3} maxLength={500} className="rounded-2xl" value={anular} onChange={(e) => setAnular(e.target.value)} /></Campo>
        </JanelaForm>
      ) : null}
      {r && contrato ? (
        <JanelaForm larga titulo="Registar a saída" descricao={p.quem.nome} erro={erro} aGravar={aGravar} fechar={() => setR(null)} gravarRotulo="Registar a saída" aoSubmeter={registar}>
          <div role="radiogroup" aria-label="Quem decide" className="grid gap-2 sm:grid-cols-2">
            {INICIATIVAS.filter((i) => i.v !== "termo" || contrato.tipoContrato.startsWith("termo_")).map((i) => (
              <button key={i.v} type="button" role="radio" aria-checked={r.iniciativa === i.v} onClick={() => setR(refazer({ ...r, iniciativa: i.v }, false))}
                className={cn("min-h-[4.5rem] rounded-3xl px-4 py-3 text-left transition-shadow duration-200", r.iniciativa === i.v ? "bg-primary text-primary-foreground shadow-lg" : "bg-muted/60 hover:bg-muted")}>
                <span className="block font-bold">{i.titulo}</span><span className="block text-sm opacity-85">{i.texto}</span>
              </button>
            ))}
          </div>
          {r.iniciativa ? <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="sa-com" rotulo="Comunicado em"><input id="sa-com" type="date" className={ESCOLHA} value={r.comunicada} onChange={(e) => setR(refazer({ ...r, comunicada: e.target.value }, r.iniciativa === "termo"))} /></Campo>
              <Campo id="sa-fim" rotulo="Último dia"><input id="sa-fim" type="date" className={ESCOLHA} value={r.fim} onChange={(e) => setR(refazer({ ...r, fim: e.target.value }, true))} /></Campo>
            </div>
            {exigido !== null && dado !== null ? (
              dado >= exigido ? <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-100">{exigido === 0 ? "Não é preciso aviso prévio." : `Aviso prévio cumprido: pedem-se ${exigido} dias e são ${dado}.`}</p>
                : <Alerta>Faltam {exigido - dado} dias de aviso prévio. Pedem-se {exigido} e são {dado}. Confirme com os advogados o que se desconta ou paga.</Alerta>
            ) : null}
            <Campo id="sa-mot" rotulo="Motivo" ajuda="Vai para a contabilidade."><Textarea id="sa-mot" rows={2} maxLength={500} className="rounded-2xl" value={r.motivo} onChange={(e) => por({ motivo: e.target.value })} /></Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="sa-fer" rotulo="Dias de férias por gozar" ajuda={ferias.dados.length ? "É o saldo de hoje. Confirme." : ferias.estado === "erro" ? "Não foi possível ler o saldo. Escreva os dias." : "Sem saldo na Olyvia. Escreva os dias."}><Input id="sa-fer" inputMode="decimal" className={ENTRADA_CAMPO} value={r.ferias} onChange={(e) => setR(refazer({ ...r, ferias: e.target.value }, true))} /></Campo>
              <Campo id="sa-des" rotulo="Férias a partir de" ajuda="A casa não paga férias na saída: gozam-se antes do último dia."><input id="sa-des" type="date" className={ESCOLHA} value={r.feriasDesde} onChange={(e) => por({ feriasDesde: e.target.value })} /></Campo>
            </div>
            {feriasPorPagar ? <Alerta>Estes dias de férias não estão marcados antes do último dia. A lei manda pagar os que ficarem por gozar, e o subsídio de férias. Mude o último dia, ou fale com a contabilidade.</Alerta> : null}
            {r.iniciativa !== "pessoa" && p.pode("hr.pessoas.retribuicao.view") ? <Campo id="sa-comp" rotulo="Compensação em euros" ajuda={`${diasDeCompensacao(r.iniciativa, contrato, r.comunicada || hoje, daEmpresa).porque}${p.salarioMensal === null ? " Falta o salário na ficha." : ""}`}><Input id="sa-comp" inputMode="decimal" className={ENTRADA_CAMPO} value={r.compensacao} onChange={(e) => por({ compensacao: e.target.value })} /></Campo> : null}
            <label className="flex min-h-11 items-center justify-between gap-4 rounded-2xl bg-muted/50 px-4 py-3"><span><span className="block font-semibold">Desligar o acesso à Olyvia</span><span className="block text-sm text-muted-foreground">Acontece sozinho no dia a seguir ao último.</span></span><Switch checked={r.desligar} onCheckedChange={(desligar) => por({ desligar })} /></label>
            {semDevolver ? <Alerta>Não foi possível ver o equipamento por devolver.</Alerta> : null}
            {itens.length ? <Alerta>Tem de devolver: {itens.join(", ")}. O contrato só fecha quando tudo estiver devolvido.</Alerta> : null}
          </> : null}
        </JanelaForm>
      ) : null}
    </>
  );
}
const Dado = ({ r, v }: { r: string; v: string }) => <div className="min-w-0"><dt className="text-xs text-muted-foreground">{r}</dt><dd className="break-words font-semibold">{v}</dd></div>;
