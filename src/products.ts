import type { Bucket } from '@google-cloud/storage';
import express, { type RequestHandler } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { onDuplicate, type Product } from './database.ts';
import { HttpError } from './http-error.ts';
import { photoType } from './photos.ts';
import { requireLogin } from './users.ts';

const PAGE = 20;
const PRODUCTS_PER_USER = 100;

const Id = z.coerce.number().int().positive();

export const NewProduct = z.strictObject({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  price: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Write the price as a text like "12.50"'),
});

export const ProductChanges = NewProduct.partial().refine(
  (changes) => Object.keys(changes).length > 0,
  'Send at least one field',
);

const toJson = ({ id, sku, name, price, photo_type, seller }: Product & { seller: string }) => ({
  id,
  sku,
  name,
  price,
  seller,
  photo: photo_type && `/api/products/${id}/photo`,
});

export function products(db: Knex, photos: Bucket) {
  const router = express.Router();
  const login = requireLogin(db);
  const skuTaken = onDuplicate('You already have a product with this SKU');
  const photoOf = (id: number) => photos.file(`products/${id}`);

  const productsWithSeller = () =>
    db('products')
      .join('users', 'users.id', 'products.user_id')
      .select('products.*', 'users.username as seller');

  async function find(id: number) {
    const product = await productsWithSeller().where('products.id', id).first();
    if (!product) {
      throw new HttpError(404, 'There is no such product');
    }
    return product;
  }

  /** Goes on only if the product belongs to the user who is logged in */
  const ownProduct: RequestHandler = async (request, response, next) => {
    const id = Id.parse(request.params.id);
    const own = await db('products').where({ id, user_id: response.locals.user.id }).first('id');
    if (!own) {
      throw new HttpError(404, 'You have no such product');
    }
    next();
  };

  router.get('/', async (request, response) => {
    const { before } = z.object({ before: Id.optional() }).parse(request.query);
    const found = await productsWithSeller()
      .modify((query) => before && query.where('products.id', '<', before))
      .orderBy('products.id', 'desc')
      .limit(PAGE + 1);
    const page = found.slice(0, PAGE);
    response.json({
      products: page.map(toJson),
      next: found.length > PAGE ? `/api/products?before=${page.at(-1)?.id}` : null,
    });
  });

  router.post('/', login, async (request, response) => {
    const product = NewProduct.parse(request.body);
    const user_id = response.locals.user.id;
    const [saved] = await db('products').where({ user_id }).count({ count: '*' });
    if (Number(saved?.count) >= PRODUCTS_PER_USER) {
      throw new HttpError(409, `You already have ${PRODUCTS_PER_USER} products`);
    }
    const [id] = (await db('products')
      .insert({ ...product, user_id })
      .catch(skuTaken)) as [number];
    response.status(201).json(toJson(await find(id)));
  });

  router.get('/:id', async (request, response) => {
    response.json(toJson(await find(Id.parse(request.params.id))));
  });

  router.patch('/:id', login, ownProduct, async (request, response) => {
    const id = Id.parse(request.params.id);
    const changes = ProductChanges.parse(request.body);
    await db('products').where({ id }).update(changes).catch(skuTaken);
    response.json(toJson(await find(id)));
  });

  router.delete('/:id', login, ownProduct, async (request, response) => {
    const id = Id.parse(request.params.id);
    // The photo goes first. If that fails, the product is still there to try again.
    await photoOf(id).delete({ ignoreNotFound: true });
    await db('products').where({ id }).delete();
    response.status(204).end();
  });

  router.get('/:id/photo', async (request, response) => {
    const { id, photo_type } = await find(Id.parse(request.params.id));
    if (!photo_type) {
      throw new HttpError(404, 'This product has no photo');
    }
    const [photo] = await photoOf(id).download();
    // The browser asks each time if there is a new photo
    response.set('Cache-Control', 'no-cache').type(photo_type).send(photo);
  });

  const readPhoto = express.raw({ type: 'image/*', limit: '5mb' });
  router.put('/:id/photo', login, ownProduct, readPhoto, async (request, response) => {
    const id = Id.parse(request.params.id);
    const photo_type = Buffer.isBuffer(request.body) ? photoType(request.body) : null;
    if (!photo_type) {
      throw new HttpError(415, 'Please send a JPEG, PNG or WebP image');
    }
    await photoOf(id).save(request.body, { contentType: photo_type, resumable: false });
    await db('products').where({ id }).update({ photo_type });
    response.json(toJson(await find(id)));
  });

  return router;
}
