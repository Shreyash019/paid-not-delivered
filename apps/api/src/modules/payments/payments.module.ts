import { type DynamicModule, Module } from '@nestjs/common';
import { ProviderClient } from './provider-client.js';

@Module({})
export class PaymentsModule {
  static forRoot(providerUrl: string, apiKey: string): DynamicModule {
    return {
      module: PaymentsModule,
      // Global, so the provider settings are passed in only once.
      global: true,
      providers: [
        {
          provide: ProviderClient,
          useFactory: () => new ProviderClient(providerUrl, apiKey),
        },
      ],
      exports: [ProviderClient],
    };
  }
}
