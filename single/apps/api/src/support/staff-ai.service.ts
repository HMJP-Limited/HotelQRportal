import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ReportCrypto } from '../reports/report-storage.js';
import {
  classify,
  modelText,
  ProviderFailure,
  provider,
  providerEndpoint,
  type Provider,
} from './support-provider.js';
import { selectableModels, supportsModelCatalogue } from './support-models.js';
import { guide } from './support-guide.js';

const tasks = ['staff_help', 'void_request', 'executive_request', 'payments'] as const;
type Task = (typeof tasks)[number];
const id = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[a-z0-9-]+$/);
const model = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\w.:\-/]+$/);
const choice = z.strictObject({ providerId: id, model });
const route = z.array(choice).max(6);
type Routes = Record<Task, z.infer<typeof route>>;
const revision = z.int().nonnegative();

export const saveAiProvider = z.strictObject({
  revision,
  id: id.optional(),
  kind: provider,
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  models: z.array(model).max(40),
  apiKey: z
    .string()
    .trim()
    .min(5)
    .max(2048)
    .regex(/^[\x21-\x7e]+$/)
    .nullable()
    .optional(),
});
export const saveAiRouting = z.strictObject({
  revision,
  enabled: z.boolean(),
  dailyLimit: z.int().min(1).max(5000),
  routes: z.strictObject({
    staff_help: route,
    void_request: route,
    executive_request: route,
    payments: route,
  }),
});
export const checkAiProvider = choice;
export const discoverAiModels = z.strictObject({ providerId: id });
export const aiActivityFilters = z.strictObject({
  days: z.enum(['1', '7', '30']).default('7').transform(Number),
  providerId: id.optional(),
  source: z.enum(['all', 'staff', 'check']).default('all'),
});

type Candidate = z.infer<typeof choice>;
type Filters = z.infer<typeof aiActivityFilters>;
type Connection = {
  id: string;
  kind: Provider;
  name: string;
  enabled: boolean;
  models: string[];
  key?: string;
  checkedSince?: string;
};
type Config = { enabled: boolean; dailyLimit: number; providers: Connection[]; routes: Routes };
type Stored = { revision: number; config: Config };
type Tx = Prisma.TransactionClient;
type Outcome = ProviderFailure['code'] | 'healthy' | 'credential_unavailable';
type Activity = {
  providerId: string;
  providerName: string;
  model: string;
  task: Task | 'check';
  outcome: Outcome;
  latencyMs: number;
  occurredAt: Date;
};
type Legacy = {
  revision: number;
  settings: { providerEnabled: boolean; provider: Provider; model: string; dailyLimit: number };
  credentials: Partial<Record<Provider, string>>;
};

function existingRoutes(candidate?: Candidate): Routes {
  return Object.fromEntries(tasks.map((task) => [task, candidate ? [candidate] : []])) as Routes;
}

function helpTask(topic?: string): Task {
  if (topic === 'void') return 'void_request';
  if (topic === 'executive') return 'executive_request';
  if (topic === 'payment') return 'payments';
  return 'staff_help';
}

function endpointAvailable(kind: Provider) {
  try {
    providerEndpoint(kind);
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class StaffAiService {
  private readonly logger = new Logger(StaffAiService.name);

  constructor(
    private readonly db: PrismaClient,
    private readonly vault: ReportCrypto,
  ) {}

  private async read(property: string, tx: Tx = this.db): Promise<Stored> {
    const [saved] = await tx.$queryRaw<Stored[]>`
      SELECT revision, config FROM staff_ai_configuration WHERE property_id=${property}
    `;
    if (saved) return saved;

    const [legacy] = await tx.$queryRaw<Legacy[]>`
      SELECT revision, settings, credentials FROM staff_support_settings WHERE property_id=${property}
    `;
    const settings = legacy?.settings;
    const selected = settings?.model
      ? { providerId: 'legacy-' + settings.provider, model: settings.model }
      : undefined;
    const connections = provider.options
      .filter((kind) => legacy?.credentials[kind] || (selected && kind === settings?.provider))
      .map((kind): Connection => ({
        id: 'legacy-' + kind,
        kind,
        name: kind,
        enabled: Boolean(legacy?.credentials[kind]),
        models: settings?.provider === kind && settings.model ? [settings.model] : [],
        key: legacy?.credentials[kind],
      }));
    return {
      // A change from the previous settings screen invalidates an unsaved first edit.
      revision: legacy?.revision ?? 0,
      config: {
        enabled: settings?.providerEnabled ?? false,
        dailyLimit: settings?.dailyLimit ?? 100,
        providers: connections,
        routes: existingRoutes(selected),
      },
    };
  }

  private view({ revision, config }: Stored) {
    return {
      revision,
      ...config,
      compatibleAvailable: endpointAvailable('compatible'),
      providers: config.providers.map(({ key, ...connection }) => ({
        ...connection,
        hasKey: !!key,
        endpointAvailable: endpointAvailable(connection.kind),
      })),
    };
  }

  async settings(property: string) {
    return this.view(await this.read(property));
  }

  private aad(property: string, connection: Pick<Connection, 'id' | 'kind'>) {
    return connection.id.startsWith('legacy-')
      ? 'staff-support:' + property + ':' + connection.kind
      : 'staff-ai:' + property + ':' + connection.id + ':' + connection.kind;
  }

  private change(
    property: string,
    actor: StaffUserData | null,
    revision: number,
    action: string,
    update: (config: Config) => Config,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${property} FOR UPDATE`;
      const before = await this.read(property, tx);
      if (before.revision !== revision)
        throw new ConflictException(
          'Reload AI settings before saving. They changed in another session.',
        );
      const after = { revision: revision + 1, config: update(before.config) };
      await tx.$executeRaw`
        INSERT INTO staff_ai_configuration (property_id, revision, config)
        VALUES (${property}, ${after.revision}, ${JSON.stringify(after.config)}::jsonb)
        ON CONFLICT (property_id) DO UPDATE SET revision=EXCLUDED.revision, config=EXCLUDED.config
      `;
      await tx.auditLog.create({
        data: {
          propertyId: property,
          actorId: actor?.id ?? 'system',
          actorType: actor ? 'staff' : 'system',
          action,
          targetType: 'property',
          targetId: property,
          before: this.view(before),
          after: this.view(after),
        },
      });
      return this.view(after);
    });
  }

  private async fetchCatalogue(property: string, connection: Connection) {
    if (!connection.key || !supportsModelCatalogue(connection.kind))
      throw new BadRequestException('Save a compatible provider key before loading its models.');
    try {
      return await selectableModels(
        connection.kind,
        this.vault.decrypt(connection.key, this.aad(property, connection)),
      );
    } catch {
      throw new BadRequestException(
        'Could not load the model catalogue. Check the saved key and its model-list access.',
      );
    }
  }

  async modelCatalogue(property: string, providerId: string) {
    const { config } = await this.read(property);
    const connection = config.providers.find((item) => item.id === providerId);
    if (!connection) throw new NotFoundException('Provider connection was not found.');
    return { models: await this.fetchCatalogue(property, connection) };
  }

  async refreshCatalogues(property: string) {
    const before = await this.read(property);
    const connections = before.config.providers.filter(
      (item) => item.key && supportsModelCatalogue(item.kind),
    );
    const catalogues = new Map(
      await Promise.all(
        connections.map(
          async (item) => [item.id, await this.fetchCatalogue(property, item)] as const,
        ),
      ),
    );
    if (
      !connections.some((item) =>
        catalogues.get(item.id)?.some((model) => !item.models.includes(model)),
      )
    )
      return this.view(before);
    return this.change(
      property,
      null,
      before.revision,
      'staff_ai.catalogue_refreshed',
      (config) => ({
        ...config,
        providers: config.providers.map((item) =>
          catalogues.has(item.id)
            ? {
                ...item,
                models: [...new Set([...item.models, ...catalogues.get(item.id)!])].slice(0, 40),
              }
            : item,
        ),
      }),
    );
  }

  saveProvider(property: string, actor: StaffUserData, input: z.infer<typeof saveAiProvider>) {
    return this.change(property, actor, input.revision, 'staff_ai.provider', (config) => {
      const previous = config.providers.find((item) => item.id === input.id);
      if (input.id && !previous) throw new NotFoundException('Provider connection was not found.');
      if (previous && previous.kind !== input.kind)
        throw new BadRequestException('Create a separate connection for a different provider.');
      if (!previous && config.providers.length >= 30)
        throw new BadRequestException('This property already has 30 provider connections.');
      if (
        config.providers.some(
          (item) => item.id !== input.id && item.name.toLowerCase() === input.name.toLowerCase(),
        )
      )
        throw new BadRequestException('Choose a unique name for this connection.');

      const connection: Connection = {
        id: previous?.id ?? randomUUID(),
        kind: input.kind,
        name: input.name,
        enabled: input.enabled,
        models: [...new Set(input.models)],
        checkedSince:
          input.apiKey === undefined ? previous?.checkedSince : new Date().toISOString(),
      };
      connection.key =
        input.apiKey === undefined
          ? previous?.key
          : input.apiKey === null
            ? undefined
            : this.vault.encrypt(input.apiKey, this.aad(property, connection));
      if (
        connection.enabled &&
        (!connection.key || !connection.models.length || !endpointAvailable(connection.kind))
      )
        throw new BadRequestException(
          'Add an API key, a model and a working server endpoint before enabling this connection.',
        );

      for (const entries of Object.values(config.routes)) {
        if (
          entries.some(
            (entry) =>
              entry.providerId === connection.id && !connection.models.includes(entry.model),
          )
        )
          throw new BadRequestException(
            'Remove this model from its routes before removing it from the connection.',
          );
      }

      return {
        ...config,
        providers: previous
          ? config.providers.map((item) => (item.id === previous.id ? connection : item))
          : [...config.providers, connection],
      };
    });
  }

  saveRouting(property: string, actor: StaffUserData, input: z.infer<typeof saveAiRouting>) {
    return this.change(property, actor, input.revision, 'staff_ai.routing', (config) => {
      for (const entries of Object.values(input.routes)) {
        const seen = new Set<string>();
        for (const entry of entries) {
          const connection = config.providers.find((item) => item.id === entry.providerId);
          if (!connection?.models.includes(entry.model))
            throw new BadRequestException('Choose models from the saved provider connections.');
          const key = entry.providerId + '/' + entry.model;
          if (seen.has(key))
            throw new BadRequestException(
              'A model may appear only once per route on the same connection.',
            );
          seen.add(key);
        }
      }
      return {
        ...config,
        enabled: input.enabled,
        dailyLimit: input.dailyLimit,
        routes: input.routes,
      };
    });
  }

  private async reserve(property: string, limit: number) {
    const quota = await this.db.$queryRaw<{ calls: number }[]>`
      INSERT INTO staff_support_ai_budget (property_id, day, calls)
      VALUES (${property}, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT (property_id, day) DO UPDATE SET calls=staff_support_ai_budget.calls+1
      WHERE staff_support_ai_budget.calls < ${limit} RETURNING calls
    `;
    return quota.length > 0;
  }

  private async attempt(
    property: string,
    connection: Connection,
    model: string,
    task: Activity['task'],
    terms: string[],
    timeout: number,
    routeSignal?: AbortSignal,
  ) {
    const start = performance.now();
    let answer: (typeof guide)[number] | undefined;
    let outcome: Outcome = 'credential_unavailable';
    let diagnostic: ProviderFailure['diagnostic'];
    try {
      const key = this.vault.decrypt(connection.key!, this.aad(property, connection));
      try {
        answer = await classify(connection.kind, model, key, terms, fetch, timeout, routeSignal);
        outcome = 'healthy';
      } catch (error) {
        if (error instanceof ProviderFailure) {
          outcome = error.code;
          diagnostic = error.diagnostic;
        } else {
          outcome = 'unavailable';
        }
      }
    } catch {
      // Keep the original error out of telemetry to avoid exposing credentials.
    }
    const record = {
      providerId: connection.id,
      providerName: connection.name,
      model,
      task,
      outcome,
      latencyMs: Math.round(performance.now() - start),
    };
    if (outcome !== 'healthy') {
      this.logger.warn({
        event: 'staff_support_ai_attempt_failed',
        provider: connection.kind,
        model,
        task,
        outcome,
        latencyMs: record.latencyMs,
        ...diagnostic,
      });
    }
    const [saved] = await this.db.$queryRaw<{ occurredAt: Date }[]>`
      INSERT INTO staff_ai_activity (property_id, provider_id, provider_name, model, task, outcome, latency_ms)
      VALUES (${property}, ${record.providerId}, ${record.providerName}, ${model}, ${task}, ${outcome}, ${record.latencyMs})
      RETURNING created_at AS "occurredAt"
    `.catch(() => {
      this.logger.warn('Unable to record a staff AI model attempt.');
      return [];
    });
    return {
      answer,
      record: { ...record, occurredAt: saved?.occurredAt ?? new Date() },
    };
  }

  async answer(
    property: string,
    topic: string | undefined,
    terms: string[],
    routeSignal?: AbortSignal,
  ) {
    if (!terms.length || routeSignal?.aborted) return;
    const { config } = await this.read(property);
    if (!config.enabled) return;
    const task = helpTask(topic);
    const deadline = performance.now() + 10500;
    for (const entry of config.routes[task]) {
      const connection = config.providers.find((item) => item.id === entry.providerId);
      if (!connection?.enabled || !connection.key || !endpointAvailable(connection.kind)) continue;
      if (
        routeSignal?.aborted ||
        deadline - performance.now() < 500 ||
        !(await this.reserve(property, config.dailyLimit))
      )
        break;
      if (routeSignal?.aborted) break;
      const timeout = Math.max(1, Math.min(5500, Math.round(deadline - performance.now())));
      const { answer } = await this.attempt(
        property,
        connection,
        entry.model,
        task,
        terms,
        timeout,
        routeSignal,
      );
      if (answer) return answer;
    }
  }

  async directorBrief(property: string, metrics: Record<string, number | null>) {
    const { config } = await this.read(property);
    if (!config.enabled) return;
    const stop = Date.now() + 12000;
    for (const candidate of config.routes.payments) {
      const connection = config.providers.find((row) => row.id === candidate.providerId);
      if (!connection?.enabled || !connection.key || !endpointAvailable(connection.kind)) continue;
      if (Date.now() + 500 > stop || !(await this.reserve(property, config.dailyLimit))) break;
      const start = Date.now();
      let outcome: Outcome = 'unavailable';
      try {
        const key = this.vault.decrypt(connection.key, this.aad(property, connection));
        const { responseText, capped } = await modelText(
          connection.kind,
          candidate.model,
          key,
          'Summarise hotel performance in two or three short plain sentences for a director. Identify the largest deviation and suggest one operational check. Values are percentages. Null means unknown. Never invent figures, causes or names. Never imply misconduct or recommend financial transactions. No links.',
          JSON.stringify(metrics),
          350,
          Math.min(6000, stop - start),
        );
        if (
          capped ||
          !responseText.trim() ||
          responseText.length > 1600 ||
          /https?:|www[.]/i.test(responseText)
        ) {
          outcome = 'invalid_response';
          continue;
        }
        outcome = 'healthy';
        return responseText.trim();
      } catch (e) {
        if (e instanceof ProviderFailure) outcome = e.code;
      } finally {
        await this.db
          .$executeRaw`insert into staff_ai_activity(property_id,provider_id,provider_name,model,task,outcome,latency_ms) values(${property},${connection.id},${connection.name},${candidate.model},'payments',${outcome},${Date.now() - start})`.catch(
          () => this.logger.warn('Director AI activity unavailable.'),
        );
      }
    }
  }

  async check(property: string, input: Candidate) {
    const { config } = await this.read(property);
    const connection = config.providers.find((item) => item.id === input.providerId);
    if (!connection) throw new NotFoundException('Provider connection was not found.');
    if (
      !connection.key ||
      !connection.models.includes(input.model) ||
      !endpointAvailable(connection.kind)
    )
      throw new BadRequestException(
        'Save an API key and choose a configured model before checking this connection.',
      );
    if (!(await this.reserve(property, config.dailyLimit)))
      throw new HttpException(
        'The daily AI call limit has been reached. It resets at midnight UTC.',
        429,
      );
    const { record } = await this.attempt(
      property,
      connection,
      input.model,
      'check',
      ['receipt', 'printer'],
      5500,
    );
    return record;
  }

  async activity(property: string, filters: Filters) {
    const columns = Prisma.sql`provider_id AS "providerId", provider_name AS "providerName", model, task,
      outcome, latency_ms AS "latencyMs", created_at AS "occurredAt"`;
    const [current, recent, latest, usage] = await Promise.all([
      this.settings(property),
      this.db.$queryRaw<Activity[]>`
        SELECT ${columns} FROM staff_ai_activity
        WHERE property_id=${property} AND created_at >= CURRENT_TIMESTAMP - make_interval(days => ${filters.days}::int)
        ${filters.providerId ? Prisma.sql`AND provider_id=${filters.providerId}` : Prisma.empty}
        ${
          filters.source === 'check'
            ? Prisma.sql`AND task='check'`
            : filters.source === 'staff'
              ? Prisma.sql`AND task<>'check'`
              : Prisma.empty
        }
        ORDER BY created_at DESC, id DESC LIMIT 100
      `,
      this.db.$queryRaw<
        {
          providerId: string;
          last: Activity;
          calls: number;
          failures: number;
          averageLatency: number | null;
        }[]
      >`
        WITH scoped AS (
          SELECT * FROM staff_ai_activity
          WHERE property_id=${property} AND created_at >= CURRENT_TIMESTAMP - make_interval(days => ${filters.days}::int)
        ), rollup AS (
          SELECT provider_id, COUNT(*)::int AS calls,
            (COUNT(*) FILTER (WHERE outcome <> 'healthy'))::int AS failures,
            ROUND(AVG(latency_ms))::int AS "averageLatency"
          FROM scoped GROUP BY provider_id
        ), last_seen AS (
          SELECT DISTINCT ON (provider_id) ${columns}
          FROM staff_ai_activity WHERE property_id=${property}
          ORDER BY provider_id, created_at DESC, id DESC
        )
        SELECT s."providerId", to_jsonb(s) AS last, COALESCE(r.calls, 0) AS calls,
          COALESCE(r.failures, 0) AS failures, r."averageLatency"
        FROM last_seen s LEFT JOIN rollup r ON r.provider_id=s."providerId"
      `,
      this.db.$queryRaw<{ calls: number }[]>`
        SELECT calls FROM staff_support_ai_budget WHERE property_id=${property} AND day=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
      `,
    ]);
    const health = latest.map(({ providerId, last, ...metrics }) => {
      const connection = current.providers.find((item) => item.id === providerId);
      const outdated =
        !connection?.models.includes(last.model) ||
        (connection.checkedSince && new Date(last.occurredAt) < new Date(connection.checkedSince));
      return { providerId, ...metrics, last: outdated ? null : last };
    });
    return {
      recent,
      latest: health,
      callsToday: usage[0]?.calls ?? 0,
      dailyLimit: current.dailyLimit,
    };
  }
}
