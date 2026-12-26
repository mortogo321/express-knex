import { createHash, randomBytes } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Knex } from 'knex';
import { z } from 'zod';
import { onDuplicate } from './database.ts';
import { HttpError } from './http-error.ts';
import { hashPassword, isPassword } from './passwords.ts';

const WEEK = 7 * 24 * 60 * 60 * 1000;

export const Credentials = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{3,30}$/, 'Use 3 to 30 letters, digits, "-" and "_"'),
  password: z.string().min(8).max(200),
});

declare global {
  namespace Express {
    interface Locals {
      /** Set by requireLogin */
      user: { id: number; username: string; session: string };
    }
  }
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function requireLogin(db: Knex): RequestHandler {
  return async (request, response, next) => {
    const token = /^Bearer ([\w-]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const user =
      token &&
      (await db('sessions')
        .join('users', 'users.id', 'sessions.user_id')
        .where('sessions.id', hash(token))
        .where('sessions.expires_at', '>', new Date())
        .first('users.id', 'users.username', 'sessions.id as session'));
    if (!user) {
      throw new HttpError(401, 'Please log in');
    }
    response.locals.user = user;
    next();
  };
}

export function users(db: Knex) {
  const router = express.Router();
  const login = requireLogin(db);

  const limitTries = rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, _response, next) =>
      next(new HttpError(429, 'Too many tries. Please wait a minute.')),
  });

  async function startSession(userId: number) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    await db('sessions').where('expires_at', '<', new Date(now)).delete();
    await db('sessions').insert({
      id: hash(token),
      user_id: userId,
      expires_at: new Date(now + WEEK),
    });
    return token;
  }

  router.post('/users', limitTries, async (request, response) => {
    const { username, password } = Credentials.parse(request.body);
    const [id] = (await db('users')
      .insert({ username, password_hash: await hashPassword(password) })
      .catch(onDuplicate('This username is taken'))) as [number];
    response.status(201).json({ username, token: await startSession(id) });
  });

  router.post('/session', limitTries, async (request, response) => {
    const { username, password } = Credentials.parse(request.body);
    const user = await db('users').where({ username }).first();
    if (!user || !(await isPassword(password, user.password_hash))) {
      throw new HttpError(401, 'The username or the password is wrong');
    }
    response.json({ username, token: await startSession(user.id) });
  });

  router.get('/session', login, (_request, response) => {
    response.json({ username: response.locals.user.username });
  });

  router.delete('/session', login, async (_request, response) => {
    await db('sessions').where({ id: response.locals.user.session }).delete();
    response.status(204).end();
  });

  return router;
}
