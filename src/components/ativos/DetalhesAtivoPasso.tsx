/**
 * O passo da ficha do equipamento no painel de registar e editar um ativo (P3): marca, modelo, código antigo, garantia, fornecedor e, conforme o
 * tipo, os dados de IT (portátil e eletrónica) ou o horímetro (máquinas de serviço). Tudo opcional. Cada campo só aparece no tipo a que serve.
 * O IMEI do telemóvel é o número de série, que vive no formulário do ativo (com a ajuda a dizê-lo).
 */
import { useTranslation } from "@/hooks/useTranslation";
import { CamposHorimetro } from "./CamposHorimetro";
import { CamposIt } from "./CamposIt";
import { CamposMarcaModelo } from "./CamposMarcaModelo";
import { SeletorFornecedor, type EstadoFornecedores } from "./SeletorFornecedor";
import { aceitaHorimetro, aceitaIt, type DetalhesFicha } from "./lib/detalhesAtivo";
import type { CampoAtivo } from "./lib/errosAtivo";
import type { GrupoAtivo, OpcoesPatrimonio } from "./lib/tipos";

interface Props {
  grupo: GrupoAtivo;
  tipo: string;
  detalhes: DetalhesFicha;
  mudar: (parcial: Partial<DetalhesFicha>) => void;
  /** O texto do erro de um campo (já traduzido), ou `null`. */
  erro: (campo: CampoAtivo) => string | null;
  /** `null` enquanto carregam, ou se não puderam ser lidas: o formulário funciona sem sugestões nem fornecedores. */
  opcoes: OpcoesPatrimonio | null;
  /** O fornecedor com que o ativo abriu, para não se perder a ligação se a lista não o traz. */
  fornecedorAtual?: { id: string; nome: string | null; apagado: boolean } | null;
  /** A máquina que se edita (vazio num registo novo), para o horímetro mostrar a última leitura das requisições. */
  ativoId?: string | null;
  /** A leitura das opções ainda corre. */
  aCarregarOpcoes?: boolean;
  /** A leitura das opções terminou sem as obter. */
  falhouOpcoes?: boolean;
}

/** O estado da lista de fornecedores: a carregar, falhada, vazia por falta de permissão (a base diz-o), ou lida. */
function estadoDosFornecedores(opcoes: OpcoesPatrimonio | null, aCarregar: boolean, falhou: boolean): EstadoFornecedores {
  if (aCarregar) return "carregar";
  if (falhou) return "falhou";
  if (opcoes && !opcoes.podeVerFornecedores) return "semPermissao";
  return "ok";
}

export function DetalhesAtivoPasso({ grupo, tipo, detalhes, mudar, erro, opcoes, fornecedorAtual, ativoId = null, aCarregarOpcoes = false, falhouOpcoes = false }: Props) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4 border-t pt-4" data-testid="detalhes-ficha">
      <h4 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t("ativos.ficha.titulo")}</h4>
      <CamposMarcaModelo detalhes={detalhes} mudar={mudar} erro={erro} marcas={opcoes?.marcas ?? []} modelos={opcoes?.modelos ?? []} />
      <SeletorFornecedor
        id="ativo-fornecedor" valor={detalhes.fornecedorId} aoMudar={(id) => mudar({ fornecedorId: id })} fornecedores={opcoes?.fornecedores ?? []}
        atual={fornecedorAtual} erro={erro("fornecedor")} estado={estadoDosFornecedores(opcoes, aCarregarOpcoes, falhouOpcoes)}
      />
      {aceitaIt(grupo, tipo) && <CamposIt detalhes={detalhes} mudar={mudar} erro={erro} />}
      {aceitaHorimetro(grupo) && <CamposHorimetro detalhes={detalhes} mudar={mudar} erro={erro} ativoId={ativoId} />}
    </div>
  );
}
