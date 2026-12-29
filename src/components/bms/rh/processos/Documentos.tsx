// Os documentos que a pessoa tem de entregar: pedir pelo portal, marcar como recebido, com a validade e o ficheiro.
import { useState } from "react";
import { Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PilulaRh, type TomPilula } from "@/components/rh-exemplo/visual/PilulaRh";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useAcoesRh, useDaPessoa } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, Ficheiros, LINHA, Seccao, useFicheirosDaPessoa } from "../pecasRh";
import { dataPorExtenso } from "../regrasAvisos";
import { somarDias } from "../regrasSaida";
import { ENTRADA_CAMPO, ESCOLHA, type PessoaProcessos } from "./contexto";

export const TIPOS_DOCUMENTO: Record<string, { nome: string; validade?: boolean }> = {
  identificacao: { nome: "Documento de identificação", validade: true },
  autorizacao_residencia: { nome: "Autorização de residência", validade: true },
  nif_niss: { nome: "Número de contribuinte e da Segurança Social" },
  iban: { nome: "Comprovativo do IBAN" },
  ficha_cadastro: { nome: "Ficha de cadastro assinada" },
  contrato: { nome: "Contrato assinado" },
  carta_conducao: { nome: "Carta de condução", validade: true },
  fotografia: { nome: "Fotografia" },
  registo_criminal: { nome: "Registo criminal", validade: true },
  registo_criminal_origem: { nome: "Registo criminal do país de origem", validade: true },
  declaracao_estrangeiro: { nome: "Declaração de cidadão estrangeiro" },
  outro: { nome: "Outro documento", validade: true },
};
interface Doc { id: string; tipo: string; titulo: string | null; estado: "por_pedir" | "pedido" | "recebido" | "nao_aplicavel"; recebido_em: string | null; valido_ate: string | null }
const ESTADO: Record<Doc["estado"], { nome: string; tom: TomPilula }> = { por_pedir: { nome: "Falta pedir", tom: "aviso" }, pedido: { nome: "Pedido", tom: "info" }, recebido: { nome: "Recebido", tom: "sucesso" }, nao_aplicavel: { nome: "Não se aplica", tom: "neutro" } };
/** O portal tem tipos próprios para estes; os outros vão como «outro», com o nome. */
const NO_PORTAL: Record<string, string> = { identificacao: "cartao_cidadao", iban: "comprovativo_iban", fotografia: "fotografia" };
const nomeDe = (d: Pick<Doc, "tipo" | "titulo">) => (d.tipo === "outro" && d.titulo ? d.titulo : TIPOS_DOCUMENTO[d.tipo]?.nome ?? d.tipo);

export function Documentos({ p }: { p: PessoaProcessos }) {
  const podeVer = p.pode("hr.pessoas.documentos.view"), podeEditar = p.pode("hr.pessoas.documentos.edit");
  const { estado, dados, reler } = useDaPessoa<Doc>("pessoas_docs_admissao", "id, tipo, titulo, estado, recebido_em, valido_ate", p.id, "created_at", true, podeVer);
  const ficheiros = useFicheirosDaPessoa(p.id);
  const { mudar, criar, chamar } = useAcoesRh();
  const hoje = hojeEmLisboa();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [receber, setReceber] = useState<{ d: Doc; em: string; ate: string } | null>(null);
  const [novo, setNovo] = useState<{ tipo: string; titulo: string } | null>(null);
  const faltam = dados.filter((d) => d.estado === "por_pedir" || d.estado === "pedido").length;

  const pedir = async (d: Doc) => {
    setOcupado(true);
    const tipo = NO_PORTAL[d.tipo] ?? "outro";
    const r = await chamar("rpc_hr_portal_pedido_criar", { p_pessoa_id: p.id, p_tipo: tipo, p_titulo: tipo === "outro" ? nomeDe(d) : null, p_nota: null, p_prazo: somarDias(hoje, 7), p_convite_id: null });
    await dizer(r.erro ? Promise.resolve(r) : mudar("pessoas_docs_admissao", d.id, { estado: "pedido", pedido_id: r.id ?? null }), "Pedido enviado para o portal da pessoa, com 7 dias de prazo");
    setOcupado(false);
  };

  return (
    <Seccao titulo="Documentos da pessoa" texto={estado === "pronto" && dados.length > 0 ? (faltam === 0 ? "Está tudo entregue." : `Faltam ${faltam} de ${dados.length}`) : undefined}
      acoes={podeEditar && estado === "pronto" ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setNovo({ tipo: "", titulo: "" }); }}><Plus className="h-4 w-4" aria-hidden="true" />Documento</Button> : undefined}>
      <AvisoDeLeitura estado={estado} reler={reler} />
      {estado === "pronto" && dados.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há documentos na lista.</p> : null}
      <ul className="space-y-2">
        {dados.map((d) => {
          const passou = d.estado === "recebido" && d.valido_ate !== null && d.valido_ate < hoje;
          return (
            <li key={d.id} className={LINHA}>
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold">{nomeDe(d)}</p>
                {d.valido_ate && d.estado === "recebido" ? <p className={passou ? "text-sm font-semibold text-destructive" : "text-sm text-muted-foreground"}>{passou ? "Acabou" : "Válido até"} {passou ? "a " : ""}{dataPorExtenso(d.valido_ate, true)}</p> : null}
              </div>
              <PilulaRh tom={passou ? "perigo" : ESTADO[d.estado].tom}>{passou ? "Fora de prazo" : ESTADO[d.estado].nome}</PilulaRh>
              {podeEditar ? (
                <div className="flex flex-wrap gap-1">
                  {d.estado === "por_pedir" || passou ? <Button type="button" variant="ghost" className={BOTAO} disabled={ocupado} onClick={() => void pedir(d)}><Send className="h-4 w-4" aria-hidden="true" />Pedir pelo portal</Button> : null}
                  {d.estado !== "nao_aplicavel" ? <Button type="button" variant={d.estado === "recebido" ? "ghost" : "secondary"} className={BOTAO} disabled={ocupado} onClick={() => { setErro(null); setReceber({ d, em: d.recebido_em ?? hoje, ate: passou ? "" : d.valido_ate ?? "" }); }}>{d.estado === "recebido" ? "Mudar" : "Já recebi"}</Button> : null}
                  {d.estado === "por_pedir" || d.estado === "nao_aplicavel" ? <Button type="button" variant="ghost" className={BOTAO} disabled={ocupado} onClick={() => void dizer(mudar("pessoas_docs_admissao", d.id, { estado: d.estado === "por_pedir" ? "nao_aplicavel" : "por_pedir" }), "Guardado")}>{d.estado === "por_pedir" ? "Não se aplica" : "Afinal é preciso"}</Button> : null}
                </div>
              ) : null}
              <Ficheiros pessoaId={p.id} area="documento" refId={d.id} todos={ficheiros} podeEditar={podeEditar} />
            </li>
          );
        })}
      </ul>
      {receber ? (
        <JanelaForm titulo={nomeDe(receber.d)} descricao="Marcar como recebido" erro={erro} aGravar={ocupado} fechar={() => setReceber(null)}
          aoSubmeter={async () => {
            if (!receber.em || receber.em > hoje) return setErro("A data em que recebeu não pode ser depois de hoje.");
            setOcupado(true);
            const r = await mudar("pessoas_docs_admissao", receber.d.id, { estado: "recebido", recebido_em: receber.em, valido_ate: receber.ate || null });
            setOcupado(false);
            if (r.erro) setErro(r.erro);
            else setReceber(null);
          }}>
          <Campo id="doc-em" rotulo="Recebido em"><input id="doc-em" type="date" max={hoje} className={ESCOLHA} value={receber.em} onChange={(e) => setReceber({ ...receber, em: e.target.value })} /></Campo>
          {TIPOS_DOCUMENTO[receber.d.tipo]?.validade ? <Campo id="doc-ate" rotulo="Válido até" ajuda="A Olyvia avisa antes de acabar."><input id="doc-ate" type="date" className={ESCOLHA} value={receber.ate} onChange={(e) => setReceber({ ...receber, ate: e.target.value })} /></Campo> : null}
        </JanelaForm>
      ) : null}
      {novo ? (
        <JanelaForm titulo="Juntar à lista" descricao="Um documento que esta pessoa tem de entregar" erro={erro} aGravar={ocupado} fechar={() => setNovo(null)}
          aoSubmeter={async () => {
            if (!novo.tipo) return setErro("Escolha o documento.");
            if (novo.tipo === "outro" && novo.titulo.trim().length < 2) return setErro("Escreva o nome do documento.");
            setOcupado(true);
            const r = await criar("pessoas_docs_admissao", { pessoa_id: p.id, tipo: novo.tipo, titulo: novo.tipo === "outro" ? novo.titulo.trim() : null });
            setOcupado(false);
            if (r.erro) setErro(r.erro);
            else setNovo(null);
          }}>
          <Campo id="doc-tipo" rotulo="Documento">
            <select id="doc-tipo" className={ESCOLHA} value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })}>
              <option value="">Escolha</option>
              {Object.entries(TIPOS_DOCUMENTO).filter(([k]) => k === "outro" || !dados.some((d) => d.tipo === k)).map(([k, t]) => <option key={k} value={k}>{t.nome}</option>)}
            </select>
          </Campo>
          {novo.tipo === "outro" ? <Campo id="doc-titulo" rotulo="Nome"><Input id="doc-titulo" className={ENTRADA_CAMPO} maxLength={200} value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} /></Campo> : null}
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}
