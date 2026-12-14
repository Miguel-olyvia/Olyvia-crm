// 14/12 (Rúben: «divide as obras por dois gestores, a Adriana para obras do norte e o Mário para obras de Lisboa»).
// O gestor de uma obra é o «Responsável de obra» que já existia em «Preparar a obra» (d.f.responsavel, o nome: os avisos dos agentes no
// servidor procuram-no pelo nome, agentesServidor.ts gestoresDaObra). Ao escolhê-lo no Estúdio da obra ficam também a pessoa do RH
// (responsavel_id) e o telefone (responsavel_tel), como no supervisor de obra (supervisorObra.ts). O id é o que diz «é você» e
// «As minhas obras»; sem ele (o nome escrito em «Preparar a obra»), conta o nome da pessoa ligada à conta.
// Sem imports em tempo de execução (o motor importa este ficheiro).

/** As chaves no negócio. */
export const CHAVE_GESTOR_OBRA = "responsavel";
export const CHAVE_GESTOR_ID = "responsavel_id";
export const CHAVE_GESTOR_TEL = "responsavel_tel";

type ComF = { f?: Record<string, string | undefined> };
export interface GestorDaObra { id: string | null; nome: string; tel: string | null }

/** O gestor da obra, ou null. */
export function gestorDaObra(d: ComF): GestorDaObra | null {
  const nome = (d.f?.[CHAVE_GESTOR_OBRA] ?? "").trim();
  if (!nome) return null;
  return { id: d.f?.[CHAVE_GESTOR_ID] || null, nome, tel: d.f?.[CHAVE_GESTOR_TEL]?.trim() || null };
}

const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Se a pessoa (a da conta: lerPessoaLigada) é o gestor desta obra: pelo id, ou pelo nome quando a obra só tem o nome. */
export function souGestorDe(d: ComF, eu: { id: string | null; nome: string } | null): boolean {
  const g = gestorDaObra(d);
  if (!g || !eu) return false;
  if (g.id) return !!eu.id && g.id === eu.id;
  return !!eu.nome.trim() && normal(g.nome) === normal(eu.nome);
}

/** Os Gestores de obra do RH (neg_gestores_obra: perfil com negocios.obra.planear), para virem primeiro na escolha. */
let idsGestores: ReadonlySet<string> = new Set();
export function definirGestoresDaOrg(ids: readonly string[] | null): void { idsGestores = new Set(ids ?? []); }
export const eGestorDaOrg = (id: string): boolean => idsGestores.has(id);
