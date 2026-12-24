import { describe, expect, it } from 'vitest';
import { selectableModels } from './support-models.js';
import { classify } from './support-provider.js';

describe('provider model catalogue', () => {
  it('offers available OpenAI staff help models and filters incompatible OpenCode models', async () => {
    await expect(
      selectableModels('openai', 'qa-key', async (url, request) => {
        expect(url).toBe('https://api.openai.com/v1/models');
        expect(request?.redirect).toBe('error');
        return Response.json({ data: [{ id: 'gpt-6-luna' }, { id: 'text-embedding-3-small' }] });
      }),
    ).resolves.toEqual(['gpt-6-luna']);
    await expect(
      selectableModels('opencode-go', 'qa-key', async () =>
        Response.json({
          data: [
            {
              id: 'glm-5.3-flash',
              type: 'chat',
              api: { 'chat-completions': {} },
              cost: { text: { input: { price: 0.15 } } },
            },
            {
              id: 'claude',
              type: 'chat',
              api: { messages: {} },
              cost: { text: { input: { price: 0.5 } } },
            },
            {
              id: 'sample-free',
              type: 'chat',
              api: { 'chat-completions': {} },
              cost: { text: { input: { price: 0 } } },
            },
            { id: 'image-model', type: 'image', cost: {} },
          ],
        }),
      ),
    ).resolves.toEqual(['glm-5.3-flash']);
  });

  it('uses the verified short classification parameters for both proposed routes', async () => {
    await classify('openai', 'gpt-6-luna', 'qa-key', ['receipt'], async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        reasoning: { effort: 'none' },
        store: false,
      });
      return Response.json({
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'print' }] }],
      });
    });
    await classify('opencode-go', 'glm-5.3-flash', 'qa-key', ['receipt'], async (_url, init) => {
      expect(new Headers(init?.headers).get('x-opencode-session')).toMatch(/^ses_/);
      expect(JSON.parse(String(init?.body))).toMatchObject({
        reasoning_effort: 'low',
        max_tokens: 256,
      });
      return Response.json({ choices: [{ message: { content: 'print' } }] });
    });
  });
});
