import { createApp } from './app.ts';
import { connect } from './database.ts';
import { openBucket } from './photos.ts';
import { settings } from './settings.ts';

const { databaseUrl, host, port, trustProxy } = settings;

const db = connect(databaseUrl);
// Creates the tables that are missing
await db.migrate.latest();

const server = createApp(db, openBucket(settings), trustProxy).listen(port, host, (error) => {
  if (error) {
    throw error;
  }
  console.log(`Listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.destroy()));
}
