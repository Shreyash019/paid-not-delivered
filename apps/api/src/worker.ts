import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from './config/env.js';
import { WorkerModule } from './worker.module.js';

const app = await NestFactory.createApplicationContext(
  WorkerModule.forRoot(loadEnv()),
);
app.enableShutdownHooks();
new Logger('Worker').log('Worker is running');
