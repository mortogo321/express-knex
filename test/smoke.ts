/** Uses the running API like a visitor does: make smoke */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const SITE = `http://localhost:${process.env.PORT || 3000}`;

// One pixel
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let token = '';

async function send(method: string, path: string, body?: object) {
  return fetch(new URL(path, SITE), {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': body === PNG ? 'image/png' : 'application/json' }),
    },
    body: body === PNG ? new Uint8Array(PNG) : body && JSON.stringify(body),
  });
}

async function open(method: string, path: string, body?: object) {
  const response = await send(method, path, body);
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${response.statusText}`);
  return response;
}

const ask = async <T>(method: string, path: string, body?: object) =>
  (await (await open(method, path, body)).json()) as T;

const page = await open('GET', '/');
const files = [...(await page.text()).matchAll(/(?:src|href)="(\.?[\w./-]+\.(?:js|css))"/g)];
assert.ok(files.length > 2, 'The documentation has no scripts');
for (const [, file = ''] of [...files, ['', 'openapi.json']]) {
  await open('GET', new URL(file, page.url).pathname);
}

const user = { username: `smoke-${randomUUID().slice(0, 8)}`, password: randomUUID() };
token = (await ask<{ token: string }>('POST', '/api/users', user)).token;
await open('DELETE', '/api/session');
assert.equal((await send('GET', '/api/session')).status, 401);
token = (await ask<{ token: string }>('POST', '/api/session', user)).token;

const product = { sku: 'SMOKE-1', name: 'Silver ring', price: '49.90' };
const { id } = await ask<{ id: number }>('POST', '/api/products', product);
const path = `/api/products/${id}`;
const { photo } = await ask<{ photo: string }>('PUT', `${path}/photo`, PNG);
assert.deepEqual(Buffer.from(await (await open('GET', photo)).arrayBuffer()), PNG);

const saved = { id, ...product, seller: user.username, photo };
const { products } = await ask<{ products: object[] }>('GET', '/api/products');
assert.deepEqual(products[0], saved);
await open('DELETE', path);
assert.equal((await send('GET', path)).status, 404);
await open('DELETE', '/api/session');

console.log(`Everything works. The user ${user.username} has added and deleted a product.`);
