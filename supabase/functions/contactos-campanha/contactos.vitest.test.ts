// contactos-campanha (base principal): regras puras.
import { describe, expect, it } from 'vitest';
import {
  correspondeLocal, dentroDoPeriodo, lerParametros, localDaPessoa, localLegivel, alcanceDaObra, mesPorExtenso, montarContacto, normalizar, pareceId, tipoDeObra,
  organizacoesDoGrupo, pessoasSemAvanco, problemaDaChave, temFiltroDeLocal, type OrcamentoLido,
} from './contactos.ts';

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
    expect(lerParametros(u(''))).toEqual({
      limit: 500, after: null, filter: null, since: null, until: null, type: null,
      city: [], district: [], postalCode: [], organization: null, details: false,
    });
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
  it('nome em maiúsculas ou minúsculas sai arrumado; o resto fica', () => {
    const nome = (display_name: string) => montarContacto({ ...p, display_name }, { email: 'a@b.pt' })?.name;
    expect(nome('MARIA DA SILVA')).toBe('Maria da Silva');
    expect(nome('joão dos santos e costa')).toBe('João dos Santos e Costa');
    expect(nome('  ÂNGELA   SÁ-PEREIRA ')).toBe('Ângela Sá-Pereira');
    expect(nome("ANA D'ALMEIDA")).toBe("Ana D'Almeida");
    expect(nome('JOSÉ Silva')).toBe('José Silva');
    expect(nome('Ronald McDonald')).toBe('Ronald McDonald');
    expect(nome('Ana Silva')).toBe('Ana Silva');
    expect(nome('DA COSTA')).toBe('Da Costa');
    expect(nome('Rui A. Santos')).toBe('Rui A. Santos');
  });
  it('distrito e concelho guardados como id saem pelo nome; id desconhecido sai null', () => {
    const D = 'aaaaaaaa-0000-4000-8000-000000000001', C = 'AAAAAAAA-0000-4000-8000-000000000002', X = 'bbbbbbbb-0000-4000-8000-000000000009';
    const divisoes = new Map([
      [D, { id: D, name: 'Setúbal', admin_level: 1, parent_id: null }],
      [C.toLowerCase(), { id: C, name: 'Almada', admin_level: 2, parent_id: D }],
    ]);
    const L = (city: string | null, district: string | null) => localLegivel({ city, district, postal_code: null }, divisoes);
    expect(L('Lisboa', D)).toEqual({ city: 'Lisboa', district: 'Setúbal', postal_code: null });
    expect(L(null, C)).toEqual({ city: 'Almada', district: 'Setúbal', postal_code: null });
    expect(L('Cacilhas', C)).toEqual({ city: 'Cacilhas', district: 'Setúbal', postal_code: null });
    expect(L(C, null)).toEqual({ city: 'Almada', district: 'Setúbal', postal_code: null });
    expect(L('Sintra', X)).toEqual({ city: 'Sintra', district: null, postal_code: null });
    expect(L('Sintra', 'Lisboa')).toEqual({ city: 'Sintra', district: 'Lisboa', postal_code: null });
    expect(pareceId(' ' + D + ' ')).toBe(true);
    expect(pareceId('Lisboa')).toBe(false);
  });
  it('tipo de obra pelos campos do formulário, sem ids', () => {
    expect(tipoDeObra({ po_area_remodelar: 'Cozinha' })).toBe('Cozinha');
    expect(tipoDeObra({ po_area_remodelar: ['Cozinha', 'Casa de banho', 'Cozinha'] })).toBe('Cozinha, Casa de banho');
    expect(tipoDeObra({ po_servico: 'aaaaaaaa-0000-4000-8000-000000000001', servico: 'Limpeza' })).toBe('Limpeza');
    expect(tipoDeObra({ po_nome: 'Ana' })).toBeNull();
    expect(tipoDeObra(null)).toBeNull();
    expect(alcanceDaObra({ po_tipo_remodelacao: 'remodelação  completa ' })).toBe('Remodelação completa');
    expect(alcanceDaObra({ po_tipo_servico: 'Substituição ' })).toBe('Substituição');
    expect(alcanceDaObra({ po_area_remodelar: 'Cozinha' })).toBeNull();
  });
  it('mês em Lisboa', () => {
    expect(mesPorExtenso('2026-03-31T23:30:00Z')).toBe('abril');
    expect(mesPorExtenso(null)).toBeNull();
  });
});

describe('filtros novos', () => {
  const u = (q: string) => new URL(`http://x/f${q}`);
  it('a chave de grupo também serve', () => {
    expect(problemaDaChave(chave({ scopes: ['contacts.read_group'] }), AGORA)).toBeNull();
  });
  it('datas: só o dia conta o dia inteiro; formatos errados e intervalo ao contrário são recusados', () => {
    expect(lerParametros(u('?since=2025-12-01&until=2026-12-01'))).toMatchObject({
      since: '2025-12-01T00:00:00.000Z', until: '2026-12-01T23:59:59.999Z',
    });
    expect(lerParametros(u('?since=2025-12-01T10:00:00%2B01:00'))).toMatchObject({ since: '2025-12-01T09:00:00.000Z' });
    expect(lerParametros(u('?since=ontem'))).toHaveProperty('error');
    expect(lerParametros(u('?since=2025-13-40'))).toHaveProperty('error');
    expect(lerParametros(u('?since=2026-02-01&until=2026-01-01'))).toHaveProperty('error');
  });
  it('tipo, empresa e detalhes validados', () => {
    expect(lerParametros(u('?type=client&details=full'))).toMatchObject({ type: 'client', details: true });
    expect(lerParametros(u('?type=outro'))).toHaveProperty('error');
    expect(lerParametros(u('?details=tudo'))).toHaveProperty('error');
    expect(lerParametros(u('?organization=x'))).toHaveProperty('error');
  });
  it('listas de locais normalizadas, sem repetidos', () => {
    expect(lerParametros(u('?city=Lisboa, São  João ,lisboa&district=Setúbal&postal_code=1000-1, 2800'))).toMatchObject({
      city: ['lisboa', 'sao joao'], district: ['setubal'], postalCode: ['10001', '2800'],
    });
  });
  it('dentroDoPeriodo', () => {
    expect(dentroDoPeriodo(null, null, null)).toBe(true);
    expect(dentroDoPeriodo(null, '2026-01-01T00:00:00Z', null)).toBe(false);
    expect(dentroDoPeriodo('2026-03-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z')).toBe(true);
    expect(dentroDoPeriodo('2025-12-31T23:59:59Z', '2026-01-01T00:00:00Z', null)).toBe(false);
    expect(dentroDoPeriodo('2026-07-01T00:00:00Z', null, '2026-06-01T00:00:00Z')).toBe(false);
  });
  it('organizacoesDoGrupo: desce a hierarquia toda, sem ciclos nem irmãs de cima', () => {
    const h = [
      { parent_org_id: 'grupo', child_org_id: 'bmlar' }, { parent_org_id: 'grupo', child_org_id: 'mudelar' },
      { parent_org_id: 'mudelar', child_org_id: 'loja' }, { parent_org_id: 'loja', child_org_id: 'grupo' },
      { parent_org_id: 'outro', child_org_id: 'alheia' },
    ];
    expect(organizacoesDoGrupo('grupo', h).sort()).toEqual(['bmlar', 'grupo', 'loja', 'mudelar']);
    expect(organizacoesDoGrupo('mudelar', h).sort()).toEqual(['bmlar', 'grupo', 'loja', 'mudelar']);
    expect(organizacoesDoGrupo('bmlar', h)).toEqual(['bmlar']);
  });
  it('localDaPessoa: a morada manda; o que falta vem da lead', () => {
    expect(localDaPessoa({ city: 'Almada', district: null, postal_code: '2800-001' }, { distrito: 'Setúbal', field_values: { localidade: 'Outra' } }))
      .toEqual({ city: 'Almada', district: 'Setúbal', postal_code: '2800-001' });
    expect(localDaPessoa(null, { distrito: null, field_values: { po_localidade: ' Sintra ', codigo_postal: '2710' } }))
      .toEqual({ city: 'Sintra', district: null, postal_code: '2710' });
    expect(localDaPessoa(null, null)).toEqual({ city: null, district: null, postal_code: null });
  });
  it('correspondeLocal: todos os filtros pedidos; código postal por prefixo', () => {
    const local = { city: 'São João da Madeira', district: 'Aveiro', postal_code: '3700-123' };
    const f = (o = {}) => ({ city: [], district: [], postalCode: [], ...o });
    expect(temFiltroDeLocal(f())).toBe(false);
    expect(correspondeLocal(local, f())).toBe(true);
    expect(correspondeLocal(local, f({ city: [normalizar('sao joao da madeira')] }))).toBe(true);
    expect(correspondeLocal(local, f({ city: ['porto'] }))).toBe(false);
    expect(correspondeLocal(local, f({ district: ['aveiro'], postalCode: ['1000', '37'] }))).toBe(true);
    expect(correspondeLocal(local, f({ district: ['aveiro'], postalCode: ['1000'] }))).toBe(false);
    expect(correspondeLocal({ city: null, district: null, postal_code: null }, f({ postalCode: ['37'] }))).toBe(false);
  });
});
