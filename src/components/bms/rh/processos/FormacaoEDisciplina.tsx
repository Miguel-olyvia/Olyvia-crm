// A formação (40 horas por ano) e as ocorrências disciplinares: conversa, advertência escrita e processo.
import { useState } from "react";
import { Mail, Plus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { Campo, Pastilhas } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useAcoesRh, useConfigRh, useDaPessoa } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, Ficheiros, JanelaTexto, LINHA, Seccao, useFicheirosDaPessoa } from "../pecasRh";
import { advertencia, imprimir } from "../documentosRh";
import { dataPorExtenso } from "../regrasAvisos";
import { textoDisciplinar, type TextoPronto } from "../textosProntos";
import { ENTRADA_CAMPO, ESCOLHA, lerNumero, type PessoaProcessos } from "./contexto";

type TipoFormacao = "acolhimento" | "especifica" | "continua";
export const TIPOS_FORMACAO: readonly { id: TipoFormacao; nome: string }[] = [{ id: "acolhimento", nome: "Acolhimento" }, { id: "especifica", nome: "Da função" }, { id: "continua", nome: "Contínua" }];
interface FormacaoLinha { id: string; tipo: TipoFormacao; titulo: string; entidade: string | null; realizada_em: string; horas: number }

export function Formacao({ p }: { p: PessoaProcessos }) {
  const podeVer = p.pode("hr.pessoas.laborais.view"), podeEditar = p.pode("hr.pessoas.laborais.edit");
  const { estado, dados, reler } = useDaPessoa<FormacaoLinha>("pessoas_formacoes", "id, tipo, titulo, entidade, realizada_em, horas", p.id, "realizada_em", false, podeVer);
  const ficheiros = useFicheirosDaPessoa(p.id);
  const { config } = useConfigRh();
  const { criar, mudar, retirar } = useAcoesRh();
  const hoje = hojeEmLisboa(), ano = hoje.slice(0, 4);
  const [f, setF] = useState<(Partial<Omit<FormacaoLinha, "horas">> & { horas: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const esteAno = dados.filter((x) => x.realizada_em.startsWith(ano)).reduce((s, x) => s + Number(x.horas), 0);
  return (
    <Seccao titulo="Formação" texto={estado === "pronto" ? `${esteAno.toLocaleString("pt-PT")} de ${Number(config.formacao_horas).toLocaleString("pt-PT")} horas em ${ano}` : undefined}
      acoes={podeEditar && estado === "pronto" ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setF({ tipo: dados.length ? "continua" : "acolhimento", realizada_em: hoje, horas: "" }); }}><Plus className="h-4 w-4" aria-hidden="true" />Registar</Button> : undefined}>
      <AvisoDeLeitura estado={estado} reler={reler} />
      {estado === "pronto" ? <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${Math.min(100, (esteAno / Math.max(1, Number(config.formacao_horas))) * 100)}%` }} /></div> : null}
      <ul className="space-y-2">
        {dados.map((x) => (
          <li key={x.id} className={LINHA}>
            <div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{x.titulo}</p><p className="text-sm text-muted-foreground">{TIPOS_FORMACAO.find((t) => t.id === x.tipo)?.nome}, {dataPorExtenso(x.realizada_em, true)}{x.entidade ? `, ${x.entidade}` : ""}</p></div>
            <span className="font-semibold tabular-nums">{Number(x.horas).toLocaleString("pt-PT")} h</span>
            {podeEditar ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setF({ ...x, horas: String(x.horas).replace(".", ",") }); }}>Mudar</Button> : null}
            <Ficheiros pessoaId={p.id} area="formacao" refId={x.id} todos={ficheiros} podeEditar={podeEditar} rotulo="Juntar o certificado" />
          </li>
        ))}
      </ul>
      {f ? (
        <JanelaForm titulo="Formação" erro={erro} aGravar={aGravar} fechar={() => setF(null)}
          acaoExtra={f.id ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(retirar("pessoas_formacoes", f.id as string), "Formação retirada").then((bem) => bem && setF(null))}>Retirar</Button> : undefined}
          aoSubmeter={async () => {
            const horas = lerNumero(f.horas);
            if ((f.titulo ?? "").trim().length < 2) return setErro("Escreva o tema da formação.");
            if (!f.realizada_em || f.realizada_em > hoje) return setErro("Escolha o dia em que foi feita.");
            if (horas === null || horas > 400) return setErro("Escreva as horas, por exemplo 4 ou 1,5.");
            const linha = { tipo: f.tipo, titulo: f.titulo?.trim(), entidade: f.entidade?.trim() || null, realizada_em: f.realizada_em, horas };
            setAGravar(true);
            const r = f.id ? await mudar("pessoas_formacoes", f.id, linha) : await criar("pessoas_formacoes", { ...linha, pessoa_id: p.id });
            setAGravar(false);
            if (r.erro) setErro(r.erro);
            else setF(null);
          }}>
          <Pastilhas rotulo="Tipo de formação" valor={f.tipo ?? "continua"} opcoes={TIPOS_FORMACAO} aoMudar={(tipo) => setF({ ...f, tipo })} />
          <Campo id="fo-tit" rotulo="Tema"><Input id="fo-tit" maxLength={200} className={ENTRADA_CAMPO} value={f.titulo ?? ""} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="fo-dia" rotulo="Dia"><input id="fo-dia" type="date" max={hoje} className={ESCOLHA} value={f.realizada_em ?? ""} onChange={(e) => setF({ ...f, realizada_em: e.target.value })} /></Campo>
            <Campo id="fo-h" rotulo="Horas"><Input id="fo-h" inputMode="decimal" className={ENTRADA_CAMPO} value={f.horas} onChange={(e) => setF({ ...f, horas: e.target.value })} /></Campo>
          </div>
          <Campo id="fo-ent" rotulo="Quem deu (opcional)"><Input id="fo-ent" maxLength={200} className={ENTRADA_CAMPO} value={f.entidade ?? ""} onChange={(e) => setF({ ...f, entidade: e.target.value })} /></Campo>
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}

type TipoOcorrencia = "conversa" | "advertencia" | "processo";
const TIPOS_OCORRENCIA: readonly { id: TipoOcorrencia; nome: string }[] = [{ id: "conversa", nome: "Conversa" }, { id: "advertencia", nome: "Advertência" }, { id: "processo", nome: "Processo" }];
const nomeOcorrencia = (t: TipoOcorrencia) => TIPOS_OCORRENCIA.find((x) => x.id === t)?.nome ?? t;
interface Ocorrencia { id: string; tipo: TipoOcorrencia; data: string; motivo: string; descricao: string; enviado_em: string | null; desfecho: string | null }

export function Disciplina({ p }: { p: PessoaProcessos }) {
  const pode = p.pode("hr.pessoas.vinculos.edit");
  const { estado, dados, reler } = useDaPessoa<Ocorrencia>("pessoas_ocorrencias", "id, tipo, data, motivo, descricao, enviado_em, desfecho", p.id, "data", false, pode);
  const ficheiros = useFicheirosDaPessoa(p.id);
  const { criar, mudar, retirar } = useAcoesRh();
  const hoje = hojeEmLisboa();
  const [o, setO] = useState<Partial<Ocorrencia> | null>(null);
  const [texto, setTexto] = useState<{ t: TextoPronto; id: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const parte = { nome: p.quem.nome, empresa: p.quem.empresa, cargo: p.quem.cargo };
  return (
    <Seccao titulo="Disciplina" texto="Primeiro a conversa, depois a advertência escrita e só no fim o processo. Só quem gere contratos vê isto."
      acoes={pode && estado === "pronto" ? <Button type="button" variant="secondary" className={BOTAO} onClick={() => { setErro(null); setO({ tipo: "conversa", data: hoje }); }}><Plus className="h-4 w-4" aria-hidden="true" />Registar</Button> : undefined}>
      <AvisoDeLeitura estado={estado} reler={reler} />
      {estado === "pronto" && dados.length === 0 ? <p className="text-sm text-muted-foreground">Sem ocorrências.</p> : null}
      <ul className="space-y-2">
        {dados.map((x) => (
          <li key={x.id} className={LINHA}>
            <div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{x.motivo}</p><p className="text-sm text-muted-foreground">{dataPorExtenso(x.data, true)}{x.desfecho ? `. ${x.desfecho}` : ""}</p></div>
            <PilulaRh tom={x.tipo === "processo" ? "perigo" : x.tipo === "advertencia" ? "aviso" : "neutro"}>{nomeOcorrencia(x.tipo)}</PilulaRh>
            {x.tipo === "advertencia" ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => imprimir(advertencia(parte, x, hoje))}><Printer className="h-4 w-4" aria-hidden="true" />Imprimir a carta</Button> : null}
            {x.tipo === "processo" ? <Button type="button" variant={x.enviado_em ? "ghost" : "default"} className={BOTAO} onClick={() => setTexto({ id: x.id, t: textoDisciplinar(p.quem, x, dados.filter((y) => y.id !== x.id && y.data <= x.data).map((y) => ({ ...y, tipo: nomeOcorrencia(y.tipo) }))) })}><Mail className="h-4 w-4" aria-hidden="true" />{x.enviado_em ? "Ver o texto" : "Enviar aos advogados"}</Button> : null}
            <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setO(x); }}>Mudar</Button>
            <Ficheiros pessoaId={p.id} area="ocorrencia" refId={x.id} todos={ficheiros} podeEditar={pode} />
          </li>
        ))}
      </ul>
      {texto ? <JanelaTexto texto={texto.t} fechar={() => setTexto(null)} enviado={{ rotulo: "Marcar como enviado", fazer: () => dizer(mudar("pessoas_ocorrencias", texto.id, { enviado_em: hoje }), "Marcado como enviado") }} /> : null}
      {o ? (
        <JanelaForm titulo="Ocorrência" erro={erro} aGravar={aGravar} fechar={() => setO(null)}
          acaoExtra={o.id ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(retirar("pessoas_ocorrencias", o.id as string), "Ocorrência retirada").then((bem) => bem && setO(null))}>Retirar</Button> : undefined}
          aoSubmeter={async () => {
            if (!o.data || o.data > hoje) return setErro("Confirme o dia.");
            if ((o.motivo ?? "").trim().length < 2) return setErro("Escreva o assunto.");
            if ((o.descricao ?? "").trim().length < 3) return setErro("Escreva o que aconteceu.");
            const linha = { tipo: o.tipo, data: o.data, motivo: o.motivo?.trim(), descricao: o.descricao?.trim(), desfecho: o.desfecho?.trim() || null };
            setAGravar(true);
            const r = o.id ? await mudar("pessoas_ocorrencias", o.id, linha) : await criar("pessoas_ocorrencias", { ...linha, pessoa_id: p.id });
            setAGravar(false);
            if (r.erro) setErro(r.erro);
            else setO(null);
          }}>
          <Pastilhas rotulo="Tipo" valor={o.tipo ?? "conversa"} opcoes={TIPOS_OCORRENCIA} aoMudar={(tipo) => setO({ ...o, tipo })} />
          <Campo id="oc-data" rotulo="Dia"><input id="oc-data" type="date" max={hoje} className={ESCOLHA} value={o.data ?? ""} onChange={(e) => setO({ ...o, data: e.target.value })} /></Campo>
          <Campo id="oc-mot" rotulo="Assunto"><Input id="oc-mot" maxLength={200} className={ENTRADA_CAMPO} value={o.motivo ?? ""} onChange={(e) => setO({ ...o, motivo: e.target.value })} /></Campo>
          <Campo id="oc-desc" rotulo="O que aconteceu"><Textarea id="oc-desc" rows={5} maxLength={4000} className="rounded-2xl" value={o.descricao ?? ""} onChange={(e) => setO({ ...o, descricao: e.target.value })} /></Campo>
          {o.id ? <Campo id="oc-fim" rotulo="Como ficou (opcional)"><Textarea id="oc-fim" rows={2} maxLength={1000} className="rounded-2xl" value={o.desfecho ?? ""} onChange={(e) => setO({ ...o, desfecho: e.target.value })} /></Campo> : null}
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}
