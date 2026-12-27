import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RotateCw, type LucideIcon } from 'lucide-react';
import { ownerApi } from '../api.js';
import './ai-management.css';

export const providerNames = {
  openai: 'OpenAI',
  hetzner: 'Hetzner Inference',
  gemini: 'Google Gemini',
  opencode: 'OpenCode Console',
  'opencode-go': 'OpenCode Go',
  zai: 'Z.AI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  mistral: 'Mistral',
  compatible: 'OpenAI-compatible gateway',
} as const;
export type ProviderKind = keyof typeof providerNames;
export type Connection = {
  id: string;
  kind: ProviderKind;
  name: string;
  enabled: boolean;
  models: string[];
  hasKey: boolean;
  endpointAvailable: boolean;
};
export const routingTasks = {
  staff_help: {
    label: 'Staff help',
    detail: 'Navigation, orders, printing, reports, breakfast and other help topics.',
  },
  void_request: {
    label: 'Void requests',
    detail: 'Guide staff through requesting a full order void.',
  },
  executive_request: {
    label: 'Executive Order requests',
    detail: 'Guide staff through requesting a conversion to an Executive Order.',
  },
  payments: {
    label: 'Payment guidance',
    detail: 'Help staff find payment and balance collection workflows.',
  },
} as const;
export type Task = keyof typeof routingTasks;
export type RouteEntry = { providerId: string; model: string };
export type AiConfiguration = {
  revision: number;
  enabled: boolean;
  dailyLimit: number;
  providers: Connection[];
  routes: Record<Task, RouteEntry[]>;
  compatibleAvailable: boolean;
};

export function aiPath(propertyId: string) {
  return '/api/v1/admin/properties/' + propertyId + '/staff-ai';
}

export function useAiConfiguration(propertyId: string) {
  const path = aiPath(propertyId);
  return useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<AiConfiguration>(path),
    retry: false,
  });
}

export function AiPage({
  title,
  description,
  icon: Icon,
  link,
  action,
  children,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  link?: { href: string; label: string };
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="owner-page admin-workspace ai-workspace">
      <header className="ai-page-heading">
        <div className="ai-page-symbol">
          <Icon size={25} aria-hidden />
        </div>
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {link && (
          <a className="ai-button" href={link.href}>
            {link.label}
            <ArrowRight size={16} aria-hidden />
          </a>
        )}
        {action}
      </header>
      {children}
    </section>
  );
}

export function AiLoad({ error, retry }: { error: Error | null; retry: () => void }) {
  return error ? (
    <div className="ai-notice" role="alert">
      {error.message}{' '}
      <button type="button" onClick={retry}>
        <RotateCw size={16} aria-hidden /> Retry
      </button>
    </div>
  ) : (
    <p className="ai-card" role="status">
      Loading…
    </p>
  );
}

export function connectionLabel(connection: Connection) {
  return connection.name === connection.kind ? providerNames[connection.kind] : connection.name;
}
