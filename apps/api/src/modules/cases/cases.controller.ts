import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../common/admin.guard.js';
import { ZodBodyPipe } from '../../common/zod-body.pipe.js';
import { ProviderUnavailableError } from '../payments/provider-client.js';
import { RepairService } from '../repair/repair.service.js';
import type { MismatchCase } from './case.entity.js';
import { CasesService } from './cases.service.js';

const listSchema = z.strictObject({
  state: z
    .enum(['OPEN', 'IN_REVIEW', 'REPAIRED', 'VERIFIED', 'CLOSED'])
    .optional(),
});
type ListQuery = z.output<typeof listSchema>;

const repairSchema = z.strictObject({
  dryRun: z.enum(['true', 'false']).default('false'),
});
type RepairQuery = z.output<typeof repairSchema>;

const closeSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
});
type CloseBody = z.output<typeof closeSchema>;

@Controller('v1/cases')
@UseGuards(AdminGuard)
export class CasesController {
  constructor(
    private readonly cases: CasesService,
    private readonly repairs: RepairService,
  ) {}

  @Get()
  async list(@Query(new ZodBodyPipe(listSchema)) query: ListQuery) {
    return { cases: (await this.cases.list(query.state)).map(toResponse) };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const { found, timeline } = await this.cases.get(id);
    return { ...toResponse(found), evidence: found.evidence, timeline };
  }

  @Post(':id/repair')
  @HttpCode(200)
  async repair(
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBodyPipe(repairSchema)) query: RepairQuery,
  ) {
    const dryRun = query.dryRun === 'true';
    try {
      const outcome = await this.repairs.repair(id, 'admin', dryRun);
      return { dryRun, ...outcome };
    } catch (error) {
      if (error instanceof ProviderUnavailableError) {
        throw new ServiceUnavailableException('Payment provider unavailable');
      }
      throw error;
    }
  }

  @Post(':id/close')
  @HttpCode(200)
  async close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBodyPipe(closeSchema)) body: CloseBody,
  ) {
    await this.cases.close(id, 'admin', body.reason);
    return this.get(id);
  }
}

function toResponse(found: MismatchCase) {
  return {
    id: found.id,
    code: found.mismatchCode,
    state: found.state,
    orderId: found.orderId,
    paymentId: found.paymentId,
    reviewReason: found.reviewReason,
    firstSeenAt: found.firstSeenAt.toISOString(),
    lastSeenAt: found.lastSeenAt.toISOString(),
  };
}
