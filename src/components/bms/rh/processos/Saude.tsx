// Medicina do trabalho, acidentes e certificados de baixa. Só a aptidão e as datas: nada do que o médico escreveu.
import { useState } from "react";
import { Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { Campo, Pastilhas } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { lerTudo, useAcoesRh, useDaPessoa, useLeitura } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, Ficheiros, JanelaTexto, LINHA, Seccao, useFicheirosDaPessoa } from "../pecasRh";
import { dataPorExtenso, proximaConsulta } from "../regrasAvisos";
import { textoAcidente, textoConsulta, TIPO_CONSULTA, type TextoPronto } from "../textosProntos";
import { ENTRADA_CAMPO, ESCOLHA, type PessoaProcessos } from "./contexto";

type TipoConsulta = keyof typeof TIPO_CONSULTA;
type Aptidao = "apto" | "apto_condicionado" | "inapto";
export interface Consulta { id: string; pessoa_id: string; tipo: TipoConsulta; pedida_em: string | null; marcada_para: string | null; realizada_em: string | null; aptidao: Aptidao | null; proxima_em: string | null }
export const COLUNAS_CONSULTA = "id, pessoa_id, tipo, pedida_em, marcada_para, realizada_em, aptidao, proxima_em";
const APTIDAO: readonly { id: Aptidao; nome: string }[] = [{ id: "apto", nome: "Apto" }, { id: "apto_condicionado", nome: "Apto com condições" }, { id: "inapto", nome: "Inapto" }];
const TIPOS = (Object.keys(TIPO_CONSULTA) as TipoConsulta[]).map((id) => ({ id, nome: TIPO_CONSULTA[id] }));
interface Acidente { id: string; data: string; hora: string | null; local: string | null; descricao: string; parte_corpo: string | null; assistencia: string | null; testemunhas: string | null; enviado_em: string | null; processo: string | null; participado_em: string | null; regresso_em: string | null }
interface Nascimento { id: string; data_nascimento: string | null }
interface Baixa { id: string; data_inicio: string; data_fim: string; estado: string; tipo_id: string }
type Janela = { que: "consulta"; c: Partial<Consulta> } | { que: "acidente"; a: Partial<Acidente> } | { que: "texto"; t: TextoPronto; rotulo: string; fazer: () => Promise<boolean> };

export function Saude({ p }: { p: PessoaProcessos }) {
  const podeVer = p.pode("hr.pessoas.saude.view"), podeEditar = p.pode("hr.pessoas.saude.edit");
  const consultas = useDaPessoa<Consulta>("pessoas_medicina", COLUNAS_CONSULTA, p.id, "created_at", false, podeVer);
  const acidentes = useDaPessoa<Acidente>("pessoas_acidentes", "id, data, hora, local, descricao, parte_corpo, assistencia, testemunhas, enviado_em, processo, participado_em, regresso_em", p.id, "data", false, podeVer);
  const ficheiros = useFicheirosDaPessoa(p.id);
  const podeNascimento = p.pode("hr.pessoas.pessoais.view");
  const nascimento = useLeitura<Nascimento>(["nascimento", p.id], (org) => lerTudo<Nascimento>("pessoas_dados_pessoais", "id, data_nascimento", (q) => q.eq("organization_id", org).eq("pessoa_id", p.id)), podeVer && podeNascimento);
  const baixas = useLeitura<Baixa>(["baixas", p.id], async (org) => {
    const tipos = await lerTudo<{ id: string }>("hr_ausencias_tipos", "id", (q) => q.eq("organization_id", org).eq("codigo", "BAIXA_MEDICA"));
    if (tipos.length === 0) return [];
    return lerTudo<Baixa>("pessoas_ausencias_pedidos", "id, data_inicio, data_fim, estado, tipo_id", (q) => q.eq("organization_id", org).eq("pessoa_id", p.id).in("tipo_id", tipos.map((t) => t.id)).in("estado", ["aprovado", "pendente_chefia", "pendente_rh"]).order("data_inicio", { ascending: false }));
  }, podeVer && p.pode("hr.ausencias.view"));
  const { criar, mudar, retirar } = useAcoesRh();
  const [janela, setJanela] = useState<Janela | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const hoje = hojeEmLisboa();
  const abrir = (j: Janela) => { setErro(null); setJanela(j); };

  const gravar = async (tabela: string, id: string | undefined, linha: Record<string, unknown>) => {
    setAGravar(true);
    const r = id ? await mudar(tabela, id, linha) : await criar(tabela, { ...linha, pessoa_id: p.id });
    setAGravar(false);
    if (r.erro) setErro(r.erro);
    else setJanela(null);
  };
  const pedirConsulta = (c: Consulta | null) => abrir({
    que: "texto", t: textoConsulta(p.quem, c?.tipo ?? (consultas.dados.some((x) => x.realizada_em) ? "periodica" : "admissao"), c?.proxima_em ?? (p.vinculo && p.vinculo.data_inicio > hoje ? p.vinculo.data_inicio : null)), rotulo: "Marcar como pedida",
    fazer: () => dizer(c ? mudar("pessoas_medicina", c.id, { pedida_em: hoje }) : criar("pessoas_medicina", { pessoa_id: p.id, tipo: consultas.dados.some((x) => x.realizada_em) ? "periodica" : "admissao", pedida_em: hoje }), "Consulta marcada como pedida"),
  });

  if (!podeVer) return <Seccao titulo="Saúde e segurança"><AvisoDeLeitura estado="sem_acesso" /></Seccao>;
  const c = janela?.que === "consulta" ? janela.c : null;
  const a = janela?.que === "acidente" ? janela.a : null;
  const porC = (x: Partial<Consulta>) => c && setJanela({ que: "consulta", c: { ...c, ...x } });
  const porA = (x: Partial<Acidente>) => a && setJanela({ que: "acidente", a: { ...a, ...x } });
  return (
    <>
      <Seccao titulo="Medicina do trabalho" texto="A Olyvia avisa quando for altura da próxima."
        acoes={podeEditar && consultas.estado === "pronto" ? <><Button type="button" variant="ghost" className={BOTAO} onClick={() => pedirConsulta(null)}><Mail className="h-4 w-4" aria-hidden="true" />Pedir consulta</Button><Button type="button" variant="secondary" className={BOTAO} onClick={() => abrir({ que: "consulta", c: { tipo: consultas.dados.length ? "periodica" : "admissao" } })}><Plus className="h-4 w-4" aria-hidden="true" />Registar</Button></> : undefined}>
        <AvisoDeLeitura estado={consultas.estado} reler={consultas.reler} />
        {consultas.estado === "pronto" && consultas.dados.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há consultas registadas.</p> : null}
        <ul className="space-y-2">
          {consultas.dados.map((x) => (
            <li key={x.id} className={LINHA}>
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold">{TIPO_CONSULTA[x.tipo]}</p>
                <p className="text-sm text-muted-foreground">{x.realizada_em ? `Feita a ${dataPorExtenso(x.realizada_em, true)}${x.proxima_em ? `. Próxima até ${dataPorExtenso(x.proxima_em, true)}` : ""}` : x.marcada_para ? `Marcada para ${dataPorExtenso(x.marcada_para, true)}` : x.pedida_em ? `Pedida a ${dataPorExtenso(x.pedida_em, true)}` : "Por pedir"}</p>
              </div>
              {x.aptidao ? <PilulaRh tom={x.aptidao === "apto" ? "sucesso" : x.aptidao === "inapto" ? "perigo" : "aviso"}>{APTIDAO.find((y) => y.id === x.aptidao)?.nome}</PilulaRh> : null}
              {podeEditar ? <>{!x.pedida_em && !x.realizada_em ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => pedirConsulta(x)}>Pedir</Button> : null}<Button type="button" variant="ghost" className={BOTAO} onClick={() => abrir({ que: "consulta", c: x })}>{x.realizada_em ? "Mudar" : "Atualizar"}</Button></> : null}
              <Ficheiros pessoaId={p.id} area="medicina" refId={x.id} todos={ficheiros} podeEditar={podeEditar} rotulo="Juntar a ficha de aptidão" />
            </li>
          ))}
        </ul>
      </Seccao>

      <Seccao titulo="Acidentes de trabalho" texto="Registe logo no dia. A seguradora tem de saber em 24 horas."
        acoes={podeEditar && acidentes.estado === "pronto" ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => abrir({ que: "acidente", a: { data: hoje } })}><Plus className="h-4 w-4" aria-hidden="true" />Registar</Button> : undefined}>
        <AvisoDeLeitura estado={acidentes.estado} reler={acidentes.reler} />
        {acidentes.estado === "pronto" && acidentes.dados.length === 0 ? <p className="text-sm text-muted-foreground">Sem acidentes registados.</p> : null}
        <ul className="space-y-2">
          {acidentes.dados.map((x) => (
            <li key={x.id} className={LINHA}>
              <div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{dataPorExtenso(x.data, true)}</p><p className="line-clamp-2 text-sm text-muted-foreground">{x.descricao}</p></div>
              <PilulaRh tom={x.participado_em ? "sucesso" : x.enviado_em ? "info" : "perigo"}>{x.participado_em ? "Participado" : x.enviado_em ? "Enviado à seguradora" : "Por enviar"}</PilulaRh>
              {podeEditar ? <>
                {!x.enviado_em ? <Button type="button" className={BOTAO} onClick={() => abrir({ que: "texto", t: textoAcidente(p.quem, x), rotulo: "Marcar como enviado", fazer: () => dizer(mudar("pessoas_acidentes", x.id, { enviado_em: hoje }), "Marcado como enviado") })}><Mail className="h-4 w-4" aria-hidden="true" />Avisar a seguradora</Button> : null}
                <Button type="button" variant="ghost" className={BOTAO} onClick={() => abrir({ que: "acidente", a: x })}>{x.enviado_em && !x.participado_em ? "Já tenho a participação" : "Mudar"}</Button>
              </> : null}
              <Ficheiros pessoaId={p.id} area="acidente" refId={x.id} todos={ficheiros} podeEditar={podeEditar} rotulo="Juntar papéis" />
            </li>
          ))}
        </ul>
      </Seccao>

      {baixas.estado === "sem_acesso" ? null : (
        <Seccao titulo="Certificados de baixa" texto="Cada baixa médica tem de ter o certificado.">
          <AvisoDeLeitura estado={baixas.estado} reler={baixas.reler} />
          {baixas.estado === "pronto" && baixas.dados.length === 0 ? <p className="text-sm text-muted-foreground">Sem baixas médicas.</p> : null}
          <ul className="space-y-2">
            {baixas.dados.map((b) => (
              <li key={b.id} className={LINHA}>
                <p className="min-w-0 flex-1 basis-48 font-semibold">{dataPorExtenso(b.data_inicio, true)} a {dataPorExtenso(b.data_fim, true)}</p>
                {ficheiros.estado === "pronto" ? <>
                  {ficheiros.dados.some((f) => f.area === "baixa" && f.ref_id === b.id) ? <PilulaRh tom="sucesso">Com certificado</PilulaRh> : <PilulaRh tom="aviso">Falta o certificado</PilulaRh>}
                  <Ficheiros pessoaId={p.id} area="baixa" refId={b.id} todos={ficheiros} podeEditar={podeEditar} rotulo="Juntar o certificado" />
                </> : <AvisoDeLeitura estado={ficheiros.estado} reler={ficheiros.reler} />}
              </li>
            ))}
          </ul>
        </Seccao>
      )}

      {janela?.que === "texto" ? <JanelaTexto texto={janela.t} fechar={() => setJanela(null)} enviado={{ rotulo: janela.rotulo, fazer: janela.fazer }} /> : null}
      {c ? (
        <JanelaForm titulo="Consulta de medicina do trabalho" erro={erro} aGravar={aGravar} fechar={() => setJanela(null)}
          acaoExtra={c.id ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(retirar("pessoas_medicina", c.id as string), "Consulta retirada").then((bem) => bem && setJanela(null))}>Retirar</Button> : undefined}
          aoSubmeter={() => {
            if (c.realizada_em && c.realizada_em > hoje) return setErro("A consulta feita não pode ter uma data depois de hoje.");
            if (c.realizada_em && !c.aptidao) return setErro("Diga o resultado: apto, apto com condições ou inapto.");
            return gravar("pessoas_medicina", c.id, { tipo: c.tipo, pedida_em: c.pedida_em || null, marcada_para: c.marcada_para || null, realizada_em: c.realizada_em || null, aptidao: c.realizada_em ? c.aptidao : null, proxima_em: c.realizada_em ? c.proxima_em || null : null });
          }}>
          <Pastilhas rotulo="Tipo de consulta" valor={c.tipo ?? "periodica"} opcoes={TIPOS} aoMudar={(tipo) => porC({ tipo })} />
          <Campo id="med-marcada" rotulo="Marcada para"><input id="med-marcada" type="date" className={ESCOLHA} value={c.marcada_para ?? ""} onChange={(e) => porC({ marcada_para: e.target.value })} /></Campo>
          <Campo id="med-feita" rotulo="Feita em"><input id="med-feita" type="date" max={hoje} className={ESCOLHA} value={c.realizada_em ?? ""} onChange={(e) => porC({ realizada_em: e.target.value, proxima_em: e.target.value ? proximaConsulta(e.target.value, nascimento.dados[0]?.data_nascimento ?? null) : null })} /></Campo>
          {c.realizada_em ? <>
            <Campo id="med-apto" rotulo="Resultado"><select id="med-apto" className={ESCOLHA} value={c.aptidao ?? ""} onChange={(e) => porC({ aptidao: (e.target.value || null) as Aptidao | null })}><option value="">Escolha</option>{APTIDAO.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>
            <Campo id="med-proxima" rotulo="Próxima até" ajuda={nascimento.dados[0]?.data_nascimento ? "A lei pede de 2 em 2 anos, e todos os anos a partir dos 50." : "Falta a data de nascimento. A partir dos 50 anos é todos os anos."}><input id="med-proxima" type="date" className={ESCOLHA} value={c.proxima_em ?? ""} onChange={(e) => porC({ proxima_em: e.target.value })} /></Campo>
          </> : null}
        </JanelaForm>
      ) : null}
      {a ? (
        <JanelaForm larga titulo="Acidente de trabalho" descricao="Os dados que a seguradora pede" erro={erro} aGravar={aGravar} fechar={() => setJanela(null)}
          aoSubmeter={() => {
            if (!a.data || a.data > hoje) return setErro("Confirme o dia do acidente.");
            if ((a.descricao ?? "").trim().length < 3) return setErro("Escreva o que aconteceu.");
            const t = (x: string | null | undefined) => x?.trim() || null;
            return gravar("pessoas_acidentes", a.id, { data: a.data, hora: a.hora || null, local: t(a.local), descricao: a.descricao?.trim(), parte_corpo: t(a.parte_corpo), assistencia: t(a.assistencia), testemunhas: t(a.testemunhas), processo: t(a.processo), participado_em: a.participado_em || null, regresso_em: a.regresso_em || null });
          }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="ac-data" rotulo="Dia"><input id="ac-data" type="date" max={hoje} className={ESCOLHA} value={a.data ?? ""} onChange={(e) => porA({ data: e.target.value })} /></Campo>
            <Campo id="ac-hora" rotulo="Hora"><input id="ac-hora" type="time" className={ESCOLHA} value={a.hora?.slice(0, 5) ?? ""} onChange={(e) => porA({ hora: e.target.value })} /></Campo>
          </div>
          <Campo id="ac-local" rotulo="Onde foi"><Input id="ac-local" maxLength={300} className={ENTRADA_CAMPO} value={a.local ?? ""} onChange={(e) => porA({ local: e.target.value })} /></Campo>
          <Campo id="ac-desc" rotulo="O que aconteceu"><Textarea id="ac-desc" rows={4} maxLength={2000} className="rounded-2xl" value={a.descricao ?? ""} onChange={(e) => porA({ descricao: e.target.value })} /></Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="ac-corpo" rotulo="Parte do corpo"><Input id="ac-corpo" maxLength={200} className={ENTRADA_CAMPO} value={a.parte_corpo ?? ""} onChange={(e) => porA({ parte_corpo: e.target.value })} /></Campo>
            <Campo id="ac-ass" rotulo="Onde foi assistida"><Input id="ac-ass" maxLength={300} className={ENTRADA_CAMPO} value={a.assistencia ?? ""} onChange={(e) => porA({ assistencia: e.target.value })} /></Campo>
          </div>
          <Campo id="ac-test" rotulo="Testemunhas"><Input id="ac-test" maxLength={300} className={ENTRADA_CAMPO} value={a.testemunhas ?? ""} onChange={(e) => porA({ testemunhas: e.target.value })} /></Campo>
          {a.id ? <div className="grid gap-4 sm:grid-cols-3">
            <Campo id="ac-proc" rotulo="N.º do processo"><Input id="ac-proc" maxLength={100} className={ENTRADA_CAMPO} value={a.processo ?? ""} onChange={(e) => porA({ processo: e.target.value })} /></Campo>
            <Campo id="ac-part" rotulo="Participado em"><input id="ac-part" type="date" className={ESCOLHA} value={a.participado_em ?? ""} onChange={(e) => porA({ participado_em: e.target.value })} /></Campo>
            <Campo id="ac-reg" rotulo="Voltou em"><input id="ac-reg" type="date" className={ESCOLHA} value={a.regresso_em ?? ""} onChange={(e) => porA({ regresso_em: e.target.value })} /></Campo>
          </div> : null}
        </JanelaForm>
      ) : null}
    </>
  );
}
