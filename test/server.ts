import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before } from 'node:test';
import { createApp } from '../src/app.ts';
import { connect } from '../src/database.ts';
import { openBucket } from '../src/photos.ts';

// Always the ones of Docker Compose, never those in the settings, because the tests empty them
const MYSQL = 'mysql://root@localhost:3306';
const STORAGE = 'http://localhost:4443';

/** Starts the server with an empty database. The test files run at the same time, so each has its own. */
export function startServer(name: string) {
  const database = `shop_test_${name}`;
  const db = connect(`${MYSQL}/${database}`);
  const photos = openBucket({ firebaseKey: '', photoBucket: database, storageUrl: STORAGE });
  const server = createServer(createApp(db, photos, 'loopback'));

  before(async () => {
    const mysql = connect(MYSQL);
    await mysql.raw('create database if not exists ??', [database]);
    await mysql.destroy();
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();

    const [exists] = await photos.exists();
    if (!exists) {
      await photos.create();
    }
    await once(server.listen(0, '127.0.0.1'), 'listening');
  });

  after(async () => {
    server.close();
    await db.destroy();
  });

  return { db, photos, newVisitor: () => new Visitor(server) };
}

let visitors = 0;

/** Somebody who uses the API. Each has their own address, because the server limits the logins. */
export class Visitor {
  token = '';
  readonly #address = `192.0.2.${++visitors}`;
  readonly #server: Server;

  constructor(server: Server) {
    this.#server = server;
  }

  /** Sends a file as it is, and everything else as JSON */
  async send(method: string, path: string, body?: object, headers?: Record<string, string>) {
    const { port } = this.#server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        'X-Forwarded-For': this.#address,
        ...(this.token && { Authorization: `Bearer ${this.token}` }),
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: Buffer.isBuffer(body) ? new Uint8Array(body) : body && JSON.stringify(body),
    });
    const answer = Buffer.from(await response.arrayBuffer());
    const isJson = response.headers.get('Content-Type')?.startsWith('application/json');
    return {
      status: response.status,
      headers: response.headers,
      body: isJson ? JSON.parse(answer.toString()) : answer,
    };
  }

  /** Creates a user, and logs in */
  async signUp(username: string, password = 'correct horse') {
    const response = await this.send('POST', '/api/users', { username, password });
    this.token = response.body.token;
    return response;
  }
}
