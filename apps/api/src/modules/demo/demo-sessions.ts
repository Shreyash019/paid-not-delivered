import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { DemoSession } from './demo.entities.js';

const LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_PURCHASES = 20;

@Injectable()
export class DemoSessions {
  constructor(
    @InjectRepository(DemoSession)
    private readonly sessions: Repository<DemoSession>,
  ) {}

  async start(): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + LIFETIME_MS);
    await this.sessions.insert({ tokenHash: hash(token), expiresAt });
    return { token, expiresAt };
  }

  find(token: string): Promise<DemoSession | null> {
    return this.sessions.findOneBy({
      tokenHash: hash(token),
      expiresAt: MoreThan(new Date()),
    });
  }

  /** One statement, so quick double clicks can't pass the limit. */
  async takePurchase(id: string): Promise<boolean> {
    const result = await this.sessions
      .createQueryBuilder()
      .update()
      .set({ purchaseCount: () => 'purchase_count + 1' })
      .where('id = :id AND purchase_count < :max', { id, max: MAX_PURCHASES })
      .execute();
    return result.affected === 1;
  }
}

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
