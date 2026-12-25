import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe.js';
import { OrdersService, type OrderWithAccess } from './orders.service.js';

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

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toResponse(await this.orders.get(id));
  }
}

function toResponse({ order, access }: OrderWithAccess) {
  return {
    id: order.id,
    customerId: order.customerId,
    courseId: order.courseId,
    amountMinor: order.amountMinor,
    currency: order.currency,
    state: order.state,
    createdAt: order.createdAt.toISOString(),
    access: access && {
      state: access.state,
      grantedAt: access.grantedAt.toISOString(),
    },
  };
}
