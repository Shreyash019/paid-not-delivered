import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../../common/admin.guard.js';
import { withTimeLimit } from '../../common/time-limit.js';
import { MonitoringService } from './monitoring.service.js';

@Controller()
export class MonitoringController {
  private readonly logger = new Logger(MonitoringController.name);

  constructor(private readonly monitoring: MonitoringService) {}

  @Get('v1/monitoring')
  @UseGuards(AdminGuard)
  numbers() {
    return this.monitoring.numbers();
  }

  /**
   * 503 when comparisons have stopped. A silent checker looks the same as a
   * healthy system, so this must be asked, not only logged.
   */
  @Get('health/comparison')
  async comparison(): Promise<{ comparison: 'on time' }> {
    let isLate: boolean;
    try {
      ({ isLate } = await withTimeLimit(this.monitoring.comparison(), 2000));
    } catch (error) {
      this.logger.warn(`Can't read the last comparison: ${String(error)}`);
      throw new ServiceUnavailableException({ comparison: 'unknown' });
    }
    if (isLate) {
      throw new ServiceUnavailableException({ comparison: 'late' });
    }
    return { comparison: 'on time' };
  }
}
