import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { minorUnits } from '../../database/minor-units.js';

@Entity('courses')
export class Course {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  title: string;

  @Column('bigint', { name: 'price_minor', transformer: minorUnits })
  priceMinor: number;

  @Column('char', { length: 3 })
  currency: string;
}
