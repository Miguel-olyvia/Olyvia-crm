// contactos-campanha (base principal, handler): chave, filtro, páginas. Base simulada; nada toca na base.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2.80.0', () => ({ createClient: () => estado.client }));
vi.mock('../_shared/sentry.ts', () => ({ initSentry: () => undefined, captureError: async () => undefined }));
vi.mock('../_shared/rateLimit.ts', () => ({
  getClientIp: () => '1.2.3.4',
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  recordRateLimitAttempt: async () => undefined,
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));

type Linha = Record<string, unknown>;
const estado = vi.hoisted(() => ({ client: null as unknown, tabelas: {} as Record<string, Linha[]>, tabelasLidas: [] as string[] }));

const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const OUTRA = 'bbbbbbbb-0000-4000-8000-000000000002';
const GRUPO = 'cccccccc-0000-4000-8000-000000000003';
const ALHEIA = 'dddddddd-0000-4000-8000-000000000004';
const id = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;

function clienteSimulado() {
  return {
    from(tabela: string) {
      estado.tabelasLidas.push(tabela);
      const fs: ((l: Linha) => boolean)[] = [];
      let de = 0, ate = Infinity, unico = false;
      const b: Record<string, unknown> = {
        select: () => b, order: () => b, update: () => b,
        eq: (c: string, v: unknown) => { fs.push((l) => l[c] === v); return b; },
        neq: (c: string, v: unknown) => { fs.push((l) => l[c] !== v); return b; },
        is: (c: string, v: unknown) => { fs.push((l) => (l[c] ?? null) === v); return b; },
        not: (c: string) => { fs.push((l) => l[c] != null); return b; },
        in: (c: string, vs: unknown[]) => { fs.push((l) => vs.includes(l[c])); return b; },
        range: (a: number, z: number) => { de = a; ate = z; return b; },
        maybeSingle: () => { unico = true; return b; },
        then: (r: (v: unknown) => unknown) => {
          const linhas = (estado.tabelas[tabela] ?? []).filter((l) => fs.every((f) => f(l))).slice(de, ate + 1);
          return Promise.resolve({ data: unico ? linhas[0] ?? null : linhas, error: null }).then(r);
        },
      };
      return b;
    },
  };
}

let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  estado.client = clienteSimulado();
  estado.tabelasLidas = [];
  const q = (e: number, est: string, o: Linha = {}) => ({ entity_id: id(e), organization_id: ORG, deleted_at: null, estado: est, is_internal: false, created_at: '2026-09-02T10:00:00Z', request_date: null, ...o });
  estado.tabelas = {
    scoped_api_tokens: [
      { id: 't1', token_key: 'ler', organization_id: ORG, is_active: true, expires_at: null, scopes: ['contacts.read'], usage_count: 0 },
      { id: 't2', token_key: 'leads', organization_id: ORG, is_active: true, expires_at: null, scopes: ['leads.write'], usage_count: 0 },
    ],
    anew_organizations: [{ id: ORG, name: 'Mudelar' }],
    quotes: [q(1, 'enviado'), q(2, 'rejeitado'), q(3, 'enviado'), q(3, 'aceite'), q(4, 'perdido'), q(5, 'enviado', { organization_id: OUTRA }), q(6, 'enviado')],
    anew_clients: [{ entity_id: id(4), organization_id: ORG, deleted_at: null, created_at: '2026-08-01T00:00:00Z' }],
    anew_leads: [1, 2, 3, 7].map((n) => ({ id: `l${n}`, entity_id: id(n), organization_id: ORG, deleted_at: null, created_at: '2026-07-01T00:00:00Z' })),
    data_erasure_requests: [{ entity_id: id(6), organization_id: ORG, status: 'pending' }],
    scheduling_invites: [{ lead_id: 'l2', organization_id: ORG, unsubscribed_at: '2026-10-01T00:00:00Z' }],
    anew_entities: [1, 2, 3, 4, 6, 7].map((n) => ({ id: id(n), display_name: `Pessoa ${n}`, first_name: null, last_name: null, company_name: null })),
    anew_entity_emails: [1, 2, 3, 4, 6].map((n) => ({ entity_id: id(n), email: `p${n}@exemplo.pt`, is_primary: true })),
    anew_entity_phones: [],
  };
  // Grupo: GRUPO -> ORG (Mudelar) e OUTRA (BMLar). Pessoa 8 é lead da BMLar; a 9 é de fora do grupo.
  estado.tabelas.scoped_api_tokens.push({ id: 't3', token_key: 'grupo', organization_id: GRUPO, is_active: true, expires_at: null, scopes: ['contacts.read_group'], usage_count: 0 });
  estado.tabelas.anew_organizations.push({ id: OUTRA, name: 'BMLar' }, { id: GRUPO, name: 'Grupo BMLAR' }, { id: ALHEIA, name: 'Alheia' });
  estado.tabelas.anew_hierarchy = [{ parent_org_id: GRUPO, child_org_id: ORG }, { parent_org_id: GRUPO, child_org_id: OUTRA }];
  estado.tabelas.anew_leads.push(
    { id: 'l8', entity_id: id(8), organization_id: OUTRA, deleted_at: null, created_at: '2025-06-01T00:00:00Z', status: 'new', source: 'website', source_id: 's1', campaign_id: 'c1', lead_district_id: 'd1', tags: ['vip'], locale: 'pt', last_activity_at: '2025-06-02T00:00:00Z', field_values: { po_localidade: 'Sintra', codigo_postal: '2710-001', po_area_remodelar: ['Cozinha', 'Cozinha'], po_tipo_remodelacao: ' remodelação  completa ' } },
    { id: 'l9', entity_id: id(9), organization_id: ALHEIA, deleted_at: null, created_at: '2026-07-01T00:00:00Z' },
  );
  estado.tabelas.anew_entities.push({ id: id(8), display_name: 'Pessoa 8', first_name: null, last_name: null, company_name: 'Obras Lda' }, { id: id(9), display_name: 'Pessoa 9', first_name: null, last_name: null, company_name: null });
  estado.tabelas.anew_entity_emails.push({ entity_id: id(8), email: 'p8@exemplo.pt', is_primary: true }, { entity_id: id(9), email: 'p9@exemplo.pt', is_primary: true });
  estado.tabelas.anew_entity_addresses = [
    { entity_id: id(1), address_id: 'a1', is_primary: true, valid_to: null },
    { entity_id: id(4), address_id: 'a4', is_primary: true, valid_to: null },
  ];
  estado.tabelas.anew_addresses = [
    { id: 'a1', city: 'Lisboa', district: 'Lisboa', postal_code: '1000-100' },
    { id: 'a4', city: null, district: 'aaaaaaaa-0000-4000-8000-000000000002', postal_code: '2800-200' },
  ];
  estado.tabelas.administrative_divisions = [
    { id: 'd1', name: 'Lisboa' },
    // O formulário guardou o concelho (Almada) como id na morada; o distrito é o pai.
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Almada', admin_level: 2, parent_id: 'aaaaaaaa-0000-4000-8000-000000000001' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Setúbal', admin_level: 1, parent_id: null },
  ];
  estado.tabelas.campaigns = [{ id: 'c1', name: 'Campanha Verão' }];
  estado.tabelas.lead_sources = [{ id: 's1', name: 'Site' }];
  (globalThis as Record<string, unknown>).Deno = { serve: (h: (req: Request) => Promise<Response>) => { handler = h; }, env: { get: () => 'x' } };
  vi.resetModules();
  await import('./index.ts');
});

const pedir = (q = '', chave: string | null = 'ler') =>
  handler(new Request(`http://localhost/contactos-campanha${q}`, { headers: chave ? { 'x-api-key': chave } : {} }));
const ids = (b: { contacts: Linha[] }) => b.contacts.map((c) => c.external_id);

describe('contactos-campanha (principal)', () => {
  it('chave: sem chave 401, só leads.write 403 sem ler dados', async () => {
    expect((await pedir('', null)).status).toBe(401);
    expect((await pedir('', 'leads')).status).toBe(403);
    expect(estado.tabelasLidas).not.toContain('quotes');
  });
  it('proposta_sem_avanco: enviado/recusado sem aceite, não cliente, não a apagar, só da organização', async () => {
    const b = await (await pedir('?filter=proposta_sem_avanco')).json();
    expect(b.organization).toEqual({ id: ORG, name: 'Mudelar' });
    expect(ids(b)).toEqual([id(1), id(2)]);
    expect(b.contacts[0]).toEqual({ external_id: id(1), name: 'Pessoa 1', email: 'p1@exemplo.pt', phone: null, company: null, project: null, month: 'setembro', consent: false });
    expect(b.contacts[1].unsubscribed).toBe(true);
  });
  it('sem filtro: leads e clientes com email (7 não tem email; 6 está a apagar)', async () => {
    const b = await (await pedir()).json();
    expect(ids(b)).toEqual([id(1), id(2), id(3), id(4)]);
    expect(b.next_cursor).toBeNull();
  });
  it('páginas', async () => {
    const a = await (await pedir('?limit=3')).json();
    expect(ids(a)).toEqual([id(1), id(2), id(3)]);
    expect(a.next_cursor).toBe(id(3));
    const z = await (await pedir(`?limit=3&after=${a.next_cursor}`)).json();
    expect(ids(z)).toEqual([id(4)]);
    expect(z.next_cursor).toBeNull();
  });
  it('a chave de uma empresa não vê as outras, nem com organization=', async () => {
    expect(ids(await (await pedir()).json())).not.toContain(id(8));
    expect((await pedir(`?organization=${OUTRA}`)).status).toBe(403);
  });
  it('chave de grupo: todas as empresas abaixo dela, e só essas', async () => {
    const b = await (await pedir('', 'grupo')).json();
    expect(ids(b)).toEqual([id(1), id(2), id(3), id(4), id(8)]);
    expect(b.organization).toEqual({ id: GRUPO, name: 'Grupo BMLAR' });
    expect(b.organizations.map((o: Linha) => o.name).sort()).toEqual(['BMLar', 'Grupo BMLAR', 'Mudelar']);
    expect(ids(await (await pedir(`?organization=${OUTRA}`, 'grupo')).json())).toEqual([id(8)]);
    expect((await pedir(`?organization=${ALHEIA}`, 'grupo')).status).toBe(403);
  });
  it('datas e tipo', async () => {
    expect(ids(await (await pedir('?since=2026-01-01', 'grupo')).json())).toEqual([id(1), id(2), id(3), id(4)]);
    expect(ids(await (await pedir('?until=2025-12-31', 'grupo')).json())).toEqual([id(8)]);
    expect(ids(await (await pedir('?type=client')).json())).toEqual([id(4)]);
    expect(ids(await (await pedir('?type=lead')).json())).toEqual([id(1), id(2), id(3)]);
    expect((await pedir('?since=ontem')).status).toBe(400);
  });
  it('localidade: morada da ficha ou, na falta dela, os dados da lead; as páginas continuam certas', async () => {
    expect(ids(await (await pedir('?city=lisboa')).json())).toEqual([id(1)]);
    expect(ids(await (await pedir('?district=Setubal')).json())).toEqual([id(4)]);
    expect(ids(await (await pedir('?postal_code=1000,2800')).json())).toEqual([id(1), id(4)]);
    expect(ids(await (await pedir('?city=Sintra', 'grupo')).json())).toEqual([id(8)]);
    expect(ids(await (await pedir('?district=lisboa', 'grupo')).json())).toEqual([id(1), id(8)]);
    const a = await (await pedir('?postal_code=1000,2800&limit=1')).json();
    expect(ids(a)).toEqual([id(1)]);
    const z = await (await pedir(`?postal_code=1000,2800&limit=1&after=${a.next_cursor}`)).json();
    expect(ids(z)).toEqual([id(4)]);
  });
  it('sem details a resposta é a de sempre; details=full junta os dados todos', async () => {
    const simples = await (await pedir('', 'grupo')).json();
    expect(simples.contacts.every((c: Linha) => !('details' in c))).toBe(true);
    const b = await (await pedir('?details=full', 'grupo')).json();
    const oito = b.contacts.find((c: Linha) => c.external_id === id(8));
    expect(oito).toMatchObject({ name: 'Pessoa 8', email: 'p8@exemplo.pt', company: 'Obras Lda', consent: false });
    expect(oito.details).toEqual({
      type: 'lead', organization: { id: OUTRA, name: 'BMLar' }, date: '2025-06-01T00:00:00Z', status: 'new',
      source: 'Site', campaign: 'Campanha Verão', tags: ['vip'], locale: 'pt', last_activity_at: '2025-06-02T00:00:00Z',
      city: 'Sintra', district: 'Lisboa', postal_code: '2710-001', work_type: 'Cozinha', work_scope: 'Remodelação completa',
    });
    const quatro = b.contacts.find((c: Linha) => c.external_id === id(4));
    expect(quatro.details).toMatchObject({ type: 'client', organization: { id: ORG, name: 'Mudelar' }, city: 'Almada', district: 'Setúbal', postal_code: '2800-200' });
  });
});
