import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { guide } from './support-guide.js';

export const providers = {
  openai: 'https://api.openai.com/v1/responses',
  hetzner: 'https://inference.hetzner.com/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  opencode: 'https://opencode.ai/inference/openai/v1/chat/completions',
  'opencode-go': 'https://opencode.ai/inference/go/openai/v1/chat/completions',
  zai: 'https://api.z.ai/api/paas/v4/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  deepseek: 'https://api.deepseek.com/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  compatible: '',
} as const;

export const provider = z.enum(Object.keys(providers) as (keyof typeof providers)[]);
export type Provider = z.infer<typeof provider>;

export function providerEndpoint(
  id: Provider,
  env = process.env.STAFF_SUPPORT_COMPATIBLE_ENDPOINT,
) {
  if (id !== 'compatible') return providers[id];
  if (!env) throw new Error('Configure an OpenAI-compatible gateway on the API server.');
  const endpoint = new URL(env);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    endpoint.search ||
    endpoint.port ||
    !endpoint.pathname.endsWith('/chat/completions')
  )
    throw new Error('Configure an HTTPS OpenAI-compatible chat completions endpoint.');
  return endpoint.href;
}

export async function classify(
  id: Provider,
  model: string,
  key: string,
  terms: string[],
  send = fetch,
) {
  const instruction =
    'Classify these hotel POS help keywords. Return one ID only. ' +
    guide.map((topic) => topic.id + ': ' + topic.terms.join(', ')).join('; ');
  const input = terms.join(' ');
  const opts = {
    model,
    ...(id === 'openai'
      ? { instructions: instruction, input, max_output_tokens: 64, store: false }
      : id === 'anthropic'
        ? { system: instruction, messages: [{ role: 'user', content: input }], max_tokens: 64 }
        : {
            messages: [
              { role: 'system', content: instruction },
              { role: 'user', content: input },
            ],
            max_tokens: 64,
          }),
  };
  const response = await send(providerEndpoint(id), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
    headers: {
      'content-type': 'application/json',
      ...(id.startsWith('opencode')
        ? { 'x-opencode-session': 'ses_' + randomUUID().replaceAll('-', '') }
        : {}),
      ...(id === 'anthropic'
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : { authorization: 'Bearer ' + key }),
    },
    body: JSON.stringify(opts),
  });
  if (!response.ok) throw new Error('Model or credential was rejected by the provider.');
  const data = z
    .object({
      output: z
        .array(
          z.object({
            type: z.string(),
            content: z
              .array(z.object({ type: z.string(), text: z.string().optional() }))
              .optional(),
          }),
        )
        .optional(),
      content: z.array(z.object({ text: z.string().optional() })).optional(),
      choices: z
        .array(z.object({ message: z.object({ content: z.string().nullable().optional() }) }))
        .optional(),
    })
    .parse(await response.json());
  const responseText =
    id === 'openai'
      ? data.output
          ?.find((node) => node.type === 'message')
          ?.content?.find((node) => node.type === 'output_text')?.text
      : id === 'anthropic'
        ? data.content?.[0]?.text
        : data.choices?.[0]?.message.content;
  if (typeof responseText !== 'string') throw new Error('Unexpected provider response.');
  const result = guide.find((topic) => topic.id === responseText.trim().toLowerCase());
  if (!result) throw new Error('The model returned an unknown help topic.');
  return result;
}
