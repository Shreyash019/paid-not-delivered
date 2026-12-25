import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { AdminGuard } from '../../common/admin.guard.js';
import { ZodBodyPipe } from '../../common/zod-body.pipe.js';
import { ReconciliationRun } from './run.entity.js';
import { RunStarter } from './run-starter.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Without a window, the run covers the last 24 hours. */
const startRunSchema = z
  .strictObject({
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  })
  .default({})
  .transform(({ from, to }) => {
    const end = to === undefined ? new Date() : new Date(to);
    const start =
      from === undefined ? new Date(end.getTime() - DAY_MS) : new Date(from);
    return { start, end };
  })
  .refine(({ start, end }) => start < end, {
    message: '"from" must be before "to"',
  });

@Controller('v1/reconciliation/runs')
@UseGuards(AdminGuard)
export class RunsController {
  constructor(
    @InjectRepository(ReconciliationRun)
    private readonly runs: Repository<ReconciliationRun>,
    private readonly starter: RunStarter,
  ) {}

  @Post()
  @HttpCode(202)
  async start(
    @Body(new ZodBodyPipe(startRunSchema)) window: { start: Date; end: Date },
  ) {
    const run = await this.starter.start({
      windowStart: window.start,
      windowEnd: window.end,
    });
    return toResponse(run);
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const run = await this.runs.findOneBy({ id });
    if (!run) {
      throw new NotFoundException('Run not found');
    }
    return toResponse(run);
  }
}

function toResponse(run: ReconciliationRun) {
  return {
    id: run.id,
    state: run.state,
    windowStart: run.windowStart.toISOString(),
    windowEnd: run.windowEnd.toISOString(),
    recordsChecked: run.recordsChecked,
    casesOpened: run.casesOpened,
    error: run.error,
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}
