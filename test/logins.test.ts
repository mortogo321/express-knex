import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from './server.ts';

const { db, newVisitor } = startServer('logins');
const password = 'correct horse';

test('signs up, logs out, and logs in again', async () => {
  const ann = newVisitor();
  const { status, body } = await ann.signUp('Ann');
  assert.equal(status, 201);
  assert.deepEqual(body, { username: 'ann', token: ann.token });
  assert.deepEqual((await ann.send('GET', '/api/session')).body, { username: 'ann' });

  assert.equal((await ann.send('DELETE', '/api/session')).status, 204);
  assert.equal((await ann.send('GET', '/api/session')).status, 401);

  const login = await ann.send('POST', '/api/session', { username: ' ANN ', password });
  assert.equal(login.status, 200);
  assert.equal(login.body.username, 'ann');
  assert.notEqual(login.body.token, ann.token);
  ann.token = login.body.token;
  assert.equal((await ann.send('GET', '/api/session')).status, 200);
});

test('logs out one session, and keeps the others', async () => {
  const [phone, laptop] = [newVisitor(), newVisitor()];
  await phone.signUp('two-sessions');
  const login = { username: 'two-sessions', password };
  laptop.token = (await laptop.send('POST', '/api/session', login)).body.token;

  await phone.send('DELETE', '/api/session');
  assert.equal((await phone.send('GET', '/api/session')).status, 401);
  assert.equal((await laptop.send('GET', '/api/session')).status, 200);
});

test('saves nothing that is enough to log in', async () => {
  const thief = newVisitor();
  await thief.signUp('secret');
  const user = await db('users').where({ username: 'secret' }).first();
  assert.match(user?.password_hash ?? '', /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

  const session = await db('sessions').where({ user_id: user?.id }).first();
  thief.token = session?.id ?? '';
  assert.match(thief.token, /^[0-9a-f]{64}$/);
  assert.equal((await thief.send('GET', '/api/session')).status, 401);
});

test('gives each username to one user only', async () => {
  const names = ['twice', 'Twice', 'TWICE', 'tWice'];
  const answers = await Promise.all(names.map((name) => newVisitor().signUp(name)));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409, 409, 409]);
});

test('refuses names and passwords that are not allowed', async () => {
  const visitor = newVisitor();
  for (const [username, password] of [
    ['al', 'correct horse'],
    ['two words', 'correct horse'],
    ['a'.repeat(31), 'correct horse'],
    ['short', '1234567'],
    ['long', 'a'.repeat(201)],
  ] as const) {
    assert.equal((await visitor.signUp(username, password)).status, 422, username);
  }
  // Objects could change the meaning of a query
  const attack = { username: { username: 1 }, password };
  const { status, body } = await visitor.send('POST', '/api/session', attack);
  assert.equal(status, 422);
  assert.equal(body.details[0].field, 'username');
  assert.equal((await visitor.send('POST', '/api/session')).status, 422);
});

test('does not tell if the username or the password is wrong', async () => {
  const visitor = newVisitor();
  await visitor.signUp('exists');
  const login = (username: string) =>
    visitor.send('POST', '/api/session', { username, password: 'wrong password' });
  const [known, unknown] = [await login('exists'), await login('missing')];
  assert.equal(known.status, 401);
  assert.deepEqual(known.body, unknown.body);
});

test('ends a session after 7 days, and deletes it at the next login', async () => {
  const late = newVisitor();
  await late.signUp('late');
  const sessions = () =>
    db('sessions')
      .join('users', 'users.id', 'sessions.user_id')
      .where({ username: 'late' })
      .select('sessions.*');
  const [session] = await sessions();
  assert(session);
  const days = (session.expires_at.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  assert(days > 6.99 && days < 7.01, `${days} days`);

  await db('sessions')
    .where({ id: session.id })
    .update({ expires_at: new Date(Date.now() - 2000) });
  assert.equal((await late.send('GET', '/api/session')).status, 401);

  await late.send('POST', '/api/session', { username: 'late', password });
  const ids = (await sessions()).map(({ id }) => id);
  assert.equal(ids.length, 1);
  assert(!ids.includes(session.id));
});

test('allows 10 tries per minute from one address', async () => {
  const visitor = newVisitor();
  const user = { username: 'limit', password: 'wrong password' };
  for (let i = 0; i < 10; i++) {
    assert.equal((await visitor.send('POST', '/api/session', user)).status, 401);
  }
  for (const path of ['/api/session', '/api/users']) {
    const { status, body, headers } = await visitor.send('POST', path, user);
    assert.equal(status, 429);
    assert.deepEqual(body, { error: 'Too many tries. Please wait a minute.' });
    assert(Number(headers.get('Retry-After')) <= 60);
  }
  assert.equal((await newVisitor().send('POST', '/api/session', user)).status, 401);
});
