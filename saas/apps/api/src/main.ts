import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';
import { AppModule } from './app.module';
import { getConfig } from './config';

async function bootstrap(): Promise<void> {
  const config = getConfig();
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: ['error', 'warn', 'log'],
  });
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  const express = app.getHttpAdapter().getInstance() as Express;
  express.disable('x-powered-by');
  express.set('trust proxy', 1);
  app.enableShutdownHooks();
  await app.listen(config.API_PORT, '0.0.0.0');
  Logger.log(`API escuchando en http://0.0.0.0:${config.API_PORT}/api/v1`, 'Bootstrap');
}

bootstrap().catch((err: unknown) => {
  // No imprimir variables de entorno ni tokens.
  console.error('No se pudo iniciar la API:', err instanceof Error ? err.message : err);
  process.exit(1);
});
