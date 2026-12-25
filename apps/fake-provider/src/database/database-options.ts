import type { DataSourceOptions } from 'typeorm';
import {
  ProviderOrder,
  ProviderPayment,
  WebhookEvent,
} from '../payments/entities.js';
import { FakeProvider1766710000000 } from './migrations/1766710000000-fake-provider.js';

export function databaseOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [ProviderOrder, ProviderPayment, WebhookEvent],
    migrations: [FakeProvider1766710000000],
    synchronize: false,
    migrationsRun: false,
    installExtensions: false,
    extra: { connectionTimeoutMillis: 3000 },
  };
}
