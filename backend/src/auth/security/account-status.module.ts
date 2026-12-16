import { Global, Module } from '@nestjs/common';
import { AccountStatusService } from './account-status.service';

/**
 * Global so that every `@UseGuards(JwtAuthGuard)` can resolve the guard's
 * dependency from whichever module declares the controller.
 */
@Global()
@Module({
  providers: [AccountStatusService],
  exports: [AccountStatusService],
})
export class AccountStatusModule {}
