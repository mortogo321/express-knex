// Docker Compose passes a setting that is not set as an empty text, so an empty one counts as missing
const setting = (name: string, defaultValue = '') => process.env[name] || defaultValue;

export const settings = {
  host: setting('HOST', 'localhost'),
  port: Number(setting('PORT', '3000')),
  databaseUrl: setting('DATABASE_URL', 'mysql://root@localhost:3306/shop'),
  photoBucket: setting('PHOTO_BUCKET', 'photos'),
  /** Key of a Firebase project. Without one, the photos go to the storage server at storageUrl. */
  firebaseKey: setting('FIREBASE_KEY'),
  storageUrl: setting('STORAGE_URL', 'http://localhost:4443'),
  /** Addresses of the proxies that may tell the address of the visitor */
  trustProxy: setting('TRUST_PROXY'),
};

export type Settings = typeof settings;
