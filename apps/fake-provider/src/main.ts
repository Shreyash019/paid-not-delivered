import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadEnv } from './env.js';

const env = loadEnv();
const app = await NestFactory.create(AppModule.forRoot(env));
app.enableShutdownHooks();
await app.listen(env.FAKE_PROVIDER_PORT);
new Logger('Main').log(`Fake provider: port ${env.FAKE_PROVIDER_PORT}`);
