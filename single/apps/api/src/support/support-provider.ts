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

export class ProviderFailure extends Error {
  constructor(
    readonly code:
      | 'authentication'
      | 'quota'
      | 'rate_limit'
      | 'timeout'
      | 'invalid_model'
      | 'unavailable'
      | 'invalid_response',
    message: string,
    readonly diagnostic?: {
      httpStatus?: number;
      reason?:
        | 'malformed_payload'
        | 'empty_output'
        | 'output_limit'
        | 'unexpected_topic'
        | 'route_deadline';
    },
  ) {
    super(message);
  }
}

export async function providerJson(response: Response, maxBytes = 128 * 1024) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty response.');
  const decoder = new TextDecoder();
  let text = '';
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode()) as unknown;
    length += value.byteLength;
    if (length > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw new Error('Response too large.');
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function rejected(response: Response) {
  const { status } = response;
  const diagnostic = { httpStatus: status };
  if (status === 429 || status === 400 || status === 402 || status === 403) {
    const parsed = z
      .object({
        error: z.object({ type: z.unknown().optional(), code: z.unknown().optional() }).optional(),
      })
      .safeParse(await providerJson(response).catch(() => null));
    const error = parsed.success ? parsed.data.error : undefined;
    const codes = [error?.type, error?.code];
    if (
      status === 402 ||
      codes.some(
        (code) =>
          typeof code === 'string' &&
          [
            'insufficient_quota',
            'credit_balance_exhausted',
            'billing_hard_limit_reached',
            'organization_spend_limit_exceeded',
            'project_spend_limit_exceeded',
            'api_key_spend_limit_exceeded',
          ].includes(code),
      )
    )
      return new ProviderFailure('quota', 'Provider quota or billing limit reached.', diagnostic);
  } else {
    void response.body?.cancel().catch(() => undefined);
  }
  if (status === 429)
    return new ProviderFailure('rate_limit', 'Provider is rate-limiting calls.', diagnostic);
  if (status === 401 || status === 403)
    return new ProviderFailure(
      'authentication',
      'Provider rejected the credential or its access.',
      diagnostic,
    );
  if (status === 400 || status === 404 || status === 422)
    return new ProviderFailure(
      'invalid_model',
      'Provider rejected the model or request.',
      diagnostic,
    );
  return new ProviderFailure('unavailable', 'Provider is unavailable.', diagnostic);
}

export async function classify(
  id: Provider,
  model: string,
  key: string,
  terms: string[],
  send = fetch,
  timeout = 5500,
  routeSignal?: AbortSignal,
) {
  const instruction =
    'Classify these hotel POS help keywords. Return exactly one of the listed IDs as plain text, without explanation. ' +
    guide.map((topic) => topic.id + ': ' + topic.terms.join(', ')).join('; ');
  const input = terms.join(' ');
  const { responseText, capped, response } = await modelText(
    id,
    model,
    key,
    instruction,
    input,
    64,
    timeout,
    routeSignal,
    send,
  );
  // Accept only a single guide ID, allowing harmless formatting from some adapters.
  const token = responseText
    .trim()
    .toLowerCase()
    .replace(/^```(?:text)?\s*([\s\S]*?)\s*```$/, '$1')
    .trim();
  const formatted =
    /^(?:topic\s*:\s*)?(?:"([a-z]+)"|'([a-z]+)'|`([a-z]+)`|\*\*([a-z]+)\*\*|([a-z]+))[.!]?$/.exec(
      token,
    );
  const topicId = formatted?.slice(1).find(Boolean);
  const result = guide.find((topic) => topic.id === topicId);
  if (!result)
    throw new ProviderFailure('invalid_response', 'The model returned an unknown help topic.', {
      httpStatus: response.status,
      reason: capped ? 'output_limit' : 'unexpected_topic',
    });
  return result;
}

export async function modelText(
  id: Provider,
  model: string,
  key: string,
  instruction: string,
  input: string,
  limit: number,
  timeout: number,
  routeSignal?: AbortSignal,
  send = fetch,
) {
  const goFlash = id === 'opencode-go' && model === 'glm-5.3-flash';
  const opts = {
    model,
    ...(id === 'openai'
      ? {
          instructions: instruction,
          input,
          max_output_tokens: limit,
          store: false,
          ...(/^gpt-(?:6(?:[.-]|$)|5\.[4-9](?:-|$))/.test(model)
            ? { reasoning: { effort: 'none' } }
            : {}),
        }
      : id === 'anthropic'
        ? { system: instruction, messages: [{ role: 'user', content: input }], max_tokens: limit }
        : {
            messages: [
              { role: 'system', content: instruction },
              { role: 'user', content: input },
            ],
            max_tokens: goFlash ? Math.max(limit, 256) : limit,
            ...(goFlash ? { reasoning_effort: 'low' } : {}),
          }),
  };
  const attemptSignal = AbortSignal.timeout(timeout);
  const signal = routeSignal ? AbortSignal.any([routeSignal, attemptSignal]) : attemptSignal;
  const aborted = () =>
    new ProviderFailure(
      'timeout',
      'Provider call timed out.',
      routeSignal?.aborted ? { reason: 'route_deadline' } : undefined,
    );
  if (signal.aborted) throw aborted();
  let response: Response;
  try {
    response = await send(providerEndpoint(id), {
      method: 'POST',
      redirect: 'error',
      signal,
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
  } catch {
    throw signal.aborted
      ? aborted()
      : new ProviderFailure('unavailable', 'Could not reach the provider.');
  }
  if (!response.ok) {
    const failure = await rejected(response);
    throw signal.aborted ? aborted() : failure;
  }
  const data = z
    .object({
      stop_reason: z.string().nullable().optional(),
      incomplete_details: z.object({ reason: z.string().optional() }).nullable().optional(),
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
        .array(
          z.object({
            finish_reason: z.string().nullable().optional(),
            message: z.object({ content: z.string().nullable().optional() }),
          }),
        )
        .optional(),
    })
    .safeParse(await providerJson(response).catch(() => null));
  if (signal.aborted) throw aborted();
  if (!data.success)
    throw new ProviderFailure('invalid_response', 'Unexpected provider response.', {
      httpStatus: response.status,
      reason: 'malformed_payload',
    });
  const payload = data.data;
  const responseText =
    id === 'openai'
      ? payload.output
          ?.find((node) => node.type === 'message')
          ?.content?.find((node) => node.type === 'output_text')?.text
      : id === 'anthropic'
        ? payload.content?.[0]?.text
        : payload.choices?.[0]?.message.content;
  const capped =
    payload.choices?.[0]?.finish_reason === 'length' ||
    payload.stop_reason === 'max_tokens' ||
    payload.incomplete_details?.reason === 'max_output_tokens';
  if (!responseText?.trim())
    throw new ProviderFailure('invalid_response', 'Provider returned no usable answer.', {
      httpStatus: response.status,
      reason: capped ? 'output_limit' : 'empty_output',
    });
  return { responseText, capped, response };
}
