import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe.js';
import type { DemoSession } from './demo.entities.js';
import {
  CurrentSession,
  DemoEnabledGuard,
  DemoSessionGuard,
} from './demo.guard.js';
import { DemoService } from './demo.service.js';
import { DemoSessions } from './demo-sessions.js';
import { type Scenario, scenarios } from './scenarios.js';

const purchaseSchema = z.strictObject({ scenario: z.enum(scenarios) });

@Controller('v1/demo')
@UseGuards(DemoEnabledGuard)
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly sessions: DemoSessions,
  ) {}

  @Post('sessions')
  async start() {
    const { token, expiresAt } = await this.sessions.start();
    return { token, expiresAt: expiresAt.toISOString() };
  }

  @Get('state')
  @UseGuards(DemoSessionGuard)
  state(@CurrentSession() session: DemoSession) {
    return this.demo.state(session);
  }

  @Post('purchases')
  @UseGuards(DemoSessionGuard)
  async purchase(
    @CurrentSession() session: DemoSession,
    @Body(new ZodBodyPipe(purchaseSchema)) body: { scenario: Scenario },
  ) {
    return { orderId: await this.demo.purchase(session, body.scenario) };
  }

  @Post('checks')
  @HttpCode(202)
  @UseGuards(DemoSessionGuard)
  async check(@CurrentSession() session: DemoSession) {
    return { runId: await this.demo.startCheck(session) };
  }

  @Get('orders/:id/timeline')
  @UseGuards(DemoSessionGuard)
  async timeline(
    @CurrentSession() session: DemoSession,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return { timeline: await this.demo.timeline(session, id) };
  }
}
