import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersModule } from '../orders/orders.module.js';
import { ReconciliationModule } from '../reconciliation/reconciliation.module.js';
import { DemoController } from './demo.controller.js';
import { DemoCustomer } from './demo-customer.js';
import { DemoSession } from './demo.entities.js';
import { DemoLimits } from './demo-limits.js';
import { DemoService } from './demo.service.js';
import { DemoSessions } from './demo-sessions.js';

@Module({})
export class DemoModule {
  static forRoot(redis: DynamicModule): DynamicModule {
    return {
      module: DemoModule,
      imports: [
        redis,
        TypeOrmModule.forFeature([DemoSession]),
        OrdersModule,
        ReconciliationModule,
      ],
      controllers: [DemoController],
      providers: [DemoService, DemoSessions, DemoCustomer, DemoLimits],
    };
  }
}
