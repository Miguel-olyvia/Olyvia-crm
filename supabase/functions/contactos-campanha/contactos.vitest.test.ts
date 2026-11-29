// contactos-campanha (base principal): regras puras.
import { describe, expect, it } from 'vitest';
import { lerParametros, mesPorExtenso, montarContacto, pessoasSemAvanco, problemaDaChave, type OrcamentoLido } from './contactos.ts';

const AGORA = new Date('2026-11-29T12:00:00Z');
const chave = (o = {}) => ({ id: 't', organization_id: 'org', is_active: true, expires_at: null, scopes: ['contacts.read'], ...o });
const orc = (entity_id: string, estado: string, o: Partial<OrcamentoLido> = {}): OrcamentoLido => ({
  entity_id, estado, is_internal: false, created_at: '2026-09-10T10:00:00Z', request_date: null, ...o,
});

describe('problemaDaChave', () => {
  it('só contacts.read, ativa e com organização', () => {
    expect(problemaDaChave(chave(), AGORA)).toBeNull();
    expect(problemaDaChave(null, AGORA)?.status).toBe(401);
    expect(problemaDaChave(chave({ is_active: false }), AGORA)?.status).toBe(401);
    expect(problemaDaChave(chave({ expires_at: '2026-01-01T00:00:00Z' }), AGORA)?.status).toBe(401);
    expect(problemaDaChave(chave({ scopes: ['leads.write'] }), AGORA)?.status).toBe(403);
    expect(problemaDaChave(chave({ organization_id: null }), AGORA)?.status).toBe(403);
  });
});

describe('lerParametros', () => {
  const u = (q: string) => new URL(`http://x/f${q}`);
  it('valores por omissão e recusas', () => {
    expect(lerParametros(u(''))).toEqual({ limit: 500, after: null, filter: null });
    expect(lerParametros(u('?limit=9999'))).toMatchObject({ limit: 500 });
    expect(lerParametros(u('?limit=0'))).toHaveProperty('error');
    expect(lerParametros(u('?after=x'))).toHaveProperty('error');
    expect(lerParametros(u('?filter=outro'))).toHaveProperty('error');
  });
});

describe('pessoasSemAvanco', () => {
  it('enviado, recusado ou perdido entra; com um aceite, ou cliente, ou só rascunho, não', () => {
    const r = pessoasSemAvanco([
      orc('a', 'enviado'), orc('b', 'rejeitado'), orc('c', 'perdido'),
      orc('d', 'enviado'), orc('d', 'aceite'),
      orc('e', 'rascunho'),
      orc('f', 'enviado'),
      orc('g', 'enviado', { is_internal: true }),
      orc(null as unknown as string, 'enviado'),
    ], new Set(['f']));
    expect([...r.keys()].sort()).toEqual(['a', 'b', 'c']);
  });
  it('a data é a da proposta mais recente (o pedido, se houver)', () => {
    const r = pessoasSemAvanco([
      orc('a', 'enviado', { created_at: '2026-05-01T00:00:00Z' }),
      orc('a', 'perdido', { created_at: '2026-06-01T00:00:00Z', request_date: '2026-10-02T00:00:00Z' }),
    ], new Set());
    expect(r.get('a')).toBe('2026-10-02T00:00:00Z');
  });
});

describe('montarContacto', () => {
  const p = { id: 'e1', display_name: 'Ana Silva', first_name: 'Ana', last_name: 'Silva', company_name: null };
  it('sai com consent false e só os campos da campanha', () => {
    expect(montarContacto(p, { email: ' Ana@Ex.pt ', phone: '+351 912', data: '2026-10-31T23:30:00Z' })).toEqual({
      external_id: 'e1', name: 'Ana Silva', email: 'ana@ex.pt', phone: '+351 912', company: null, project: null, month: 'outubro', consent: false,
    });
  });
  it('sem email válido não sai; quem saiu dos convites vem com unsubscribed', () => {
    expect(montarContacto(p, { email: null })).toBeNull();
    expect(montarContacto(p, { email: 'x' })).toBeNull();
    expect(montarContacto(p, { email: 'a@b.pt', removido: true })).toMatchObject({ unsubscribed: true });
  });
  it('mês em Lisboa', () => {
    expect(mesPorExtenso('2026-03-31T23:30:00Z')).toBe('abril');
    expect(mesPorExtenso(null)).toBeNull();
  });
});
