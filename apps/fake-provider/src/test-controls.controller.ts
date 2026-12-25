import { Body, Controller, Delete, Post, Put, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from './common/api-key.guard.js';
import { ZodBodyPipe } from './common/zod-body.pipe.js';
import { Outage, type OutageMode, outageSchema } from './outage/outage.js';
import {
  PaymentsService,
  toPaymentResponse,
} from './payments/payments.service.js';
import {
  type DeleteOrders,
  deleteOrdersSchema,
  type Pay,
  paySchema,
} from './payments/schemas.js';

/** Only a fake provider has these: act as the customer, and cause failures. */
@Controller('test')
@UseGuards(ApiKeyGuard)
export class TestControlsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly outage: Outage,
  ) {}

  @Post('payments')
  async pay(@Body(new ZodBodyPipe(paySchema)) body: Pay) {
    return toPaymentResponse(await this.payments.pay(body));
  }

  @Delete('orders')
  async deleteOrders(
    @Body(new ZodBodyPipe(deleteOrdersSchema)) body: DeleteOrders,
  ) {
    return { deleted: await this.payments.deleteOrders(body.references) };
  }

  @Put('outage')
  setOutage(@Body(new ZodBodyPipe(outageSchema)) body: { mode: OutageMode }) {
    this.outage.mode = body.mode;
    return body;
  }
}
