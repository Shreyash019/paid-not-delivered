import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessService } from './access.service.js';
import { CourseAccess } from './course-access.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([CourseAccess])],
  providers: [AccessService],
  exports: [AccessService],
})
export class AccessModule {}
