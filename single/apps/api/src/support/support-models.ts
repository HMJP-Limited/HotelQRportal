import { z } from 'zod';
import { providerJson, type Provider } from './support-provider.js';

const endpoints = {
  openai: 'https://api.openai.com/v1/models',
  opencode: 'https://opencode.ai/inference/v1/models',
  'opencode-go': 'https://opencode.ai/inference/go/v1/models',
} as const;

const openAiModels =
  /^gpt-(?:4o-mini|5(?:\.[1-9])?-(?:mini|nano|luna)|6(?:\.[1-9])?-(?:luna|sol|terra|astra))$/;

const catalogue = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        type: z.string().optional(),
        api: z.record(z.string(), z.unknown()).optional(),
        cost: z
          .object({
            text: z
              .object({
                input: z.object({ price: z.number() }).optional(),
                output: z.object({ price: z.number() }).optional(),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .max(600),
});

export function supportsModelCatalogue(kind: Provider): kind is keyof typeof endpoints {
  return Object.hasOwn(endpoints, kind);
}

export async function selectableModels(kind: Provider, key: string, send = fetch) {
  if (!supportsModelCatalogue(kind)) throw new Error('Catalogue is unavailable for this provider.');
  const response = await send(endpoints[kind], {
    headers: { authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('Provider rejected the catalogue request.');
  }
  const items = catalogue.parse(await providerJson(response, 2 * 1024 * 1024)).data;
  return [
    ...new Set(
      items
        .filter((entry) => {
          if (!/^[\w.:\-/]{1,120}$/.test(entry.id)) return false;
          if (kind === 'openai') return openAiModels.test(entry.id);
          return (
            entry.type === 'chat' &&
            !!entry.api?.['chat-completions'] &&
            (entry.cost?.text?.input?.price ?? 0) + (entry.cost?.text?.output?.price ?? 0) > 0
          );
        })
        .map((entry) => entry.id),
    ),
  ].sort();
}
