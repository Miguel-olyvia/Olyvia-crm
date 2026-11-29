// contactos-campanha: regras puras (chave, parâmetros, filtro, contacto).
import { describe, expect, it } from 'vitest';
import {
  lerParametros,
  mesDoNegocio,
  montarContacto,
  negocioDaPessoa,
  obraDoNegocio,
  problemaDaChave,
  semAvancoDepoisDaProposta,
  type NegocioLido,
  type PessoaLida,
} from './contactos.ts';

const AGORA = new Date('2026-11-29T12:00:00Z');
const chave = (o: Partial<Parameters<typeof problemaDaChave>[0] & object> = {}) => ({
  id: 't', organization_id: 'org', is_active: true, expires_at: null, scopes: ['contacts.read'], ...o,
});
const neg = (o: Partial<NegocioLido> = {}): NegocioLido => ({
  entity_id: 'e', fase: 3, estado: 'aberto', fase_perda: null, anulado_em: null, linha: 'wc', servico_pedido: 'Casa de banho',
  pedido_em: '2026-09-10T10:00:00Z', created_at: '2026-09-10T10:00:00Z', ...o,
});
const pessoa = (o: Partial<PessoaLida> = {}): PessoaLida => ({
  id: 'e', display_name: 'Ana Silva', first_name: 'Ana', last_name: 'Silva', email: 'Ana@Exemplo.pt', phone: null,
  extra: { company_name: 'Empresa X', notes: 'nota interna' }, gdpr_consented_at: '2026-11-01T00:00:00Z', ...o,
});

describe('problemaDaChave', () => {
  it('aceita uma chave ativa com contacts.read e organização', () => {
    expect(problemaDaChave(chave(), AGORA)).toBeNull();
  });
  it('recusa chave inexistente, desligada ou expirada com 401 e a mesma mensagem', () => {
    const a = problemaDaChave(null, AGORA);
    expect(a?.status).toBe(401);
    expect(problemaDaChave(chave({ is_active: false }), AGORA)).toEqual(a);
    expect(problemaDaChave(chave({ expires_at: '2026-11-29T11:59:59Z' }), AGORA)).toEqual(a);
  });
  it('recusa com 403 uma chave só de leads.write (ou sem âmbitos)', () => {
    expect(problemaDaChave(chave({ scopes: ['leads.write'] }), AGORA)?.status).toBe(403);
    expect(problemaDaChave(chave({ scopes: null }), AGORA)?.status).toBe(403);
  });
  it('recusa uma chave sem organização', () => {
    expect(problemaDaChave(chave({ organization_id: null }), AGORA)?.status).toBe(403);
  });
});

describe('lerParametros', () => {
  const u = (q: string) => new URL(`http://x/contactos-campanha${q}`);
  it('por omissão: 500, sem cursor, sem filtro', () => {
    expect(lerParametros(u(''))).toEqual({ limit: 500, after: null, filter: null });
  });
  it('limita a 500 e recusa valores maus', () => {
    expect(lerParametros(u('?limit=5000'))).toMatchObject({ limit: 500 });
    expect(lerParametros(u('?limit=0'))).toHaveProperty('error');
    expect(lerParametros(u('?limit=abc'))).toHaveProperty('error');
    expect(lerParametros(u('?after=1;drop'))).toHaveProperty('error');
    expect(lerParametros(u('?filter=todos'))).toHaveProperty('error');
  });
  it('aceita o cursor e o filtro', () => {
    expect(lerParametros(u('?after=3242e925-da26-459a-8258-be04d904e355&filter=proposta_sem_avanco&limit=10'))).toEqual({
      limit: 10, after: '3242e925-da26-459a-8258-be04d904e355', filter: 'proposta_sem_avanco',
    });
  });
});

describe('proposta sem avanço', () => {
  it('aberto na fase Negócio conta; antes ou depois não', () => {
    expect(semAvancoDepoisDaProposta(neg())).toBe(true);
    expect(semAvancoDepoisDaProposta(neg({ fase: 2 }))).toBe(false);
    expect(semAvancoDepoisDaProposta(neg({ fase: 4 }))).toBe(false);
  });
  it('perdido na proposta ou depois do orçamento conta; perdido no contacto não', () => {
    expect(semAvancoDepoisDaProposta(neg({ estado: 'perdido', fase: 2, fase_perda: 'orcamento' }))).toBe(true);
    expect(semAvancoDepoisDaProposta(neg({ estado: 'perdido', fase: 1, fase_perda: 'contacto' }))).toBe(false);
  });
  it('ganho e anulado nunca contam', () => {
    expect(semAvancoDepoisDaProposta(neg({ estado: 'ganho', fase: 5 }))).toBe(false);
    expect(semAvancoDepoisDaProposta(neg({ anulado_em: '2026-10-01T00:00:00Z' }))).toBe(false);
  });
  it('negocioDaPessoa escolhe o mais recente (dos sem avanço, com o filtro)', () => {
    const velho = neg({ pedido_em: '2026-05-01T00:00:00Z', servico_pedido: 'Cozinha' });
    const ganho = neg({ estado: 'ganho', fase: 5, pedido_em: '2026-10-01T00:00:00Z', servico_pedido: 'Remodelação total' });
    expect(negocioDaPessoa([velho, ganho], null)).toBe(ganho);
    expect(negocioDaPessoa([velho, ganho], 'proposta_sem_avanco')).toBe(velho);
    expect(negocioDaPessoa([ganho], 'proposta_sem_avanco')).toBeNull();
  });
});

describe('obra e mês', () => {
  it('a obra vem do serviço pedido, em minúsculas; «Por definir» cai para a linha', () => {
    expect(obraDoNegocio(neg())).toBe('casa de banho');
    expect(obraDoNegocio(neg({ servico_pedido: 'Por definir', linha: 'coz' }))).toBe('cozinha');
    expect(obraDoNegocio(neg({ servico_pedido: null, linha: 'geral' }))).toBe('remodelação');
    expect(obraDoNegocio(null)).toBeNull();
  });
  it('o mês é o do pedido, por extenso e na hora de Lisboa', () => {
    expect(mesDoNegocio(neg())).toBe('setembro');
    expect(mesDoNegocio(neg({ pedido_em: '2026-10-31T23:30:00Z' }))).toBe('outubro');
    expect(mesDoNegocio(neg({ pedido_em: '2026-03-31T23:30:00Z' }))).toBe('abril');
    expect(mesDoNegocio(neg({ pedido_em: null, created_at: '2026-01-15T00:00:00Z' }))).toBe('janeiro');
  });
});

describe('montarContacto', () => {
  it('devolve só os campos da campanha (sem notas nem outros dados)', () => {
    expect(montarContacto(pessoa(), {}, neg())).toEqual({
      external_id: 'e', name: 'Ana Silva', email: 'ana@exemplo.pt', phone: null, company: 'Empresa X',
      project: 'casa de banho', month: 'setembro', consent: true, consent_at: '2026-11-01T00:00:00Z',
    });
  });
  it('sem consentimento não sai', () => {
    expect(montarContacto(pessoa({ gdpr_consented_at: null }), {}, neg())).toBeNull();
  });
  it('sem email válido não sai; o email das tabelas de contacto serve de reserva', () => {
    expect(montarContacto(pessoa({ email: null }), {}, null)).toBeNull();
    expect(montarContacto(pessoa({ email: 'sem-arroba' }), {}, null)).toBeNull();
    expect(montarContacto(pessoa({ email: null }), { email: 'b@x.pt', phone: '+351 912' }, null)).toMatchObject({ email: 'b@x.pt', phone: '+351 912', project: null, month: null });
  });
  it('sem display_name usa nome e apelido', () => {
    expect(montarContacto(pessoa({ display_name: null }), {}, null)?.name).toBe('Ana Silva');
  });
});
