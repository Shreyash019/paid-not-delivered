import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureBodyParsers } from './body-parsers.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = await NestFactory.create<NestExpressApplication>(
  AppModule.forRoot(env),
  { bodyParser: false },
);
configureBodyParsers(app);
app.enableShutdownHooks();
await app.listen(env.API_PORT);
new Logger('Main').log(`API is listening on port ${env.API_PORT}`);
