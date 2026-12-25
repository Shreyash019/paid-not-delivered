import { createHmac } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-provider-signature';

/** HMAC-SHA256, in hex, of the exact body text that is sent. */
export function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}
