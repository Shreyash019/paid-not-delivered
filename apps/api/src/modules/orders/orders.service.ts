import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccessService } from '../access/access.service.js';
import type { CourseAccess } from '../access/course-access.entity.js';
import { Course } from '../courses/course.entity.js';
import { Order } from './order.entity.js';

export interface OrderWithAccess {
  order: Order;
  access: CourseAccess | null;
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly access: AccessService,
  ) {}

  async create(customerId: string, courseId: string): Promise<OrderWithAccess> {
    const course = await this.courses.findOneBy({ id: courseId });
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (await this.access.hasActiveAccess(customerId, courseId)) {
      throw new ConflictException('Customer already has access to this course');
    }
    const order = await this.orders.save(
      this.orders.create({
        customerId,
        courseId,
        amountMinor: course.priceMinor,
        currency: course.currency,
        state: 'PENDING',
      }),
    );
    return { order, access: null };
  }

  async get(id: string): Promise<OrderWithAccess> {
    const order = await this.orders.findOneBy({ id });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return { order, access: await this.access.findForOrder(id) };
  }
}
