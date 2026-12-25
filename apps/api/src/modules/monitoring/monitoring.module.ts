import { type DynamicModule, Module } from '@nestjs/common';
import { MonitoringController } from './monitoring.controller.js';
import { MonitoringService } from './monitoring.service.js';

/** Shows whether the system still does its work. It only reads. */
@Module({})
export class MonitoringModule {
  static forRoot(webhooks: DynamicModule): DynamicModule {
    return {
      module: MonitoringModule,
      imports: [webhooks],
      controllers: [MonitoringController],
      providers: [MonitoringService],
    };
  }
}
