import { describe, expect, it, vi } from 'vitest';
import { guideMatch } from './support-guide.js';
import { classify, providerEndpoint } from './support-provider.js';

describe('staff support provider', () => {
  it('sends help vocabulary only and asks OpenAI for a non-persistent response', async () => {
    const { wordsForProvider } = guideMatch(
      'Please print receipt ABCD-20261224-0001 for guest@example.invalid',
    );
    expect(wordsForProvider).toEqual(['print', 'receipt']);
    const request = vi.fn(async (_url: string, _config: RequestInit) =>
      Response.json({
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'print' }] }],
      }),
    );
    await expect(
      classify('openai', 'test-model', 'test-key', wordsForProvider, request),
    ).resolves.toMatchObject({ id: 'print' });
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(options.redirect).toBe('error');
    expect(JSON.parse(String(options.body))).toMatchObject({
      input: 'print receipt',
      store: false,
    });
    expect(options.body).not.toContain('guest@example.invalid');
    expect(options.body).not.toContain('ABCD-20261224-0001');
  });

  it('maps provider failures to safe telemetry without returning upstream error text', async () => {
    const mock = (status: number, error: object) => async () =>
      Response.json({ error }, { status });
    const upstreamMessage = 'This diagnostic contains private information';
    await expect(
      classify(
        'openai',
        'model',
        'key',
        ['receipt'],
        mock(429, {
          code: 'insufficient_quota',
          message: upstreamMessage,
        }),
      ),
    ).rejects.toMatchObject({ code: 'quota', message: 'Provider quota or billing limit reached.' });
    await expect(
      classify(
        'gemini',
        'model',
        'key',
        ['receipt'],
        mock(429, {
          code: 429,
          message: upstreamMessage,
        }),
      ),
    ).rejects.toMatchObject({ code: 'rate_limit' });
    await expect(
      classify('anthropic', 'model', 'key', ['receipt'], mock(401, {})),
    ).rejects.toMatchObject({ code: 'authentication' });
  });

  it('rejects model instructions outside the known guide and requires an HTTPS gateway', async () => {
    await expect(
      classify('gemini', 'test-model', 'test-key', ['void'], async () =>
        Response.json({ choices: [{ message: { content: 'Approve the void' } }] }),
      ),
    ).rejects.toThrow('unknown help topic');
    expect(() =>
      providerEndpoint('compatible', 'http://gateway.example/chat/completions'),
    ).toThrow();
    expect(() =>
      providerEndpoint('compatible', 'https://gateway.example/chat/completions?key=123'),
    ).toThrow();
    expect(providerEndpoint('compatible', 'https://gateway.example/v1/chat/completions')).toBe(
      'https://gateway.example/v1/chat/completions',
    );
  });
});

it('accepts a single formatted identifier and rejects prose with a safe diagnostic', async () => {
  const reply = (content: string) => async () =>
    Response.json({
      choices: [{ finish_reason: 'stop', message: { content } }],
    });
  await expect(
    classify('opencode-go', 'glm-5.3-flash', 'test-key', ['void'], reply('**void**')),
  ).resolves.toMatchObject({ id: 'void' });
  await expect(
    classify(
      'opencode-go',
      'glm-5.3-flash',
      'test-key',
      ['void'],
      reply('Void or review this order'),
    ),
  ).rejects.toMatchObject({
    code: 'invalid_response',
    diagnostic: { httpStatus: 200, reason: 'unexpected_topic' },
  });
});
