import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { webhookSchema } from './payload.js';
import { hasValidSignature, SIGNATURE_HEADER } from './signature.js';
import { WebhooksService } from './webhooks.service.js';

export const WEBHOOK_SECRET = Symbol('WEBHOOK_SECRET');

@Controller('v1/webhooks')
export class WebhooksController {
  constructor(
    private readonly webhooks: WebhooksService,
    @Inject(WEBHOOK_SECRET) private readonly secret: string,
  ) {}

  @Post(':provider')
  @HttpCode(200)
  async receive(
    @Param('provider') provider: string,
    @Headers(SIGNATURE_HEADER) signature: string | undefined,
    @Req() request: { body?: unknown },
  ) {
    if (provider !== 'fake') {
      throw new NotFoundException('Unknown provider');
    }
    // configureBodyParsers leaves webhook bodies as raw bytes. If that ever
    // breaks, refuse everything rather than trust a parsed body.
    const { body } = request;
    if (
      !Buffer.isBuffer(body) ||
      !hasValidSignature(body, signature, this.secret)
    ) {
      throw new UnauthorizedException('Invalid signature');
    }

    const message = webhookSchema.safeParse(parseJson(body));
    if (!message.success) {
      throw new BadRequestException('Unexpected webhook body');
    }
    await this.webhooks.receive(provider, message.data);
    return { received: true };
  }
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}
