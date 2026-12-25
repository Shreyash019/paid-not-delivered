import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiKeyGuard } from './common/api-key.guard.js';
import { ZodBodyPipe } from './common/zod-body.pipe.js';
import { OutageInterceptor } from './outage/outage.js';
import {
  PaymentsService,
  toPaymentResponse,
} from './payments/payments.service.js';
import {
  type CreateOrder,
  createOrderSchema,
  type ListPayments,
  listPaymentsSchema,
} from './payments/schemas.js';

/** What a real payment provider would offer. The outage switch breaks this. */
@Controller('v1')
@UseGuards(ApiKeyGuard)
@UseInterceptors(OutageInterceptor)
export class ProviderController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('orders')
  async createOrder(
    @Body(new ZodBodyPipe(createOrderSchema)) body: CreateOrder,
  ) {
    const { id, reference, amountMinor, currency } =
      await this.payments.createOrder(body);
    return { id, reference, amountMinor, currency };
  }

  @Get('orders/:id/payments')
  async listForOrder(@Param('id', ParseUUIDPipe) id: string) {
    const payments = await this.payments.listForOrder(id);
    return { payments: payments.map(toPaymentResponse) };
  }

  @Get('payments')
  async list(@Query(new ZodBodyPipe(listPaymentsSchema)) query: ListPayments) {
    const { payments, nextAfter } = await this.payments.list(query);
    return { payments: payments.map(toPaymentResponse), nextAfter };
  }
}
