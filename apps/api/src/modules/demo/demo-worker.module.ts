import { Module } from '@nestjs/common';
import { DemoCleanup } from './demo-cleanup.js';

/** Deletes old demo sessions. Used by the worker process. */
@Module({ providers: [DemoCleanup] })
export class DemoWorkerModule {}
