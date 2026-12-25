import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = await NestFactory.create(AppModule.forRoot(env));
app.enableShutdownHooks();
await app.listen(env.API_PORT);
new Logger('Main').log(`API is listening on port ${env.API_PORT}`);
