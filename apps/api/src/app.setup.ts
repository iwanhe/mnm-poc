import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { APP_CONFIG, type AppConfig } from './platform/config/app-config.js';
import { requestContext } from './platform/http/request-context.js';

/** Konfigurasi yang harus sama di server, test, dan generator OpenAPI. */
export function configureApp(app: INestApplication): void {
  const { trustProxy, organizationId } = app.get<AppConfig>(APP_CONFIG);
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(requestContext(organizationId));
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.enableShutdownHooks();
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('MBMS API').setVersion('1').build();
  return SwaggerModule.createDocument(app, config);
}
