// Uma cópia do contrato assinado, para imprimir ou guardar em PDF pela janela do próprio browser. Todo o texto entra como texto, nunca como HTML.
import { SERVICOS } from "@/lib/bms/tipos";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { metros } from "./regrasLevantamento";
import { textoRotina } from "./orcamento/contas";
import { diasDoTrabalho } from "./contrato/minuta";
import { cadaQuanto, comIva, dinheiro, eUnica, semCondicoes, type LinhaProposta, type Percurso } from "./regrasPercurso";

const seguro = (v: unknown): string => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const itens = (l: LinhaProposta): string => (l.itens ?? []).map((i) => {
  const posto = l.servico === "concierge", mais = [i.m2 ? metros(i.m2) : i.qtd > 1 ? `${i.qtd} ${posto ? "pessoas" : "unidades"}` : "", textoRotina(i, posto), i.detalhe].filter(Boolean).join(" · ");
  return `<tr class="i"><td>${seguro(i.nome)}${mais ? `<br><small>${seguro(mais)}</small>` : ""}</td><td class="v">${i.valor == null ? "" : i.valor > 0 ? seguro(dinheiro(i.valor)) : "Incluído"}</td></tr>`;
}).join("");
const parte = (nome: string, nif?: string | null, morada?: string | null, representante?: string | null): string => `<b>${seguro(nome)}</b>${nif ? `, NIF ${seguro(nif)}` : ""}${morada ? `, ${seguro(morada)}` : ""}${representante ? `, representada por ${seguro(representante)}` : ""}`;

export function htmlDoContrato(p: Percurso): string {
  const c = p.contrato!.conteudo, uma = eUnica(c.periodicidade);
  // um contrato de antes das duas assinaturas não diz nada da segunda
  const nossa = p.bmg?.em ? `<p class="a">Assinado pela BMG Services por<br><b>${seguro(p.bmg.nome)}</b><br>a ${seguro(dataPorExtenso(diaLisboa(p.bmg.em)))}</p>` : p.bmg?.falta ? `<p class="a">Falta a assinatura da BMG Services.</p>` : "";
  const linhas = c.linhas.map((l) => `<tr><td><b>${seguro(SERVICOS.find((s) => s.id === l.servico)?.nome)}</b><br>${seguro(l.descricao)}</td><td class="v">${seguro(dinheiro(l.valor))}${uma ? "" : " por mês"}</td></tr>${itens(l)}`).join("");
  const e = c.empresa_dados, texto = c.clausulas?.length ? c.clausulas.map((x, i) => `<h2>${i + 1}. ${seguro(x.titulo)}</h2><p class="c">${seguro(x.texto)}</p>`).join("") : "";
  const quadro = `<table>${linhas}<tr class="t"><td><b>${uma ? "Paga uma só vez" : `Valor ${seguro(cadaQuanto(c.periodicidade))}`}</b></td><td class="v"><b>${seguro(dinheiro(comIva(c.valor_periodo, c.iva_taxa)))}</b>${c.iva_taxa > 0 ? `<br>com IVA a ${seguro(c.iva_taxa)}%` : ""}</td></tr></table>`;
  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${seguro(`Contrato ${c.titulo}`)}</title><style>
body{font:11pt/1.5 system-ui,sans-serif;color:#1c2140;margin:18mm}h1{font-size:18pt;margin:0 0 6mm}h2{font-size:12pt;margin:6mm 0 1mm;break-after:avoid}.c{margin:0}.i td{padding:1.5mm 0 1.5mm 6mm}.i small{color:#5b6078}tr{break-inside:avoid}.t td{border-top:2px solid #1c2140}table{width:100%;border-collapse:collapse;margin:5mm 0}td{padding:2.5mm 0;border-bottom:1px solid #dfe3f2;vertical-align:top}.v{text-align:right;white-space:nowrap}.c{white-space:pre-line}.a{margin-top:10mm;padding-top:5mm;border-top:2px solid #1c2140}.a b{font-size:14pt}</style></head><body>
<h1>Contrato: ${seguro(c.titulo)}</h1>
<p>Entre ${parte(e?.nome || c.empresa, e?.nif, e?.morada, e?.representante)} e ${parte(c.cliente.nome, c.cliente.nif, c.cliente.morada, c.cliente.representante)}.</p>
<p>${uma ? `O trabalho faz-se ${seguro(diasDoTrabalho(c))}.` : `Início a ${seguro(dataPorExtenso(c.data_inicio))}, por ${seguro(c.duracao_meses)} ${c.duracao_meses === 1 ? "mês" : "meses"}.`}</p>
${texto ? `${texto}${semCondicoes(c) ? `<h2>Condições aceites na proposta</h2><p class="c">${seguro(c.condicoes)}</p>` : ""}<h2>Anexo: os serviços</h2>${quadro}` : `${quadro}<p class="c">${seguro(c.condicoes)}</p>`}
<p class="a">Assinado na página da proposta por<br><b>${seguro(p.contrato!.assinado_nome)}</b><br>a ${seguro(dataPorExtenso(p.contrato!.assinado_em ? diaLisboa(p.contrato!.assinado_em) : null))}</p>
${nossa}
</body></html>`;
}

export function imprimirContrato(p: Percurso): void {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  f.srcdoc = htmlDoContrato(p);
  f.onload = () => {
    f.contentWindow?.focus();
    f.contentWindow?.print();
    window.setTimeout(() => f.remove(), 60_000);
  };
  document.body.appendChild(f);
}
