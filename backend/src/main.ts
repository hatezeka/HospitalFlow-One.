import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { AppConfig } from './config/app-config.js';
import {
  configureHttpApplication,
  HospitalHttpAdapter,
  httpApplicationOptions,
} from './http/http-application.js';

const app = await NestFactory.create<NestExpressApplication>(
  AppModule,
  new HospitalHttpAdapter(),
  httpApplicationOptions,
);
configureHttpApplication(app);
app.enableShutdownHooks();
await app.listen(app.get(AppConfig).settings.port);
