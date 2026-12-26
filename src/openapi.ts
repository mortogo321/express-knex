import { z } from 'zod';
import { NewProduct, ProductChanges } from './products.ts';
import { Credentials } from './users.ts';

// The same rules that check the requests also describe them here
const json = (schema: z.ZodType) => ({
  requestBody: {
    required: true,
    content: { 'application/json': { schema: z.toJSONSchema(schema, { io: 'input' }) } },
  },
});

const endpoint = (tag: string) => (status: number, summary: string) => ({
  tags: [tag],
  summary,
  responses: { [status]: { description: 'It worked' }, default: { description: 'An error' } },
});
const user = endpoint('Users');
const product = endpoint('Products');

const login = { security: [{ token: [] }] };
const id = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
const before = { name: 'before', in: 'query', schema: { type: 'integer' } };
const photo = { schema: { type: 'string', format: 'binary' } };

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Express Knex',
    version: '2.0.0',
    description: 'To log in, put the token from `/api/users` or `/api/session` into **Authorize**.',
  },
  components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/api/users': {
      post: { ...user(201, 'Creates a user, and logs in'), ...json(Credentials) },
    },
    '/api/session': {
      post: { ...user(200, 'Logs in'), ...json(Credentials) },
      get: { ...user(200, 'Shows who is logged in'), ...login },
      delete: { ...user(204, 'Logs out'), ...login },
    },
    '/api/products': {
      get: { ...product(200, 'Lists 20 products, the newest first'), parameters: [before] },
      post: { ...product(201, 'Adds a product'), ...login, ...json(NewProduct) },
    },
    '/api/products/{id}': {
      parameters: [id],
      get: product(200, 'Shows a product'),
      patch: { ...product(200, 'Changes your product'), ...login, ...json(ProductChanges) },
      delete: { ...product(204, 'Deletes your product and its photo'), ...login },
    },
    '/api/products/{id}/photo': {
      parameters: [id],
      get: product(200, 'Shows the photo'),
      put: {
        ...product(200, 'Saves a photo of your product, or replaces it'),
        ...login,
        requestBody: {
          required: true,
          content: { 'image/jpeg': photo, 'image/png': photo, 'image/webp': photo },
        },
      },
    },
  },
};
