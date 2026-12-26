import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Bucket } from '@google-cloud/storage';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import type { Knex } from 'knex';
import { ZodError } from 'zod';
import { HttpError } from './http-error.ts';
import { openapi } from './openapi.ts';
import { products } from './products.ts';
import { users } from './users.ts';

const swaggerUi = dirname(fileURLToPath(import.meta.resolve('swagger-ui-dist/package.json')));

const showError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
  } else if (error instanceof ZodError) {
    const details = error.issues.map(({ path, message }) => ({ field: path.join('.'), message }));
    response.status(422).json({ error: 'A value is missing or not valid', details });
  } else if (error.expose || error instanceof URIError) {
    response.status(error.status).json({ error: error.message });
  } else {
    console.error(error);
    response.status(500).json({ error: 'Something went wrong' });
  }
};

export function createApp(db: Knex, photos: Bucket, trustProxy = '') {
  const app = express();
  if (trustProxy) {
    app.set('trust proxy', trustProxy);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        // For the page with the documentation: it shows photos, and also works without HTTPS
        directives: { imgSrc: ["'self'", 'data:', 'blob:'], upgradeInsecureRequests: null },
      },
    }),
  );
  app.use(express.json());

  app.get('/health', async (_request, response) => {
    await db.raw('select 1');
    response.json({ status: 'ok' });
  });

  app.use('/api', users(db));
  app.use('/api/products', products(db, photos));

  app.get('/', (_request, response) => response.redirect('/api-docs/'));
  app.get('/api-docs/openapi.json', (_request, response) => {
    response.json(openapi);
  });
  app.get('/api-docs/swagger-initializer.js', (_request, response) => {
    response.type('js').send("SwaggerUIBundle({ url: 'openapi.json', dom_id: '#swagger-ui' });\n");
  });
  app.use('/api-docs', express.static(swaggerUi));

  app.use(() => {
    throw new HttpError(404, 'There is nothing at this address');
  });
  app.use(showError);

  return app;
}
