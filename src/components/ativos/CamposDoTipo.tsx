/**
 * Os campos por tipo de um ativo (P3b), um controlo por tipo de dado: texto, número e inteiro (com a unidade como sufixo), data, sim/não e lista de opções.
 * Cada um com etiqueta na língua (pt ou en), ajuda, asterisco e `aria-required` nos obrigatórios, e o erro ligado por `aria-describedby`. `erros` leva a chave do texto
 * (a validação do ecrã) ou o texto já traduzido (o da base, posto no campo pela chave do DETAIL). Um valor com o formato de uma chave de produto ou de um cartão
 * avisa enquanto se escreve. Sim/não tem três respostas (sim, não, sem resposta) porque um campo opcional pode ficar sem valor; a lista mostra a opção desativada
 * que o ativo já tinha, marcada «(desativada)».
 */
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { ajudaDoCampo, rotuloDaOpcao, rotuloDoCampo, type DefCampo, type Lingua, type ValorForm, type ValoresForm } from "./lib/camposTipo";
import { valorEhSegredo } from "./lib/segredo";

interface Props {
  defs: readonly DefCampo[];
  valores: ValoresForm;
  mudar: (chave: string, valor: ValorForm) => void;
  /** Os erros por chave de definição: a chave de um texto traduzido («ativos.campos.val.…») ou o texto já pronto. */
  erros?: Record<string, string>;
  /** O prefixo dos ids (o painel e o diálogo podem estar abertos ao mesmo tempo na árvore). */
  prefixo?: string;
}

const SIM = "sim";
const NAO = "nao";

export function CamposDoTipo({ defs, valores, mudar, erros = {}, prefixo = "campo-tipo" }: Props) {
  const { t, language } = useTranslation();
  const lingua: Lingua = language === "en" ? "en" : "pt";
  if (defs.length === 0) return null;
  return (
    <div className="space-y-4" data-testid="campos-do-tipo">
      {defs.map((d) => {
        const id = `${prefixo}-${d.chave}`;
        const valor = valores[d.chave];
        const erroBruto = erros[d.chave];
        const erro = erroBruto ? (erroBruto.startsWith("ativos.") ? t(erroBruto) : erroBruto) : null;
        const rotulo = rotuloDoCampo(d, lingua);
        const ajuda = ajudaDoCampo(d, lingua) ?? undefined;
        const comUnidade = d.unidade ? `${rotulo} (${d.unidade})` : rotulo;
        const base = { id, label: comUnidade, ajuda, erro, obrigatorio: d.obrigatorio } as const;
        const descricao = descricaoDoCampo(id, { ajuda, erro });
        const comum = {
          id, "aria-required": d.obrigatorio || undefined, "aria-invalid": erro ? true : undefined, "aria-describedby": descricao,
        } as const;

        if (d.tipoDado === "sim_nao") {
          const atual = valor === true ? SIM : valor === false ? NAO : "";
          return (
            <Envolvente key={d.id} {...base}>
              <NativeSelect
                {...comum} className={cn("h-11", erro && "border-destructive")} value={atual}
                options={[{ value: "", label: t("ativos.campos.semValor") }, { value: SIM, label: t("ativos.campos.sim") }, { value: NAO, label: t("ativos.campos.nao") }]}
                onValueChange={(v) => mudar(d.chave, v === SIM ? true : v === NAO ? false : null)}
              />
            </Envolvente>
          );
        }
        if (d.tipoDado === "lista") {
          const opcoes = (d.opcoes ?? []).filter((o) => o.ativa || o.chave === valor);
          return (
            <Envolvente key={d.id} {...base}>
              <NativeSelect
                {...comum} className={cn("h-11", erro && "border-destructive")} value={typeof valor === "string" ? valor : ""}
                options={[
                  { value: "", label: "—" },
                  ...opcoes.map((o) => ({ value: o.chave, label: o.ativa ? rotuloDaOpcao(o, lingua) : t("ativos.campos.opcaoDesativada", { nome: rotuloDaOpcao(o, lingua) }) })),
                ]}
                onValueChange={(v) => mudar(d.chave, v === "" ? null : v)}
              />
            </Envolvente>
          );
        }
        const texto = typeof valor === "string" ? valor : "";
        // O aviso do segredo enquanto se escreve (a base recusa na mesma): só nos textos, e não duplica o erro.
        const avisoSegredo = d.tipoDado === "texto" && !erro && valorEhSegredo(texto);
        return (
          <Envolvente key={d.id} {...base} erro={erro ?? (avisoSegredo ? t("ativos.campos.val.segredo") : null)}>
            <Input
              {...comum} aria-invalid={erro || avisoSegredo ? true : undefined}
              aria-describedby={descricaoDoCampo(id, { ajuda, erro: erro ?? (avisoSegredo ? "x" : null) })}
              type={d.tipoDado === "data" ? "date" : "text"} inputMode={d.tipoDado === "numero" ? "decimal" : d.tipoDado === "inteiro" ? "numeric" : undefined}
              autoComplete="off" value={texto} required={d.obrigatorio} className={cn("min-h-11", (erro || avisoSegredo) && "border-destructive")}
              onChange={(e) => mudar(d.chave, e.target.value)}
            />
          </Envolvente>
        );
      })}
    </div>
  );
}
