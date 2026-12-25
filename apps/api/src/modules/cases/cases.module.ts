import { Module } from '@nestjs/common';
import { RepairService } from '../repair/repair.service.js';
import { CasesController } from './cases.controller.js';
import { CasesService } from './cases.service.js';

@Module({
  controllers: [CasesController],
  providers: [CasesService, RepairService],
})
export class CasesModule {}
