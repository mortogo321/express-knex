import { type Bucket, Storage } from '@google-cloud/storage';
import { JWT, PassThroughClient } from 'google-auth-library';
import type { Settings } from './settings.ts';

type PhotoSettings = Pick<Settings, 'firebaseKey' | 'photoBucket' | 'storageUrl'>;

export function openBucket({ firebaseKey, photoBucket, storageUrl }: PhotoSettings): Bucket {
  if (!firebaseKey) {
    // This client sends no credentials. Without it, the library looks for some of Google Cloud.
    const authClient = new PassThroughClient();
    const storage = new Storage({ apiEndpoint: storageUrl, projectId: 'local', authClient });
    return storage.bucket(photoBucket);
  }
  const { client_email, private_key, project_id } = JSON.parse(firebaseKey);
  const authClient = new JWT({
    email: client_email,
    key: private_key,
    // Enough for the files, but not for the settings of the bucket
    scopes: 'https://www.googleapis.com/auth/devstorage.read_write',
  });
  return new Storage({ projectId: project_id, authClient }).bucket(photoBucket);
}

/** Looks at the file itself, because the request can claim anything */
export function photoType(file: Buffer) {
  const start = file.toString('latin1', 0, 12);
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (/^RIFF.{4}WEBP$/s.test(start)) return 'image/webp';
  return null;
}
