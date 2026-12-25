import { type DynamicModule, Module } from '@nestjs/common';
import type { Env } from './env.js';

/** Injection token for the settings. */
export const ENV = Symbol('ENV');

@Module({})
export class SettingsModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: SettingsModule,
      global: true,
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
