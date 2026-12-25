import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AccessService } from '../access/access.service.js';
import type { CourseAccess } from '../access/course-access.entity.js';
import { Course } from '../courses/course.entity.js';
import { Payment } from '../payments/payment.entity.js';
import { ProviderClient } from '../payments/provider-client.js';
import { Order } from './order.entity.js';
import { readTimeline, type TimelineEntry } from './order-timeline.js';

export interface OrderDetails {
  order: Order;
  payments: Payment[];
  access: CourseAccess | null;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly access: AccessService,
    private readonly provider: ProviderClient,
    private readonly database: DataSource,
  ) {}

  async create(
    customerId: string,
    courseId: string,
    demoSessionId: string | null = null,
  ): Promise<OrderDetails> {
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
        demoSessionId,
      }),
    );
    // The order is already saved, and no transaction is open during this call.
    // On failure the order stays PENDING: the provider may have accepted it.
    await this.registerWithProvider(order);
    return { order, payments: [], access: null };
  }

  async timeline(id: string): Promise<TimelineEntry[]> {
    const { order } = await this.get(id);
    return readTimeline(this.database, order);
  }

  async retryProvider(id: string): Promise<OrderDetails> {
    const details = await this.get(id);
    const { order } = details;
    if (order.providerOrderId === null) {
      if (order.state !== 'PENDING') {
        throw new ConflictException(`Order is ${order.state}`);
      }
      if (!(await this.registerWithProvider(order))) {
        throw new ServiceUnavailableException('Payment provider unavailable');
      }
    }
    return details;
  }

  /**
   * Our order id is the reference, so the provider returns the same provider
   * order however many times this runs.
   */
  private async registerWithProvider(order: Order): Promise<boolean> {
    let providerOrderId: string;
    try {
      providerOrderId = await this.provider.createOrder({
        reference: order.id,
        amountMinor: order.amountMinor,
        currency: order.currency,
      });
    } catch (error) {
      this.logger.warn(`Order ${order.id}: provider call: ${String(error)}`);
      return false;
    }
    await this.orders.update(
      { id: order.id, providerOrderId: IsNull() },
      { providerOrderId },
    );
    order.providerOrderId = providerOrderId;
    return true;
  }

  async get(id: string): Promise<OrderDetails> {
    const order = await this.orders.findOneBy({ id });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    const [payments, access] = await Promise.all([
      this.payments.find({ where: { orderId: id }, order: { id: 'ASC' } }),
      this.access.findForOrder(id),
    ]);
    return { order, payments, access };
  }
}
