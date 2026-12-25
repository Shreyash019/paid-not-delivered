import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe.js';
import { OrdersService, type OrderDetails } from './orders.service.js';

// Strict: a request that sends its own amount is refused, not ignored.
const createOrderSchema = z.strictObject({
  customerId: z.uuid(),
  courseId: z.uuid(),
});
type CreateOrder = z.infer<typeof createOrderSchema>;

@Controller('v1/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  async create(@Body(new ZodBodyPipe(createOrderSchema)) body: CreateOrder) {
    return toResponse(await this.orders.create(body.customerId, body.courseId));
  }

  /** For an order whose provider call failed or timed out. Safe to repeat. */
  @Post(':id/retry-provider')
  @HttpCode(200)
  async retryProvider(@Param('id', ParseUUIDPipe) id: string) {
    return toResponse(await this.orders.retryProvider(id));
  }

  @Get(':id/timeline')
  async timeline(@Param('id', ParseUUIDPipe) id: string) {
    return { timeline: await this.orders.timeline(id) };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toResponse(await this.orders.get(id));
  }
}

function toResponse({ order, payments, access }: OrderDetails) {
  return {
    id: order.id,
    customerId: order.customerId,
    courseId: order.courseId,
    amountMinor: order.amountMinor,
    currency: order.currency,
    state: order.state,
    // null means the customer can't pay yet: call retry-provider.
    providerOrderId: order.providerOrderId,
    createdAt: order.createdAt.toISOString(),
    payments: payments.map((payment) => ({
      id: payment.id,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      state: payment.state,
    })),
    access: access && {
      state: access.state,
      grantedAt: access.grantedAt.toISOString(),
    },
  };
}
