// campanha-eventos: regras e handler com base simulada. Nada toca na base.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alertaDoEvento, cliqueRepetido, destinatarios, empresaDaMarca, fichaDaPessoa, lerEventos, problemaDaChave, telefoneCurto } from './eventos.ts';

vi.mock('https://esm.sh/@supabase/supabase-js@2.80.0', () => ({ createClient: () => estado.client }));
vi.mock('../_shared/sentry.ts', () => ({ initSentry: () => undefined, captureError: async (e: unknown) => { estado.erro = e; } }));
vi.mock('../_shared/rateLimit.ts', () => ({
  getClientIp: () => '1.2.3.4',
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  recordRateLimitAttempt: async () => undefined,
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));
vi.mock('../_shared/notificationSettings.ts', () => ({ isNotificationEnabled: async () => estado.sinoLigado }));

type Linha = Record<string, unknown>;
const estado = vi.hoisted(() => ({ client: null as unknown, tabelas: {} as Record<string, Linha[]>, erro: null as unknown, n: 0, sinoLigado: true }));

const GRUPO = 'cccccccc-0000-4000-8000-000000000003';
const MUDELAR = 'aaaaaaaa-0000-4000-8000-000000000001';
const BMGEST = 'bbbbbbbb-0000-4000-8000-000000000002';
const ALHEIA = 'dddddddd-0000-4000-8000-000000000004';
const id = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AGORA = new Date('2026-12-04T12:00:00Z');
const CATARINA = 'auth-catarina';
const COMERCIAL = 'auth-comercial';

const valor = (l: Linha, c: string) => {
  const m = /^(\w+)->>(\w+)$/.exec(c);
  return m ? String((l[m[1]] as Linha | null)?.[m[2]] ?? '') : l[c];
};

function clienteSimulado() {
  return {
    from(tabela: string) {
      const fs: ((l: Linha) => boolean)[] = [];
      let unico = false;
      let op: { tipo: 'ler' } | { tipo: 'inserir'; linha: Linha } | { tipo: 'atualizar'; campos: Linha } | { tipo: 'upsert'; linha: Linha; chaves: string[] } = { tipo: 'ler' };
      const b: Record<string, unknown> = {
        select: () => b, order: () => b, limit: () => b,
        insert: (linha: Linha) => { op = { tipo: 'inserir', linha }; return b; },
        update: (campos: Linha) => { op = { tipo: 'atualizar', campos }; return b; },
        upsert: (linha: Linha, o: { onConflict: string }) => { op = { tipo: 'upsert', linha, chaves: o.onConflict.split(',') }; return b; },
        eq: (c: string, v: unknown) => { fs.push((l) => valor(l, c) === v); return b; },
        neq: (c: string, v: unknown) => { fs.push((l) => l[c] !== v); return b; },
        is: (c: string, v: unknown) => { fs.push((l) => (l[c] ?? null) === v); return b; },
        in: (c: string, vs: unknown[]) => { fs.push((l) => vs.includes(l[c])); return b; },
        like: (c: string, v: string) => { const fim = v.replace(/^%/, ''); fs.push((l) => String(l[c]).replace(/\D/g, '').endsWith(fim)); return b; },
        ilike: (c: string, v: string) => { fs.push((l) => String(l[c]).toLowerCase() === v.replace(/\\(.)/g, '$1').toLowerCase()); return b; },
        maybeSingle: () => { unico = true; return b; },
        then: (r: (v: unknown) => unknown) => {
          const t = (estado.tabelas[tabela] ??= []);
          if (op.tipo === 'inserir') {
            // como o índice notifications_dedup da produção: (type, entity_id, user_id) enquanto não resolvida
            const l = op.linha;
            if (tabela === 'notifications' && l.entity_id && t.some((x) => x.type === l.type && x.entity_id === l.entity_id && x.user_id === l.user_id && !x.is_resolved)) {
              return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "notifications_dedup"' } }).then(r);
            }
            const nova = { id: `${tabela}-${++estado.n}`, ...op.linha };
            t.push(nova);
            return Promise.resolve({ data: unico ? { id: nova.id } : [nova], error: null }).then(r);
          }
          if (op.tipo === 'upsert') {
            const { linha, chaves } = op;
            const ja = t.find((l) => chaves.every((k) => l[k] === linha[k]));
            if (ja) Object.assign(ja, linha); else t.push({ id: `${tabela}-${++estado.n}`, ...linha });
            return Promise.resolve({ data: null, error: null }).then(r);
          }
          const linhas = t.filter((l) => fs.every((f) => f(l)));
          if (op.tipo === 'atualizar') { for (const l of linhas) Object.assign(l, (op as { campos: Linha }).campos); return Promise.resolve({ data: null, error: null }).then(r); }
          return Promise.resolve({ data: unico ? linhas[0] ?? null : linhas, error: null }).then(r);
        },
      };
      return b;
    },
  };
}

let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  estado.client = clienteSimulado();
  estado.erro = null;
  estado.n = 0;
  estado.sinoLigado = true;
  const reg = (n: number, e: number, org: string, o: Linha = {}) => ({ id: `lead-${n}`, entity_id: id(e), organization_id: org, root_organization_id: GRUPO, deleted_at: null, status: 'qualified', assigned_to: null, created_at: '2026-09-01T00:00:00Z', ...o });
  estado.tabelas = {
    scoped_api_tokens: [
      { id: 't1', token_key: 'mudelar', organization_id: MUDELAR, is_active: true, expires_at: null, scopes: ['campaign.events'], usage_count: 0 },
      { id: 't2', token_key: 'grupo', organization_id: GRUPO, is_active: true, expires_at: null, scopes: ['campaign.events_group'], usage_count: 0 },
      { id: 't3', token_key: 'ler', organization_id: MUDELAR, is_active: true, expires_at: null, scopes: ['contacts.read', 'contacts.notes_group'], usage_count: 0 },
    ],
    anew_hierarchy: [{ id: 1, parent_org_id: GRUPO, child_org_id: MUDELAR }, { id: 2, parent_org_id: GRUPO, child_org_id: BMGEST }],
    anew_organizations: [{ id: MUDELAR, name: 'Mudelar' }, { id: BMGEST, name: 'BMGest' }, { id: GRUPO, name: 'Grupo BMLar' }],
    anew_leads: [
      reg(1, 1, MUDELAR, { assigned_to: 'u-comercial' }),
      reg(2, 2, BMGEST),
      reg(3, 3, ALHEIA),
      reg(4, 4, MUDELAR, { status: 'converted' }),
      reg(6, 6, MUDELAR),
    ],
    anew_clients: [{ id: 'cliente-4', entity_id: id(4), organization_id: MUDELAR, root_organization_id: GRUPO, deleted_at: null, assigned_to: null, created_at: '2026-10-01T00:00:00Z' }],
    anew_entities: [{ id: id(1), display_name: 'Ana Maria Teste Exemplo' }, { id: id(4), first_name: 'Ana', last_name: 'Cliente' }],
    anew_entity_emails: [{ entity_id: id(1), email: 'Ana.Teste@exemplo.pt' }],
    anew_entity_phones: [{ entity_id: id(2), phone_number: '912 345 678' }],
    anew_users: [
      { id: 'u-comercial', email: 'comercial@mudelar.pt', auth_user_id: COMERCIAL },
      { id: 'u-catarina', email: 'Catarina.Ferreira@bmlar.pt', auth_user_id: CATARINA },
    ],
    data_erasure_requests: [{ entity_id: id(6), status: 'pending' }],
    campanha_sinais: [],
    entity_interactions: [],
    notifications: [],
  };
  vi.resetModules();
  const servidos: ((r: Request) => Promise<Response>)[] = [];
  (globalThis as unknown as { Deno: unknown }).Deno = {
    env: { get: (k: string) => ({ SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k' } as Record<string, string>)[k] },
    serve: (h: (r: Request) => Promise<Response>) => { servidos.push(h); },
  };
  await import('./index.ts');
  handler = servidos[0];
});

const post = (corpo: unknown, chave = 'grupo') => handler(new Request('http://x/campanha-eventos', {
  method: 'POST', headers: { 'X-API-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
}));
const sinais = () => estado.tabelas.campanha_sinais;
const notifs = () => estado.tabelas.notifications;
const PEDIDO_ANA = {
  ref: 'pedido-2', kind: 'pedido', brand: 'mudelar', campaign: 'Boas Festas', external_id: id(1),
  name: 'Ana Maria Teste Exemplo', email: 'ana.teste@exemplo.pt', phone: '910000001',
  gift: 'Ver antes de decidir', preferred_time: 'Manhã', email_code: 'E1', at: '2026-12-03T15:41:01Z',
};

describe('regras', () => {
  it('a chave tem de ter o âmbito dos eventos', () => {
    const base = { id: 'x', organization_id: MUDELAR, is_active: true, expires_at: null };
    expect(problemaDaChave({ ...base, scopes: ['contacts.read'] }, AGORA)?.status).toBe(403);
    expect(problemaDaChave({ ...base, scopes: ['campaign.events'] }, AGORA)).toBeNull();
    expect(problemaDaChave({ ...base, scopes: ['campaign.events_group'] }, AGORA)).toBeNull();
    expect(problemaDaChave({ ...base, is_active: false, scopes: ['campaign.events'] }, AGORA)?.status).toBe(401);
    expect(problemaDaChave({ ...base, organization_id: null, scopes: ['campaign.events'] }, AGORA)?.status).toBe(403);
  });

  it('lê um evento, uma lista ou { events }, e recusa o que vem incompleto', () => {
    for (const corpo of [PEDIDO_ANA, [PEDIDO_ANA], { events: [PEDIDO_ANA] }]) {
      const r = lerEventos(corpo, AGORA);
      expect('eventos' in r && r.eventos[0].evento?.tipo).toBe('pedido');
    }
    const erro = (e: unknown) => { const r = lerEventos([e], AGORA); return 'eventos' in r ? r.eventos[0].erro : r.error; };
    expect(erro({ kind: 'pedido', external_id: id(1) })).toMatch(/ref/);
    expect(erro({ ref: 'a', kind: 'visita', external_id: id(1) })).toMatch(/desconhecido/);
    expect(erro({ ref: 'a', kind: 'pedido' })).toMatch(/quem é/);
    expect(erro({ ref: 'a', kind: 'pedido', external_id: '12' })).toMatch(/não é um id/);
    expect(erro({ ref: 'a', kind: 'resposta', external_id: id(1), answer: 'talvez' })).toMatch(/Resposta/);
    expect(erro({ ref: 'a', kind: 'chamada', external_id: id(1) })).toMatch(/resultado nem notas/);
    expect(erro({ ref: 'a', kind: 'pedido', external_id: id(1), at: 'ontem' })).toMatch(/data/);
    expect(lerEventos([], AGORA)).toEqual({ error: 'Não veio nenhum evento.' });
  });

  it('datas no futuro ficam com a hora de agora', () => {
    const r = lerEventos({ ...PEDIDO_ANA, at: '2030-01-01T00:00:00Z' }, AGORA);
    expect('eventos' in r && r.eventos[0].evento?.data).toBe(AGORA.toISOString());
  });

  it('telefones portugueses com e sem indicativo', () => {
    expect(telefoneCurto('+351 910 000 001')).toBe('910000001');
    expect(telefoneCurto('00351910000001')).toBe('910000001');
    expect(telefoneCurto('910000001')).toBe('910000001');
    expect(telefoneCurto('12345')).toBeNull();
  });

  it('a lead ganha ao cliente; fora das empresas da chave não conta', () => {
    const f = (o: Partial<Parameters<typeof fichaDaPessoa>[0][number]>) => ({ id: 'x', entity_id: id(1), organization_id: MUDELAR, root_organization_id: null, assigned_to: null, created_at: null, cliente: false, ...o });
    expect(fichaDaPessoa([f({ id: 'c', cliente: true }), f({ id: 'l' })], [MUDELAR])?.id).toBe('l');
    expect(fichaDaPessoa([f({ organization_id: ALHEIA })], [MUDELAR])).toBeNull();
  });

  it('a empresa da marca', () => {
    const orgs = [{ id: 'x1', name: 'BMGest - Delegação Norte' }, { id: 'x2', name: 'Mudelar - Lisboa (Sede)' }, { id: MUDELAR, name: 'Mudelar' }, { id: BMGEST, name: 'BMGest, Serviços Técnicos & Gestão, Lda' }];
    expect(empresaDaMarca('mudelar', orgs)).toBe(MUDELAR);
    expect(empresaDaMarca('bmg', orgs)).toBe(BMGEST);
    expect(empresaDaMarca('outra', orgs)).toBeNull();
  });

  it('textos dos alertas', () => {
    const ler = (e: unknown) => { const r = lerEventos(e, AGORA); if (!('eventos' in r) || !r.eventos[0].evento) throw new Error('x'); return r.eventos[0].evento; };
    const a = alertaDoEvento(ler(PEDIDO_ANA), 'Ana Teste');
    expect(a?.title).toBe('🎁 Ana Teste pediu um presente na campanha Boas Festas');
    expect(a?.message).toBe('Presente «Ver antes de decidir», prefere manhã. Pedido a 3 de dezembro às 15:41. Ligar hoje.');
    expect(a?.priority).toBe('high');
    expect(alertaDoEvento(ler({ ref: 'c', kind: 'clique', external_id: id(1), email_code: 'E1' }), 'Ana')?.priority).toBe('medium');
    expect(alertaDoEvento(ler({ ref: 'r', kind: 'resposta', external_id: id(1), answer: 'quero' }), 'Ana')?.title).toMatch(/Quero avançar/);
    expect(alertaDoEvento(ler({ ref: 'k', kind: 'chamada', external_id: id(1), outcome: 'adiou' }), 'Ana')).toBeNull();
  });

  it('quem recebe e cliques repetidos', () => {
    expect(destinatarios('a', ['b', 'a'], false)).toEqual(['a', 'b']);
    expect(destinatarios('a', ['b'], true)).toEqual(['a']);
    expect(destinatarios(null, ['b'], true)).toEqual(['b']);
    const clique = { tipo: 'clique', ref: 'clique-9' } as Parameters<typeof cliqueRepetido>[0];
    expect(cliqueRepetido(clique, [{ ref: 'pedido-1', kind: 'pedido' }])).toBe(true);
    expect(cliqueRepetido(clique, [{ ref: 'clique-9', kind: 'clique' }])).toBe(false);
    expect(cliqueRepetido(clique, [{ ref: 'chamada-1', kind: 'chamada' }])).toBe(false);
  });
});

describe('handler', () => {
  it('sem chave, chave errada ou só de leitura: recusa', async () => {
    expect((await handler(new Request('http://x', { method: 'POST', body: '{}' }))).status).toBe(401);
    expect((await post(PEDIDO_ANA, 'nada')).status).toBe(401);
    expect((await post(PEDIDO_ANA, 'ler')).status).toBe(403);
    expect((await handler(new Request('http://x', { method: 'GET' }))).status).toBe(405);
  });

  it('pedido: grava o sinal e alerta o responsável e a Catarina, no topo das Leads e no sino', async () => {
    const r = await post(PEDIDO_ANA);
    const corpo = await r.json();
    expect(r.status).toBe(200);
    expect(corpo.results[0]).toMatchObject({ ref: 'pedido-2', status: 'gravado', record: 'lead', alerts: 4 });
    expect(sinais()).toHaveLength(1);
    expect(sinais()[0]).toMatchObject({ organization_id: MUDELAR, entity_id: id(1), lead_id: 'lead-1', kind: 'pedido', gift: 'Ver antes de decidir', preferred_time: 'Manhã', occurred_at: '2026-12-03T15:41:01.000Z' });
    expect(notifs().map((n) => `${n.user_id}:${n.kind}`).sort()).toEqual([`${CATARINA}:alert`, `${CATARINA}:notification`, `${COMERCIAL}:alert`, `${COMERCIAL}:notification`]);
    const alerta = notifs().find((n) => n.kind === 'alert') as Linha;
    expect(alerta).toMatchObject({ entity_type: 'lead', entity_id: 'lead-1', link: '/leads?open=lead-1', action_type: 'call_now', action_config: { entity_ids: ['lead-1'] }, priority: 'high', organization_id: MUDELAR });
    expect(alerta.title).toBe('🎁 Ana Maria Teste Exemplo pediu um presente na campanha Boas Festas');
    expect(estado.tabelas.entity_interactions).toHaveLength(0); // não mexe na cronologia nem na fase
  });

  it('o mesmo pedido duas vezes não duplica nada', async () => {
    await post(PEDIDO_ANA);
    const r = await (await post({ ...PEDIDO_ANA, preferred_time: 'Tarde' })).json();
    expect(r.results[0]).toMatchObject({ status: 'gravado', alerts: 0 });
    expect(sinais()).toHaveLength(1);
    expect(sinais()[0].preferred_time).toBe('Tarde');
    expect(notifs()).toHaveLength(4);
  });

  it('um clique de quem já pediu fica gravado mas não volta a alertar', async () => {
    await post(PEDIDO_ANA);
    const r = await (await post({ ref: 'clique-243', kind: 'clique', external_id: id(1), email_code: 'E1' })).json();
    expect(r.results[0]).toMatchObject({ status: 'gravado', alerts: 0 });
    expect(sinais().map((s) => s.kind)).toEqual(['pedido', 'clique']);
  });

  it('na mesma remessa: pedido e depois clique da mesma pessoa só alertam uma vez', async () => {
    const r = await (await post([PEDIDO_ANA, { ref: 'clique-243', kind: 'clique', external_id: id(1) }])).json();
    expect(r.results.map((x: Linha) => x.alerts)).toEqual([4, 0]);
  });

  it('acha a pessoa pelo email ou pelo telefone quando não vem external_id', async () => {
    const r = await (await post([
      { ref: 'pedido-10', kind: 'pedido', email: 'ana.teste@exemplo.pt', name: 'Ana' },
      { ref: 'pedido-11', kind: 'pedido', phone: '+351 912345678', name: 'Bruno' },
    ])).json();
    expect(r.results.map((x: Linha) => `${x.status}:${x.external_id}`)).toEqual([`gravado:${id(1)}`, `gravado:${id(2)}`]);
    // a lead da BMGest não tem responsável: só a Catarina
    expect(notifs().filter((n) => (n.data as Linha).ref === 'pedido-11').map((n) => n.user_id)).toEqual([CATARINA, CATARINA]);
  });

  it('a chave de uma empresa só alcança essa empresa', async () => {
    const r = await (await post({ ref: 'pedido-11', kind: 'pedido', phone: '912345678' }, 'mudelar')).json();
    expect(r.results[0].status).toBe('sem_ficha');
  });

  it('quem não está na Olyvia: aviso no sino à Catarina com os dados, sem criar nada', async () => {
    const r = await (await post({ ref: 'pedido-1', kind: 'pedido', brand: 'mudelar', name: 'Tiago Teste', email: 'tiago@exemplo.pt', phone: '936546884', gift: 'Ver antes de decidir', preferred_time: 'Manhã' })).json();
    expect(r.results[0]).toMatchObject({ status: 'sem_ficha', alerts: 1 });
    expect(sinais()).toHaveLength(0);
    expect(notifs()[0]).toMatchObject({ user_id: CATARINA, kind: 'notification', type: 'campanha_sem_ficha', organization_id: MUDELAR });
    expect(notifs()[0].message).toMatch(/936546884 · tiago@exemplo.pt · presente «Ver antes de decidir», prefere manhã/);
    // e não repete
    await post({ ref: 'pedido-1', kind: 'pedido', brand: 'mudelar', name: 'Tiago Teste', email: 'tiago@exemplo.pt' });
    expect(notifs()).toHaveLength(1);
  });

  it('chamada: entra na cronologia como chamada e atualiza ao reenviar; sem alerta', async () => {
    await post({ ref: 'chamada-17', kind: 'chamada', external_id: id(1), outcome: 'adiou', notes: 'Ligar em janeiro', author: 'Catarina', at: '2026-12-04T10:00:00Z' });
    expect(estado.tabelas.entity_interactions).toHaveLength(1);
    expect(estado.tabelas.entity_interactions[0]).toMatchObject({
      entity_id: id(1), organization_id: MUDELAR, interaction_type: 'call', result: 'answered', subject: 'Plataforma de emails · chamada-17',
      notes: 'Adiou, voltar a ligar. Ligar em janeiro (Registado por Catarina na plataforma de emails, campanha Boas Festas.)',
    });
    await post({ ref: 'chamada-17', kind: 'chamada', external_id: id(1), outcome: 'marcou', author: 'Catarina' });
    expect(estado.tabelas.entity_interactions).toHaveLength(1);
    expect(estado.tabelas.entity_interactions[0].sentiment).toBe('positive');
    expect(sinais()).toHaveLength(1);
    expect(notifs()).toHaveLength(0);
  });

  it('lead convertida em cliente: fica no cliente, com alerta de cliente', async () => {
    const r = await (await post({ ref: 'clique-5', kind: 'clique', external_id: id(4) })).json();
    expect(r.results[0]).toMatchObject({ status: 'gravado', record: 'client' });
    expect(sinais()[0]).toMatchObject({ client_id: 'cliente-4', lead_id: null });
    expect(notifs().find((n) => n.kind === 'alert')).toMatchObject({ entity_type: 'client', link: '/clients?open=cliente-4', user_id: CATARINA });
  });

  it('alert: false grava o sinal sem alertar; nota sem resultado fica como nota', async () => {
    await post([{ ...PEDIDO_ANA, alert: false }, { ref: 'chamada-10', kind: 'chamada', external_id: id(1), notes: 'Tem obra a decorrer' }]);
    expect(sinais()).toHaveLength(2);
    expect(notifs()).toHaveLength(0);
    expect(estado.tabelas.entity_interactions[0]).toMatchObject({ interaction_type: 'note', result: null });
  });

  it('proposta em curso: só o responsável recebe', async () => {
    await post({ ...PEDIDO_ANA, in_progress: true });
    expect([...new Set(notifs().map((n) => n.user_id))]).toEqual([COMERCIAL]);
  });

  it('sino desligado pela empresa: fica só o alerta no topo das Leads', async () => {
    estado.sinoLigado = false;
    await post(PEDIDO_ANA);
    expect(notifs().every((n) => n.kind === 'alert')).toBe(true);
  });

  it('o alerta e o sino têm tipos diferentes; um 2.º clique noutro email não rebenta', async () => {
    await post({ ref: 'clique-1', kind: 'clique', external_id: id(2) });
    expect(notifs().map((n) => `${n.kind}:${n.type}`).sort()).toEqual(['alert:campanha_clique', 'notification:campanha_clique_sino']);
    // o 1.º ainda não foi resolvido: o 2.º clique fica gravado, sem erro e sem novo alerta
    const r = await post({ ref: 'clique-2', kind: 'clique', external_id: id(2) });
    expect(r.status).toBe(200);
    expect(sinais()).toHaveLength(2);
    expect(notifs()).toHaveLength(2);
  });

  it('pedido de apagamento e empresas fora da chave: erro, nada gravado', async () => {
    const r = await (await post([{ ref: 'a', kind: 'clique', external_id: id(6) }, { ref: 'b', kind: 'clique', external_id: id(3) }])).json();
    expect(r.results.map((x: Linha) => x.status)).toEqual(['erro', 'sem_ficha']);
    expect(sinais()).toHaveLength(0);
    expect(notifs()).toHaveLength(0);
  });
});
