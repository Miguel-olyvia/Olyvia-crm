import { describe, it, expect, vi } from 'vitest';
import { selectAllPagesOrThrow, selectInBatches, selectInBatchesOrThrow } from '@/hooks/useEntityIdentity';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`);

describe('selectInBatches', () => {
  it('parte a lista em lotes em vez de mandar tudo num pedido so', async () => {
    const lotes: string[][] = [];
    await selectInBatches(ids(650), async (batch) => {
      lotes.push(batch);
      return { data: batch.map((id) => ({ id })) };
    });
    expect(lotes.length).toBeGreaterThan(1);
    expect(Math.max(...lotes.map((l) => l.length))).toBeLessThanOrEqual(200);
    expect(lotes.flat()).toHaveLength(650);
  });

  it('devolve tudo o que os lotes trouxeram', async () => {
    const r = await selectInBatches(ids(450), async (batch) => ({ data: batch.map((id) => ({ id })) }));
    expect(r).toHaveLength(450);
  });
});

describe('selectInBatchesOrThrow', () => {
  it('rebenta quando um lote falha, em vez de devolver uma lista curta', async () => {
    const run = vi.fn(async (batch: string[]) =>
      batch.includes('id-300')
        ? { data: null, error: { message: 'Bad Request' } }
        : { data: batch.map((id) => ({ id })), error: null });
    await expect(selectInBatchesOrThrow(ids(650), run)).rejects.toThrow('Bad Request');
  });

  it('sem erro, comporta-se como o selectInBatches', async () => {
    const r = await selectInBatchesOrThrow(ids(650), async (batch) => ({
      data: batch.map((id) => ({ id })), error: null,
    }));
    expect(r).toHaveLength(650);
  });
});

describe('selectAllPagesOrThrow', () => {
  const linhas = Array.from({ length: 1217 }, (_, i) => i);
  // Servidor que corta cada resposta em `max`, como o PostgREST.
  const servidor = (max: number) => async (from: number, to: number) => ({
    data: linhas.slice(from, Math.min(to + 1, from + max)),
    error: null,
  });

  it('traz também quem fica depois das 1000 linhas', async () => {
    expect(await selectAllPagesOrThrow(servidor(1000))).toEqual(linhas);
  });

  it('não perde ninguém se o limite do servidor for menor do que a página', async () => {
    expect(await selectAllPagesOrThrow(servidor(500))).toEqual(linhas);
  });

  it('um erro numa página é erro, não uma lista incompleta', async () => {
    const run = async (from: number, to: number) =>
      from === 0 ? servidor(1000)(from, to) : { data: null, error: { message: 'falhou' } };
    await expect(selectAllPagesOrThrow(run)).rejects.toThrow('falhou');
  });
});
