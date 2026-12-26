import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer, type Visitor } from './server.ts';

const { db, newVisitor } = startServer('products');
const ring = { sku: 'RING-1', name: 'Silver ring', price: '49.90' };

async function newSeller(username: string) {
  const seller = newVisitor();
  assert.equal((await seller.signUp(username)).status, 201);
  return seller;
}

async function add(seller: Visitor, product: object = ring) {
  const { status, body } = await seller.send('POST', '/api/products', product);
  assert.equal(status, 201);
  return body;
}

test('adds, shows, changes and deletes a product', async () => {
  const ann = await newSeller('ann');
  const added = await add(ann);
  assert.deepEqual(added, { id: added.id, ...ring, seller: 'ann', photo: null });
  const path = `/api/products/${added.id}`;
  // Nobody needs a login to look at the products
  assert.deepEqual((await newVisitor().send('GET', path)).body, added);

  const changes = { name: 'Gold ring', price: '199' };
  const changed = { ...added, name: 'Gold ring', price: '199.00' };
  assert.deepEqual((await ann.send('PATCH', path, changes)).body, changed);
  assert.deepEqual((await ann.send('GET', path)).body, changed);

  assert.equal((await ann.send('DELETE', path)).status, 204);
  for (const [method, body] of [['GET'], ['PATCH', ring], ['DELETE']] as const) {
    assert.equal((await ann.send(method, path, body)).status, 404, method);
  }
});

test('lists 20 products per page, the newest first', async () => {
  const eve = await newSeller('eve');
  const ids: number[] = [];
  for (let i = 0; i < 45; i++) {
    ids.unshift((await add(eve, { ...ring, sku: `PAGE-${i}` })).id);
  }

  const pages: number[][] = [];
  // Other tests in this file add products, too, so this starts after the newest one of here
  let next: string | null = `/api/products?before=${(ids[0] ?? 0) + 1}`;
  while (next && pages.length < 3) {
    const { body } = await newVisitor().send('GET', next);
    pages.push(body.products.map(({ id }: { id: number }) => id));
    next = body.next;
  }
  assert.deepEqual(
    pages.map((page) => page.length),
    [20, 20, pages[2]?.length],
  );
  assert.deepEqual(pages.flat().slice(0, 45), ids);

  assert.equal((await eve.send('GET', '/api/products?before=1')).body.next, null);
  assert.equal((await eve.send('GET', '/api/products?before=x')).status, 422);
});

test('lets only the seller change a product', async () => {
  const [owner, bob] = [await newSeller('owner'), await newSeller('bob')];
  const { id } = await add(owner);
  const path = `/api/products/${id}`;
  for (const [method, address, body] of [
    ['PATCH', path, { price: '0' }],
    ['DELETE', path],
    ['PUT', `${path}/photo`],
  ] as const) {
    assert.equal((await bob.send(method, address, body)).status, 404, method);
    assert.equal((await newVisitor().send(method, address, body)).status, 401, method);
  }
  assert.equal((await owner.send('GET', path)).body.price, ring.price);
});

test('refuses products that are not valid', async () => {
  const careless = await newSeller('careless');
  const { id } = await add(careless);
  for (const wrong of [
    { sku: ' ' },
    { sku: 'a'.repeat(41) },
    { name: '' },
    { name: 'a'.repeat(201) },
    { name: { toString: 1 } },
    { price: 12.5 },
    { price: '-1' },
    { price: '1.999' },
    { price: '1e5' },
    { price: '123456789' },
    { id: 1 },
    { user_id: 1 },
    { photo_type: 'text/html' },
  ]) {
    const message = JSON.stringify(wrong).slice(0, 80);
    const all = { ...ring, sku: 'NEW', ...wrong };
    assert.equal((await careless.send('POST', '/api/products', all)).status, 422, message);
    assert.equal((await careless.send('PATCH', `/api/products/${id}`, wrong)).status, 422, message);
  }
  const { body } = await careless.send('POST', '/api/products', { sku: 'NEW', name: 'No price' });
  assert.deepEqual(
    body.details.map(({ field }: { field: string }) => field),
    ['price'],
  );
  assert.equal((await careless.send('PATCH', `/api/products/${id}`, {})).status, 422);
  assert.equal((await careless.send('GET', '/api/products/first')).status, 422);
});

test('keeps every cent', async () => {
  const { id, price } = await add(await newSeller('rich'), { ...ring, price: '99999999.99' });
  assert.equal(price, '99999999.99');
  const [saved] = await db('products').where({ id }).select('price');
  assert.equal(saved?.price, '99999999.99');
});

test('uses each SKU once per seller', async () => {
  const [first, second] = [await newSeller('first'), await newSeller('second')];
  await add(first);
  await add(second);
  const other = await add(first, { ...ring, sku: 'RING-2' });
  for (const [method, path, body] of [
    ['POST', '/api/products', ring],
    ['PATCH', `/api/products/${other.id}`, { sku: ring.sku }],
  ] as const) {
    const answer = await first.send(method, path, body);
    assert.equal(answer.status, 409, method);
    assert.deepEqual(answer.body, { error: 'You already have a product with this SKU' });
  }
});

test('allows 100 products for each seller', async () => {
  const max = await newSeller('max');
  const user = await db('users').where({ username: 'max' }).first();
  assert(user);
  await db('products').insert(
    Array.from({ length: 99 }, (_, i) => ({ ...ring, sku: `MAX-${i}`, user_id: user.id })),
  );
  await add(max);
  assert.equal((await max.send('POST', '/api/products', { ...ring, sku: 'NEW' })).status, 409);
});
