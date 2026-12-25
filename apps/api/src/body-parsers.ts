import type { IncomingMessage } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Webhook bodies stay as raw bytes, so the signature is checked before
 * anything parses them. Create the app with `bodyParser: false`, otherwise
 * NestJS parses JSON first.
 */
export function configureBodyParsers(app: NestExpressApplication): void {
  app.useBodyParser('raw', { type: isWebhook, limit: '100kb' });
  app.useBodyParser('json', {
    type: (req: IncomingMessage) => !isWebhook(req) && isJson(req),
  });
}

function isWebhook(req: IncomingMessage): boolean {
  return (req.url ?? '').toLowerCase().startsWith('/v1/webhooks/');
}

function isJson(req: IncomingMessage): boolean {
  return (req.headers['content-type'] ?? '').startsWith('application/json');
}
