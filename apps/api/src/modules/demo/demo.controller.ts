import {
  Body,
  Controller,
  Get,
  Headers,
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
import { DemoLimits } from './demo-limits.js';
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
    private readonly limits: DemoLimits,
  ) {}

  /**
   * The demo page's server sends the visitor's address. That is only worth
   * trusting while this API can't be reached from the internet.
   */
  @Post('sessions')
  async start(@Headers('x-demo-client-ip') ip: string | undefined) {
    await this.limits.startSession(ip);
    const { token, expiresAt } = await this.sessions.start();
    return { token, expiresAt: expiresAt.toISOString() };
  }

  @Get('state')
  @UseGuards(DemoSessionGuard)
  async state(@CurrentSession() session: DemoSession) {
    await this.limits.read(session.id);
    return this.demo.state(session);
  }

  @Post('purchases')
  @UseGuards(DemoSessionGuard)
  async purchase(
    @CurrentSession() session: DemoSession,
    @Body(new ZodBodyPipe(purchaseSchema)) body: { scenario: Scenario },
  ) {
    await this.limits.purchase(session.id);
    return { orderId: await this.demo.purchase(session, body.scenario) };
  }

  @Post('checks')
  @HttpCode(202)
  @UseGuards(DemoSessionGuard)
  async check(@CurrentSession() session: DemoSession) {
    await this.limits.check(session.id);
    return { runId: await this.demo.startCheck(session) };
  }

  @Get('orders/:id/timeline')
  @UseGuards(DemoSessionGuard)
  async timeline(
    @CurrentSession() session: DemoSession,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.limits.read(session.id);
    return { timeline: await this.demo.timeline(session, id) };
  }
}
