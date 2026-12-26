import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { APP_CONFIG, type AppConfig } from './platform/config/app-config.js';
import { ApiExceptionFilter } from './platform/http/api-exception.filter.js';
import { requestContext } from './platform/http/request-context.js';
import { validationException } from './platform/http/validation-exception.js';

/** Konfigurasi yang harus sama di server, test, dan generator OpenAPI. */
export function configureApp(app: INestApplication): void {
  const { trustProxy, organizationId } = app.get<AppConfig>(APP_CONFIG);
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(requestContext(organizationId));
  // Hasil hitung opname bisa berisi seribu baris; bawaan Express hanya 100 kB.
  (app as NestExpressApplication).useBodyParser('json', { limit: '500kb' });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationException,
    }),
  );
  app.enableShutdownHooks();
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('MBMS API').setVersion('1').build();
  return SwaggerModule.createDocument(app, config);
}
