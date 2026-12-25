import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CourseAccess } from './course-access.entity.js';

/** Reads access only. Paid access is given by fulfilment and nowhere else. */
@Injectable()
export class AccessService {
  constructor(
    @InjectRepository(CourseAccess)
    private readonly access: Repository<CourseAccess>,
  ) {}

  hasActiveAccess(customerId: string, courseId: string): Promise<boolean> {
    return this.access.existsBy({ customerId, courseId, state: 'ACTIVE' });
  }

  findForOrder(orderId: string): Promise<CourseAccess | null> {
    return this.access.findOneBy({ orderId });
  }
}
