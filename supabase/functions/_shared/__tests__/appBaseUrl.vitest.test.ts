// Base do link do portal nos emails: sempre o dominio de producao da app, nunca o do browser nem o SITE_URL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveAppBaseUrl } from '../appBaseUrl';
import { PRODUCTION_ORIGIN } from '../cors';

type DenoStub = { env: { get: (k: string) => string | undefined } };
const g = globalThis as unknown as { Deno?: DenoStub };
const original = g.Deno;

const setAppUrl = (value: string | undefined) => {
  g.Deno = { env: { get: (k: string) => (k === 'APP_URL' ? value : undefined) } };
};

describe('resolveAppBaseUrl', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    g.Deno = original;
    vi.restoreAllMocks();
  });

  it('APP_URL https valido -> a sua origem', () => {
    setAppUrl('https://app.exemplo.pt');
    expect(resolveAppBaseUrl()).toBe('https://app.exemplo.pt');
  });

  it('remove a barra final e qualquer caminho', () => {
    setAppUrl('https://app.exemplo.pt/');
    expect(resolveAppBaseUrl()).toBe('https://app.exemplo.pt');
    setAppUrl('https://app.exemplo.pt/auth/');
    expect(resolveAppBaseUrl()).toBe('https://app.exemplo.pt');
  });

  it('APP_URL com espacos a volta e aceite', () => {
    setAppUrl('  https://app.exemplo.pt  ');
    expect(resolveAppBaseUrl()).toBe('https://app.exemplo.pt');
  });

  it('APP_URL http -> producao', () => {
    setAppUrl('http://app.exemplo.pt');
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
  });

  it('APP_URL invalido -> producao', () => {
    setAppUrl('isto nao e um url');
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
  });

  it('APP_URL vazio, so espacos ou em falta -> producao', () => {
    setAppUrl('');
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
    setAppUrl('   ');
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
    setAppUrl(undefined);
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
  });

  it('nunca devolve barra final, mesmo em producao', () => {
    setAppUrl(undefined);
    expect(resolveAppBaseUrl().endsWith('/')).toBe(false);
  });

  it('SITE_URL nunca e usado', () => {
    g.Deno = { env: { get: (k: string) => (k === 'SITE_URL' ? 'https://olyvia-crm-bmgest.vercel.app' : undefined) } };
    expect(resolveAppBaseUrl()).toBe(PRODUCTION_ORIGIN);
  });
});
