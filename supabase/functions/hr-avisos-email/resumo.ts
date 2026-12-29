// O email dos avisos do RH: um só por pessoa e por dia, com as empresas do mesmo grupo. Sem Deno, para se poder testar em vitest.
export interface AvisoDoEmail {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  data_limite: string | null;
  link: string | null;
  prioridade: string;
  lembrete: boolean;
}
export interface EmpresaDoEmail { id: string; nome: string; smtp: string | null; avisos: AvisoDoEmail[] }
/** `pessoal`: a resposta a um pedido, para a própria pessoa e não para quem trata do RH. */
export interface LoteDoEmail { email: string; pessoal?: boolean; empresas: EmpresaDoEmail[] }

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dia = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000;

/** A base já tira o nome ao que é de saúde; aqui também não se escreve o resto, se algum dia vier. */
const SO_TITULO = new Set(["medicina", "baixa", "acidente"]);

export function prazoPorExtenso(limite: string | null, hoje: string): { texto: string; urgente: boolean } {
  if (!limite) return { texto: "Sem prazo", urgente: false };
  const faltam = dia(limite) - dia(hoje);
  const data = `${Number(limite.slice(8, 10))} de ${MESES[Number(limite.slice(5, 7)) - 1]}`;
  if (faltam < 0) return { texto: `Passou a ${data}`, urgente: true };
  if (faltam === 0) return { texto: "É hoje", urgente: true };
  if (faltam === 1) return { texto: "É amanhã", urgente: true };
  return { texto: `Até ${data}`, urgente: faltam <= 2 };
}

/** O endereço da aplicação vem da configuração do servidor; sem ele o email segue sem ligações. */
const ligacao = (site: string | null, caminho: string | null): string | null => (site && caminho && /^\/[a-z]/i.test(caminho) ? `${site}${caminho}` : null);

export function emailDosAvisos(lote: LoteDoEmail, hoje: string, site: string | null): { assunto: string; html: string; texto: string } {
  const total = lote.empresas.reduce((s, e) => s + e.avisos.length, 0);
  const urgentes = lote.empresas.reduce((s, e) => s + e.avisos.filter((a) => prazoPorExtenso(a.data_limite, hoje).urgente).length, 0);
  const pessoal = lote.pessoal === true;
  const assunto = pessoal ? (total === 1 ? lote.empresas.flatMap((e) => e.avisos)[0].titulo : `RH: ${total} respostas aos seus pedidos`) : urgentes > 0
    ? `RH: ${urgentes === 1 ? "1 prazo a acabar" : `${urgentes} prazos a acabar`}${total > urgentes ? ` e mais ${total - urgentes}` : ""}`
    : `RH: ${total === 1 ? "1 aviso novo" : `${total} avisos novos`}`;

  const cartao = (a: AvisoDoEmail) => {
    const prazo = prazoPorExtenso(a.data_limite, hoje);
    const url = ligacao(site, a.link);
    const titulo = url ? `<a href="${escapar(url)}" style="color:#14213d;text-decoration:none">${escapar(a.titulo)}</a>` : escapar(a.titulo);
    return `<tr><td style="padding:14px 18px;background:#ffffff;border-radius:16px">
<div style="font-size:16px;font-weight:700;color:#14213d">${titulo}</div>
${SO_TITULO.has(a.tipo) ? "" : `<div style="font-size:14px;line-height:21px;color:#55607a;padding-top:4px">${escapar(a.mensagem)}</div>`}
${pessoal ? "" : `<div style="font-size:13px;font-weight:700;padding-top:6px;color:${prazo.urgente ? "#b3261e" : "#2457d6"}">${escapar(prazo.texto)}${a.lembrete ? " (lembrete)" : ""}</div>`}
</td></tr><tr><td style="height:10px;line-height:10px;font-size:0">&nbsp;</td></tr>`;
  };
  const botao = pessoal ? null : ligacao(site, "/rh-exemplo/avisos");
  const html = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapar(assunto)}</title></head>
<body style="margin:0;padding:0;background:#eef2fb;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2fb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="padding:0 6px 16px;font-size:24px;font-weight:700;color:#14213d">${pessoal ? "Resposta do RH" : "Avisos do RH"}</td></tr>
${lote.empresas.map((e) => `<tr><td style="padding:8px 6px 10px;font-size:14px;font-weight:700;color:#55607a">${escapar(e.nome)}</td></tr>${e.avisos.map(cartao).join("")}`).join("")}
${botao ? `<tr><td style="padding:10px 6px"><a href="${escapar(botao)}" style="display:inline-block;background:#2457d6;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:999px">Ver na Olyvia</a></td></tr>` : ""}
<tr><td style="padding:14px 6px;font-size:12px;line-height:18px;color:#66708a">${pessoal ? "Recebe este email porque fez um pedido ao RH na Olyvia." : "Recebe este email porque trata do RH ou é responsável por esta pessoa. O RH escolhe quem o recebe em «Avisos e prazos», no botão «Configurar»."}</td></tr>
</table></td></tr></table></body></html>`;

  const texto = lote.empresas.map((e) => `${e.nome}\n${e.avisos.map((a) => `- ${a.titulo}. ${pessoal ? a.mensagem : `${prazoPorExtenso(a.data_limite, hoje).texto}.`}`).join("\n")}`).join("\n\n") + (botao ? `\n\n${botao}` : "");
  return { assunto, html, texto };
}

export interface Ligacoes<S> {
  lote: () => Promise<LoteDoEmail[]>;
  smtp: (organizationId: string) => Promise<S | null>;
  enviar: (smtp: S, para: string, email: { assunto: string; html: string; texto: string }) => Promise<void>;
  marcar: (ids: string[], erro: string | null) => Promise<void>;
}
export interface ResumoDaVolta { emails: number; falhas: number; avisos: number; erros: string[] }

/**
 * A volta toda. Cada email que segue fica logo marcado: se a volta parar a meio, quem já o recebeu não o recebe outra vez. Um aviso fica
 * «enviado» quando chegou a pelo menos uma pessoa. O que falhou fica escrito no aviso, e volta a tentar-se se ninguém o recebeu.
 */
export async function enviarAvisos<S>(l: Ligacoes<S>, hoje: string, site: string | null): Promise<ResumoDaVolta> {
  const lotes = await l.lote();
  const seguiram = new Set<string>();
  const falharam = new Map<string, string>();
  const erros = new Set<string>();
  const caixas = new Map<string, S | null>();
  const caixa = async (org: string): Promise<S | null> => {
    if (!caixas.has(org)) caixas.set(org, await l.smtp(org));
    return caixas.get(org) ?? null;
  };
  const texto = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const marcar = async (ids: string[], erro: string | null) => {
    if (ids.length === 0) return;
    try { await l.marcar(ids, erro); } catch (e) { erros.add(texto(e)); }
  };
  /** Experimenta a caixa de cada empresa do grupo: uma avariada não impede as outras. */
  const enviar = async (lote: LoteDoEmail) => {
    let ultimo: unknown = new Error("Nenhuma destas empresas tem o email de envio configurado.");
    for (const org of new Set(lote.empresas.flatMap((e) => (e.smtp ? [e.id, e.smtp] : [e.id])))) {
      try {
        const smtp = await caixa(org);
        if (!smtp) continue;
        return await l.enviar(smtp, lote.email, emailDosAvisos(lote, hoje, site));
      } catch (e) { ultimo = e; }
    }
    throw ultimo;
  };
  let emails = 0, falhas = 0;
  for (const lote of lotes) {
    const ids = lote.empresas.flatMap((e) => e.avisos.map((a) => a.id));
    if (ids.length === 0) continue;
    try {
      await enviar(lote);
      emails += 1;
      // Um aviso marca-se uma só vez: a segunda contaria como o lembrete.
      await marcar(ids.filter((id) => !seguiram.has(id)), null);
      ids.forEach((id) => seguiram.add(id));
    } catch (e) {
      falhas += 1;
      erros.add(texto(e));
      ids.forEach((id) => falharam.set(id, texto(e)));
    }
  }
  const porErro = new Map<string, string[]>();
  falharam.forEach((t, id) => porErro.set(t, [...(porErro.get(t) ?? []), id]));
  for (const [t, ids] of porErro) await marcar(ids, t);
  return { emails, falhas, avisos: seguiram.size, erros: [...erros] };
}
