import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer, type Visitor } from './server.ts';

const { photos, newVisitor } = startServer('photos');

const file = (start: string) => Buffer.from(`${start} and so on`, 'latin1');
const png = file('\x89PNG\r\n\x1a\n');
const jpeg = file('\xff\xd8\xff\xe0');
const webp = file('RIFF\x0a\x00\x00\x00WEBP');

async function newProduct(username: string) {
  const seller = newVisitor();
  await seller.signUp(username);
  const product = { sku: 'RING-1', name: 'Silver ring', price: '49.90' };
  const { status, body } = await seller.send('POST', '/api/products', product);
  assert.equal(status, 201);
  return { seller, path: `/api/products/${body.id}`, saved: photos.file(`products/${body.id}`) };
}

const upload = (seller: Visitor, path: string, photo: Buffer, type = 'image/png') =>
  seller.send('PUT', `${path}/photo`, photo, { 'Content-Type': type });

test('saves, shows and replaces a photo', async () => {
  const { seller, path } = await newProduct('ann');
  assert.equal((await seller.send('GET', `${path}/photo`)).status, 404);

  // The server looks at the file, so it does not matter that the type is always image/png here
  for (const [photo, type] of [
    [png, 'image/png'],
    [jpeg, 'image/jpeg'],
    [webp, 'image/webp'],
  ] as const) {
    const { status, body } = await upload(seller, path, photo);
    assert.equal(status, 200, type);
    assert.equal(body.photo, `${path}/photo`);

    const shown = await newVisitor().send('GET', body.photo);
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get('Content-Type'), type);
    assert.equal(shown.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(shown.body, photo);
  }
});

test('sends a photo again only if it is a new one', async () => {
  const { seller, path } = await newProduct('cache');
  await upload(seller, path, png);
  const { headers } = await seller.send('GET', `${path}/photo`);
  assert.equal(headers.get('Cache-Control'), 'no-cache');

  // Like a browser. Without Cache-Control, fetch asks for the whole photo each time.
  const ifNew = { 'If-None-Match': headers.get('ETag') ?? '', 'Cache-Control': 'max-age=0' };
  assert.equal((await seller.send('GET', `${path}/photo`, undefined, ifNew)).status, 304);
  await upload(seller, path, jpeg);
  assert.equal((await seller.send('GET', `${path}/photo`, undefined, ifNew)).status, 200);
});

test('refuses files that are not photos', async () => {
  const { seller, path, saved } = await newProduct('careless');
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  for (const [photo, type] of [
    [svg, 'image/svg+xml'],
    [svg, 'image/png'],
    [file('GIF89a'), 'image/gif'],
    [Buffer.alloc(0), 'image/png'],
    [png, 'text/html'],
  ] as const) {
    assert.equal((await upload(seller, path, photo, type)).status, 415, type);
  }
  const large = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await upload(seller, path, large)).status, 413);

  assert.deepEqual(await saved.exists(), [false]);
  assert.equal((await seller.send('GET', path)).body.photo, null);
});

test('deletes the photo with its product', async () => {
  const { seller, path, saved } = await newProduct('tidy');
  await upload(seller, path, png);
  assert.deepEqual(await saved.exists(), [true]);
  assert.equal((await seller.send('DELETE', path)).status, 204);
  assert.deepEqual(await saved.exists(), [false]);
});
