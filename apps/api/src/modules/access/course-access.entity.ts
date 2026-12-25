import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type AccessSource = 'PURCHASE' | 'FREE' | 'GIFT' | 'ADMIN';
export type AccessState = 'ACTIVE' | 'REVOKED';

@Entity('course_access')
export class CourseAccess {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'customer_id' })
  customerId: string;

  @Column('uuid', { name: 'course_id' })
  courseId: string;

  /** Set only for PURCHASE access. */
  @Column('uuid', { name: 'order_id', nullable: true })
  orderId: string | null;

  @Column('text')
  source: AccessSource;

  @Column('text', { default: 'ACTIVE' })
  state: AccessState;

  @Column('timestamptz', { name: 'granted_at', default: () => 'now()' })
  grantedAt: Date;
}
