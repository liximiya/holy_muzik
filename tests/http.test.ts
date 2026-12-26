import { describe, expect, it } from 'vitest';

import { getText, postJson, setHttpTransport } from '@/lib/http';

/** A service that answers with these statuses one after another. */
function answers(...statuses: number[]): () => number {
  let asked = 0;
  setHttpTransport(async (url) => ({ status: statuses[asked++] ?? 200, url, body: `answer ${asked}` }));
  return () => asked;
}

describe('getText', () => {
  it('asks once more when something on the way has failed', async () => {
    const asked = answers(504, 200);
    expect(await getText('spotify', 'https://service/page')).toBe('answer 2');
    expect(asked()).toBe(2);
  });

  it('gives up after the second failure', async () => {
    const asked = answers(503, 503, 200);
    await expect(getText('spotify', 'https://service/page')).rejects.toMatchObject({
      code: 'http',
      status: 503,
    });
    expect(asked()).toBe(2);
  });

  it('does not insist when the service itself refuses', async () => {
    for (const status of [401, 403, 404, 429, 500]) {
      const asked = answers(status, 200);
      await expect(getText('spotify', 'https://service/page')).rejects.toMatchObject({ status });
      expect(asked()).toBe(1);
    }
  });

  it('never sends the same thing twice', async () => {
    const asked = answers(503, 200);
    await expect(postJson('youtube', 'https://service/api', { some: 'thing' })).rejects.toMatchObject({
      status: 503,
    });
    expect(asked()).toBe(1);
  });
});
