import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { TrialService } from './trial.service';

@Module({
  imports: [EmailModule],
  providers: [TrialService],
  exports: [TrialService],
})
export class TrialsModule {}
