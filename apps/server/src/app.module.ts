import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { BoardModule } from './board.module.js';
import { HealthController } from './interface/http/health.controller.js';

@Module({
  imports: [CqrsModule.forRoot(), BoardModule],
  controllers: [HealthController],
})
export class AppModule {}
