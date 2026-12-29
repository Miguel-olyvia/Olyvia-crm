// O que está pendente nesta pessoa, com o que fazer em cada caso.
import { useState } from "react";
import { Check, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { lerTudo, useAcoesRh, useConfigRh, useLeitura } from "../dadosRh";
import { AvisoDeLeitura, BOTAO, dizer, JanelaTexto, LINHA, Seccao } from "../pecasRh";
import { prazoEmPalavras, urgenciaDe, type AvisoRh } from "../regrasAvisos";
import { notaDaSaida } from "../regrasSaida";
import { textoEntrada, textoMudanca, textoSaidaContabilidade, type TextoPronto } from "../textosProntos";
import type { PessoaProcessos } from "./contexto";
import { useSaidasDaPessoa } from "./Saida";

type AvisoComChave = AvisoRh & { chave: string };
export const COLUNAS_AVISO = "id, pessoa_id, chave, tipo, data_limite, titulo, mensagem, link, prioridade, estado, nota, tratado_em, email_em, email_erro, created_at";

export function AvisosDaPessoa({ p, nomeTipoContrato, irParaSaida }: { p: PessoaProcessos; nomeTipoContrato: string; irParaSaida: () => void }) {
  const pode = p.pode("hr.pessoas.vinculos.edit");
  const { estado, dados, reler } = useLeitura<AvisoComChave>(["hr_avisos", p.id], (org) => lerTudo<AvisoComChave>("hr_avisos", COLUNAS_AVISO, (q) => q.eq("organization_id", org).eq("pessoa_id", p.id).eq("estado", "aberto").order("data_limite", { ascending: true })), pode);
  const saidas = useSaidasDaPessoa(p.id);
  const { config } = useConfigRh();
  const { chamar } = useAcoesRh();
  const [texto, setTexto] = useState<{ t: TextoPronto; id: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const hoje = hojeEmLisboa();
  // Sem o SQL ou sem acesso, as outras partes já o dizem. Uma falha não pode parecer «nada a tratar».
  if (estado === "erro") return <Seccao titulo="A tratar"><AvisoDeLeitura estado={estado} reler={reler} /></Seccao>;
  if (estado !== "pronto" || dados.length === 0) return null;

  const nome = `${p.quem.nome.split(" ")[0]} ${p.quem.nome.split(" ").slice(-1)[0]}`;
  const tratar = async (id: string, nota: string | null) => {
    setOcupado(true);
    const bem = await dizer(chamar("rpc_hr_aviso_tratar", { p_id: id, p_tratado: true, p_nota: nota }), "Aviso tratado");
    setOcupado(false);
    return bem;
  };
  const textoDe = (a: AvisoComChave): TextoPronto | null => {
    const v = p.vinculo, s = saidas.dados.find((x) => a.chave === `cont_saida:${x.id}`);
    if (a.chave.startsWith("cont_entrada:") && v) return textoEntrada(p.quem, { inicio: v.data_inicio, tipo: nomeTipoContrato, fim: v.data_fim, horas: v.horas_semanais_equivalentes === null ? null : Number(v.horas_semanais_equivalentes) });
    if (a.chave.startsWith("cont_salario:") || a.chave.startsWith("cont_cargo:")) {
      const desde = /(\d{2})\/(\d{2})\/(\d{4})/.exec(a.mensagem);
      return textoMudanca(p.quem, desde ? `${desde[3]}-${desde[2]}-${desde[1]}` : hoje, config.alteracoes_dia);
    }
    return s ? textoSaidaContabilidade(p.quem, { nota: notaDaSaida(s), ultimoDia: s.data_fim, ferias: s.ferias_por_gozar === null ? null : Number(s.ferias_por_gozar), feriasDesde: s.ferias_desde }) : null;
  };
  return (
    <Seccao titulo="A tratar">
      <ul className="space-y-2">
        {dados.map((a) => {
          const t = textoDe(a);
          return (
            <li key={a.id} className={LINHA}>
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold first-letter:uppercase">{a.titulo.replace(`${p.quem.nome}: `, "").replace(`${nome}: `, "").replace(/^[^:]+: /, "")}</p>
                <p className="text-sm text-muted-foreground">{a.mensagem}</p>
              </div>
              {a.data_limite ? <PilulaRh tom={urgenciaDe(a.data_limite, hoje) === "atrasado" ? "perigo" : urgenciaDe(a.data_limite, hoje) === "semana" ? "aviso" : "neutro"}>{prazoEmPalavras(a.data_limite, hoje)}</PilulaRh> : null}
              <div className="flex flex-wrap gap-1">
                {t ? <Button type="button" className={BOTAO} onClick={() => setTexto({ t, id: a.id })}><Mail className="h-4 w-4" aria-hidden="true" />Escrever o email</Button> : null}
                {a.chave.startsWith("exp_fim:") ? <>
                  <Button type="button" className={BOTAO} disabled={ocupado} onClick={() => void tratar(a.id, "Avaliação do período experimental: fica")}>Fica</Button>
                  <Button type="button" variant="secondary" className={BOTAO} onClick={irParaSaida}>Não fica</Button>
                </> : <Button type="button" variant="ghost" className={BOTAO} disabled={ocupado} onClick={() => void tratar(a.id, null)}><Check className="h-4 w-4" aria-hidden="true" />Já está</Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {texto ? <JanelaTexto texto={texto.t} fechar={() => setTexto(null)} enviado={{ rotulo: "Marcar como enviado", fazer: () => tratar(texto.id, `Enviado a ${hoje}`) }} /> : null}
    </Seccao>
  );
}
