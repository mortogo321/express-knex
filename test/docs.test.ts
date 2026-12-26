import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from './server.ts';

const { newVisitor } = startServer('docs');

test('describes endpoints that exist, and says which ones need a login', async () => {
  const visitor = newVisitor();
  const { body } = await visitor.send('GET', '/api-docs/openapi.json');
  let endpoints = 0;
  for (const [path, operations] of Object.entries<object>(body.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      if (method !== 'parameters') {
        const address = path.replace('{id}', '1');
        const answer = await visitor.send(method.toUpperCase(), address);
        assert.equal(answer.status === 401, 'security' in operation, `${method} ${path}`);
        assert.notEqual(answer.body.error, 'There is nothing at this address', `${method} ${path}`);
        endpoints++;
      }
    }
  }
  assert.equal(endpoints, 11);
});

test('shows the documentation without scripts from other websites', async () => {
  const visitor = newVisitor();
  assert.equal((await visitor.send('GET', '/')).headers.get('Location'), '/api-docs/');
  const page = await visitor.send('GET', '/api-docs/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('Content-Security-Policy') ?? '', /script-src 'self';/);

  const scripts = [...page.body.toString().matchAll(/<script src="([^"]+)"/g)].map(
    ([, src]) => src,
  );
  assert(scripts.length > 0);
  for (const script of scripts) {
    const { status, headers } = await visitor.send('GET', `/api-docs/${script}`);
    assert.equal(status, 200, script);
    assert.match(headers.get('Content-Type') ?? '', /javascript/, script);
  }
  const start = await visitor.send('GET', '/api-docs/swagger-initializer.js');
  assert.match(start.body.toString(), /url: 'openapi\.json'/);
});

test('explains what is wrong with a request', async () => {
  const visitor = newVisitor();
  const nothing = await visitor.send('GET', '/api/nothing');
  assert.equal(nothing.status, 404);
  assert.deepEqual(nothing.body, { error: 'There is nothing at this address' });

  assert.equal((await visitor.send('GET', '/api/products/%ff')).status, 400);
  const json = { 'Content-Type': 'application/json' };
  const broken = await visitor.send('POST', '/api/session', Buffer.from('{"username'), json);
  assert.equal(broken.status, 400);
  assert.match(broken.body.error, /JSON/);
});

test('does not let other websites use the API', async () => {
  const origin = { Origin: 'https://example.com' };
  for (const method of ['GET', 'OPTIONS']) {
    const { headers } = await newVisitor().send(method, '/api/products', undefined, origin);
    assert.equal(headers.get('Access-Control-Allow-Origin'), null, method);
    assert.equal(headers.get('X-Powered-By'), null);
  }
});

test('shows that the server and the database are running', async () => {
  const { status, body } = await newVisitor().send('GET', '/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok' });
});
