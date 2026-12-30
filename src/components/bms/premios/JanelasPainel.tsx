// As janelas de quem gere os prémios: as regras, registar um pagamento e tratar uma indicação.
import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Phone, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useNegocios } from "@/hooks/bms/useBms";
import { useEquipaPonto } from "@/hooks/bms/usePontoBms";
import { useAnularPremio, useGravarRegras, usePagarPremios, useTratarIndicacao, type AcaoIndicacao } from "@/hooks/bms/usePremiosBms";
import { NOME_FASE } from "@/lib/bms/tipos";
import { hoje } from "../contratos/regrasContratos";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, Carregando, ErroLeitura } from "../pecas";
import { telefoneLimpo } from "../percurso/regrasPercurso";
import { diaPorExtenso, normalizar } from "../tarefas/regrasTarefas";
import { LinhasPremio } from "./pecasPremios";
import { dinheiro, formDasRegras, oQueFalta, premioDoCliente, regrasDoForm, situacao, type IndicacaoGerida, type PorPagar, type RegrasPremios } from "./regrasPremios";

export function JanelaRegras({ regras, fechar }: { regras: RegrasPremios; fechar: () => void }) {
  const id = useId(), gravar = useGravarRegras(), [f, setF] = useState(() => formDasRegras(regras)), [tentou, setTentou] = useState(false);
  const lido = regrasDoForm(f), exemplo = "regras" in lido ? premioDoCliente(lido.regras, 1000) : null;
  const campo = (k: "pessoa_entrada" | "pessoa_6m" | "pessoa_12m" | "cliente_pct" | "cliente_meses", rotulo: string, ajuda?: string) => (
    <Campo id={id + k} rotulo={rotulo} ajuda={ajuda}><Input id={id + k} inputMode={k === "cliente_meses" ? "numeric" : "decimal"} value={f[k]} onChange={(e) => setF((a) => ({ ...a, [k]: e.target.value }))} className="h-12 text-lg font-bold tabular-nums" /></Campo>
  );
  return (
    <JanelaForm titulo="Regras dos prémios" descricao="O que mudares vale para as indicações novas. As que já existem ficam com o valor do dia em que foram feitas." fechar={fechar} aGravar={gravar.isPending} erro={tentou && "erro" in lido ? lido.erro : null}
      aoSubmeter={() => { setTentou(true); if ("regras" in lido) return gravar.mutateAsync(lido.regras).then(fechar, () => undefined); }}>
      <section className="space-y-3"><h3 className="text-lg font-semibold">Por trazer uma pessoa (€)</h3><div className="grid grid-cols-3 gap-3">{campo("pessoa_entrada", "Ao assinar")}{campo("pessoa_6m", "6 meses")}{campo("pessoa_12m", "1 ano")}</div></section>
      <section className="space-y-3"><h3 className="text-lg font-semibold">Por trazer um cliente</h3><div className="grid grid-cols-2 gap-3">{campo("cliente_pct", "% da mensalidade")}{campo("cliente_meses", "Durante (meses)")}</div>
        <p className="pl-1 text-[15px] text-muted-foreground">{exemplo === null ? "Sem percentagem, os colegas veem «por definir»." : <>Um cliente de {dinheiro(1000)} por mês dá <b className="text-foreground">{dinheiro(exemplo)}</b> a quem o trouxe.</>}</p>
      </section>
      <label className="flex min-h-12 items-center justify-between gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px] font-semibold">Aceitar indicações novas<Switch checked={f.ativo} onCheckedChange={(v) => setF((a) => ({ ...a, ativo: v }))} /></label>
    </JanelaForm>
  );
}

export function JanelaPagar({ p, fechar, feito }: { p: PorPagar; fechar: () => void; feito: () => void }) {
  const id = useId(), pagar = usePagarPremios(), [dia, setDia] = useState(hoje());
  return (
    <JanelaForm etiqueta={p.empresa} titulo={p.quem} descricao="Regista só depois de pagares. A app não transfere dinheiro." fechar={fechar} aGravar={pagar.isPending} erro={null} gravarRotulo={`Já paguei ${dinheiro(p.total)}`}
      aoSubmeter={() => pagar.mutateAsync({ quem: p.quem_id, total: p.total, dia }).then(feito, () => undefined)}>
      <ul className="space-y-2">{p.linhas.map((l, i) => <li key={i} className="flex items-center justify-between gap-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px]"><span className="min-w-0 break-words">{l.texto}</span><b className="shrink-0 tabular-nums">{dinheiro(l.valor)}</b></li>)}</ul>
      <Campo id={id} rotulo="Dia em que se pagou"><Input id={id} type="date" required max={hoje()} value={dia} onChange={(e) => setDia(e.target.value)} className="h-12" /></Campo>
    </JanelaForm>
  );
}

interface Opcao { id: string; nome: string; nota: string }
/** Procurar a ficha ou o negócio a que se liga. As parecenças que a base achou vêm primeiro. */
function EscolherAlvo({ i, ligar }: { i: IndicacaoGerida; ligar: (id: string) => void }) {
  const pessoa = i.tipo === "pessoa", equipa = useEquipaPonto(null, pessoa), negocios = useNegocios(), [t, setT] = useState("");
  const q = pessoa ? equipa : negocios;
  const parecidas: Opcao[] = pessoa ? (i.fichas ?? []).map((x) => ({ id: x.id, nome: x.nome, nota: x.empresa })) : (i.negocios ?? []).map((x) => ({ id: x.id, nome: x.nome, nota: NOME_FASE[x.fase] }));
  const todas = useMemo((): Opcao[] => (pessoa ? (equipa.data?.pessoas ?? []).filter((p) => p.pessoa_id !== i.quem_id).map((p) => ({ id: p.pessoa_id, nome: p.nome, nota: p.empresa_nome })) : (negocios.data ?? []).map((x) => ({ id: x.id, nome: x.titulo, nota: NOME_FASE[x.fase] }))), [pessoa, equipa.data, negocios.data, i.quem_id]);
  const lista = t.trim() ? todas.filter((o) => normalizar(o.nome).includes(normalizar(t))).slice(0, 8) : parecidas;
  return (
    <div className="space-y-3">
      <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input aria-label={pessoa ? "Procurar a ficha" : "Procurar o negócio"} placeholder={pessoa ? "Procurar pelo nome" : "Procurar no Pipeline"} value={t} onChange={(e) => setT(e.target.value)} className="h-12 pl-12" /></div>
      {!t.trim() && parecidas.length ? <p className="pl-1 text-sm font-semibold text-muted-foreground">Parece ser:</p> : null}
      {q.isLoading && t.trim() ? <Carregando /> : q.error ? <ErroLeitura erro={q.error} /> : (
        <ul className="space-y-2">{lista.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3 pl-4"><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{o.nome}</span><span className="block text-sm text-muted-foreground">{o.nota}</span></span><BotaoSecundario type="button" onClick={() => ligar(o.id)}>É este</BotaoSecundario></li>
        ))}</ul>
      )}
      {t.trim() && !q.isLoading && !q.error && !lista.length ? <p className="pl-1 text-[15px] text-muted-foreground">Não há ninguém com esse nome.</p> : null}
    </div>
  );
}

export function JanelaTratar({ i, fechar }: { i: IndicacaoGerida; fechar: () => void }) {
  const id = useId(), tratar = useTratarIndicacao(), anular = useAnularPremio(), [recusar, setRecusar] = useState(false), [motivo, setMotivo] = useState(""), [tentou, setTentou] = useState(false);
  const pessoa = i.tipo === "pessoa", falta = oQueFalta(i), tel = telefoneLimpo(i.telefone), ligada = pessoa ? i.pessoa_id : i.negocio_id ?? i.aumento?.cliente_id ?? null, comum = { etiqueta: `Indicado por ${i.quem} · ${i.quem_empresa}`, titulo: i.empresa ?? i.nome, fechar, aGravar: tratar.isPending || anular.isPending };
  const fazer = (acao: AcaoIndicacao, alvo?: string, m?: string) => tratar.mutateAsync({ id: i.id, acao, alvo, motivo: m }).then(() => true, () => false);
  if (recusar) return (
    <JanelaForm {...comum} descricao="A indicação deixa de contar. O colega vê o motivo." voltar={() => setRecusar(false)} gravarRotulo="Recusar" erro={tentou && motivo.trim().length < 3 ? "Diz porquê." : null}
      aoSubmeter={() => { setTentou(true); if (motivo.trim().length >= 3) return fazer("recusar", undefined, motivo).then((ok) => { if (ok) fechar(); }); }}>
      <Campo id={id} rotulo="Porquê"><Textarea id={id} rows={3} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
    </JanelaForm>
  );
  return (
    <JanelaForm {...comum} descricao={situacao(i).texto} erro={null} semGravar aoSubmeter={fechar} larga
      acaoExtra={i.recusada ? <BotaoLigeiro type="button" onClick={() => void fazer("repor")}>Voltar a contar</BotaoLigeiro> : <BotaoLigeiro type="button" className="text-destructive" onClick={() => setRecusar(true)}>Recusar</BotaoLigeiro>}>
      <div className="space-y-3 rounded-3xl bg-card p-4">
        <p className="break-words text-[15px]"><b>{i.nome}</b>{i.telefone ? ` · ${i.telefone}` : ""}{i.email ? <span className="break-all"> · {i.email}</span> : null}</p>
        {i.nota ? <p className="whitespace-pre-wrap break-words text-[15px] text-muted-foreground">{i.nota}</p> : null}
        {tel && !i.recusada ? <BotaoSecundario asChild><a href={`tel:${tel}`}><Phone className="h-4 w-4" aria-hidden="true" />Ligar</a></BotaoSecundario> : null}
      </div>
      {i.motivo && i.recusada ? <p className="text-[15px]"><b>Porquê:</b> {i.motivo}</p> : null}
      {falta ? <p className="text-[15px] font-semibold">{falta}</p> : null}
      {i.por_confirmar && ligada ? <BotaoPrincipal type="button" onClick={() => void fazer("confirmar")}>Está certo, conta</BotaoPrincipal> : null}
      {!ligada && !i.recusada ? (
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">{pessoa ? "Já entrou? Liga a ficha dela" : "Pôr no Pipeline"}</h3>
          {pessoa ? null : <BotaoPrincipal type="button" onClick={() => void fazer("lead")}>Criar uma lead nova</BotaoPrincipal>}
          <EscolherAlvo i={i} ligar={(alvo) => void fazer("ligar", alvo)} />
        </section>
      ) : null}
      {ligada ? (
        <p className="flex flex-wrap items-center gap-2 text-[15px]">{i.aumento ? <>De <b>{dinheiro(Number(i.aumento.antes))}</b> para <b>{dinheiro(Number(i.aumento.depois))}</b>, a partir de {diaPorExtenso(i.aumento.desde)}</> : <>Ligada a <b className="break-words">{pessoa ? i.pessoa_nome : i.negocio}</b></>}
          <BotaoSecundario asChild><Link to={pessoa ? `/rh-exemplo/pessoas/${ligada}` : i.aumento ? `/bmg/clientes/${ligada}?sep=contratos` : `/bmg/pipeline?negocio=${ligada}`}>{pessoa ? "Abrir a ficha" : i.aumento ? "Abrir o contrato" : "Abrir o negócio"}</Link></BotaoSecundario>
          {i.pela_equipa || i.linhas.some((l) => l.estado === "pago") ? null : <BotaoLigeiro type="button" onClick={() => void fazer("desligar")}>Não é esta</BotaoLigeiro>}
        </p>
      ) : null}
      {i.linhas.length ? <LinhasPremio linhas={i.linhas} acao={(l) => (l.estado === "pago" ? <BotaoLigeiro type="button" className="-ml-4 text-sm" onClick={() => anular.mutate({ indicacao: i.id, marco: l.marco, numero: l.numero })}>Afinal não paguei</BotaoLigeiro> : null)} /> : !pessoa && ligada && !i.recusada ? <p className="text-[15px] text-muted-foreground">{i.pct == null ? "Falta definir a percentagem nas regras." : "O valor aparece quando o negócio tiver mensalidade."}</p> : null}
    </JanelaForm>
  );
}
