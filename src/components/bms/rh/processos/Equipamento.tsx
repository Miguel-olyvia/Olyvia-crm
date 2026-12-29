// A farda e o equipamento: o conjunto da categoria entregue de uma vez e os documentos para assinar.
import { useMemo, useState } from "react";
import { PackageCheck, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEquipamentosCusto } from "@/hooks/hr/useEquipamentosCusto";
import type { TipoEquipamento } from "@/components/rh-exemplo/lib/equipamentos";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useAcoesRh, useDaEmpresa } from "../dadosRh";
import { Alerta, AvisoDeLeitura, BOTAO, LINHA, Seccao, Visto } from "../pecasRh";
import { declaracaoDeEstrangeiro, declaracaoDeViatura, imprimir, normasDeVestuario, termoDeDevolucao, termoDeEntrega } from "../documentosRh";
import { dataPorExtenso } from "../regrasAvisos";
import { ENTRADA_CAMPO, ESCOLHA, lerNumero, type PessoaProcessos } from "./contexto";

export interface Kit { id: string; nome: string; cargo_ids: string[]; itens: { tipo: string; descricao: string }[]; documentos: string[] }
export const COLUNAS_KIT = "id, nome, cargo_ids, itens, documentos";
interface LinhaKit { tipo: string; descricao: string; sim: boolean; valor: string; meses: string; feito: boolean; erro: string | null }

export function Equipamento({ p }: { p: PessoaProcessos }) {
  const podeVer = p.pode("hr.pessoas.retribuicao.view"), podeEntregar = p.pode("hr.pessoas.retribuicao.edit");
  const { equipamentos, erro: falhou, atribuir } = useEquipamentosCusto({ pessoaId: p.id, enabled: podeVer });
  const kits = useDaEmpresa<Kit>("hr_kits_equipamento", COLUNAS_KIT);
  const { refazer } = useAcoesRh();
  const hoje = hojeEmLisboa();
  const [aberto, setAberto] = useState(false);
  const [kitId, setKitId] = useState("");
  const [data, setData] = useState(hoje);
  const [linhas, setLinhas] = useState<LinhaKit[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const tem = useMemo(() => (equipamentos ?? []).filter((e) => e.estado === "atribuido"), [equipamentos]);
  const parte = { nome: p.quem.nome, empresa: p.quem.empresa, cargo: p.quem.cargo };

  const escolher = (id: string) => {
    const kit = kits.dados.find((k) => k.id === id);
    setKitId(id);
    setErro(null);
    setLinhas((kit?.itens ?? []).map((i) => {
      const ja = tem.some((t) => t.tipo === i.tipo && t.descricao.trim().toLowerCase() === i.descricao.trim().toLowerCase());
      return { ...i, sim: !ja && i.tipo !== "viatura", valor: "", meses: "36", feito: ja, erro: null };
    }));
  };
  const abrir = () => {
    const daFuncao = kits.dados.find((k) => p.cargoId !== null && k.cargo_ids.includes(p.cargoId)) ?? (kits.dados.length === 1 ? kits.dados[0] : undefined);
    escolher(daFuncao?.id ?? "");
    setData(hoje);
    setAberto(true);
  };
  const por = (i: number, x: Partial<LinhaKit>) => setLinhas((l) => l.map((y, j) => (j === i ? { ...y, ...x } : y)));

  const entregar = async () => {
    const vao = linhas.map((l, i) => ({ l, i })).filter(({ l }) => l.sim && !l.feito);
    if (vao.length === 0) return setErro("Escolha pelo menos uma coisa para entregar.");
    if (!data) return setErro("Escolha a data da entrega.");
    if (vao.some(({ l }) => lerNumero(l.valor) === null)) return setErro("Falta o valor de cada coisa que vai entregar.");
    setErro(null);
    setAGravar(true);
    let falhas = 0;
    // Uma a uma: se uma falhar, as que já ficaram não se repetem ao tentar outra vez.
    for (const { l, i } of vao) {
      const comum = { pessoaId: p.id, tipo: l.tipo as TipoEquipamento, descricao: l.descricao, valor: lerNumero(l.valor) as number, entrega: data };
      const r = await atribuir(l.tipo === "fardamento" ? comum : { ...comum, forma: "comprado", dataCompra: data, vidaMeses: Math.max(1, Math.round(lerNumero(l.meses) ?? 36)), vidaOrigem: "manual" });
      if (r.ok) por(i, { feito: true, erro: null });
      else {
        falhas += 1;
        por(i, { erro: r.mensagem ?? "Não ficou guardado. Reveja o valor e a data." });
      }
    }
    setAGravar(false);
    await refazer();
    if (falhas > 0) return setErro(falhas === 1 ? "Uma linha não ficou guardada." : `${falhas} linhas não ficaram guardadas.`);
    toast.success("Entrega registada");
    setAberto(false);
    imprimir(termoDeEntrega(parte, vao.map(({ l }) => l.descricao), data));
  };

  return (
    <Seccao titulo="Farda e equipamento" texto="O que a pessoa tem da empresa."
      acoes={podeEntregar ? <Button type="button" variant="secondary" className={BOTAO} disabled={kits.estado !== "pronto" || equipamentos === null} onClick={abrir}><PackageCheck className="h-4 w-4" aria-hidden="true" />Entregar o conjunto</Button> : undefined}>
      {!podeVer ? <AvisoDeLeitura estado="sem_acesso" /> : falhou ? <Alerta>{falhou}</Alerta> : equipamentos === null ? <AvisoDeLeitura estado="a_carregar" /> : tem.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há nada entregue.</p> : (
        <ul className="space-y-2">{tem.map((e) => <li key={e.id} className={LINHA}><span className="min-w-0 flex-1 font-semibold">{e.descricao}</span><span className="text-sm text-muted-foreground">Desde {dataPorExtenso(e.entrega, true)}</span></li>)}</ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {tem.length > 0 ? <Button type="button" variant="ghost" className={BOTAO} onClick={() => p.abrirAba("custo")}>Registar a devolução</Button> : null}
        <Imprimir rotulo="Termo de entrega" disabled={tem.length === 0} onClick={() => imprimir(termoDeEntrega(parte, tem.map((e) => e.descricao), hoje))} />
        <Imprimir rotulo="Termo de devolução" disabled={tem.length === 0} onClick={() => imprimir(termoDeDevolucao(parte, tem.map((e) => e.descricao), hoje))} />
        <Imprimir rotulo="Normas de vestuário" onClick={() => imprimir(normasDeVestuario(parte, hoje))} />
        <Imprimir rotulo="Declaração de viatura" onClick={() => imprimir(declaracaoDeViatura(parte, hoje))} />
        <Imprimir rotulo="Declaração de cidadão estrangeiro" onClick={() => imprimir(declaracaoDeEstrangeiro(parte, hoje))} />
      </div>
      <p className="text-xs text-muted-foreground">Estes textos são modelos simples. Peça aos advogados que os revejam antes de os usar.</p>
      {aberto ? (
        <JanelaForm larga titulo="Entregar o conjunto" descricao="Fica registado na ficha e abre o termo de entrega para assinar" erro={erro} aGravar={aGravar} fechar={() => setAberto(false)} gravarRotulo="Entregar" aoSubmeter={entregar}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="kit" rotulo="Conjunto">
              <select id="kit" className={ESCOLHA} value={kitId} onChange={(e) => escolher(e.target.value)}><option value="">Escolha</option>{kits.dados.map((k) => <option key={k.id} value={k.id}>{k.nome}</option>)}</select>
            </Campo>
            <Campo id="kit-data" rotulo="Entregue em"><input id="kit-data" type="date" className={ESCOLHA} value={data} onChange={(e) => setData(e.target.value)} /></Campo>
          </div>
          {kits.dados.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há conjuntos. Crie-os em «Avisos e prazos», «Configurar».</p> : null}
          <ul className="space-y-2">
            {linhas.map((l, i) => (
              <li key={`${l.tipo}-${l.descricao}`} className={LINHA}>
                <Visto feito={l.sim || l.feito} rotulo={l.descricao} disabled={l.feito || l.tipo === "viatura"} onClick={() => por(i, { sim: !l.sim })} />
                <div className="min-w-0 flex-1 basis-40"><p className="font-semibold">{l.descricao}</p>
                  {l.feito ? <p className="text-sm text-muted-foreground">Já tem</p> : l.tipo === "viatura" ? <p className="text-sm text-muted-foreground">O carro atribui-se na Frota</p> : l.erro ? <p role="alert" className="text-sm text-destructive">{l.erro}</p> : null}
                </div>
                {l.sim && !l.feito ? (
                  <div className="flex flex-wrap gap-2">
                    <label className="text-xs font-semibold text-muted-foreground">Valor em euros<Input inputMode="decimal" className={`${ENTRADA_CAMPO} mt-1 w-28`} value={l.valor} onChange={(e) => por(i, { valor: e.target.value })} /></label>
                    {l.tipo !== "fardamento" ? <label className="text-xs font-semibold text-muted-foreground">Dura (meses)<Input inputMode="numeric" className={`${ENTRADA_CAMPO} mt-1 w-24`} value={l.meses} onChange={(e) => por(i, { meses: e.target.value })} /></label> : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </JanelaForm>
      ) : null}
    </Seccao>
  );
}

const Imprimir = ({ rotulo, onClick, disabled }: { rotulo: string; onClick: () => void; disabled?: boolean }) => (
  <Button type="button" variant="ghost" className={BOTAO} disabled={disabled} onClick={onClick}><Printer className="h-4 w-4" aria-hidden="true" />{rotulo}</Button>
);
