const path = require('path');
const { randomUUID } = require('crypto');
const { Storage } = require('@google-cloud/storage');

const env = require('../../config/env');

let storageClient;

const encodeObjectPath = (objectPath) =>
  String(objectPath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

const resolveBucket = (bucketName) => bucketName || env.GCS_BUCKET;

const getStorage = () => {
  if (!storageClient) {
    const privateKey = String(env.GCS_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    const options = {};

    if (env.GCS_PROJECT_ID) {
      options.projectId = env.GCS_PROJECT_ID;
    }

    if (env.GCS_CLIENT_EMAIL && privateKey) {
      options.credentials = {
        client_email: env.GCS_CLIENT_EMAIL,
        private_key: privateKey,
      };
    }

    storageClient = new Storage(options);
  }

  return storageClient;
};

const getBucket = (bucketName) => {
  const bucket = resolveBucket(bucketName);
  if (!bucket) {
    throw new Error('No Google Cloud Storage bucket configured. Set GCS_BUCKET or pass bucketName.');
  }

  return { bucket, fileBucket: getStorage().bucket(bucket) };
};

const buildObjectPath = ({ folder = 'uploads', fileName }) => {
  const extension = path.extname(fileName || '');
  const safeFolder = String(folder || 'uploads')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '') || 'uploads';
  return `${safeFolder}/${randomUUID()}${extension}`;
};

const uploadBuffer = async ({
  bucketName,
  buffer,
  fileName,
  folder,
  contentType,
  visibility = 'private',
}) => {
  const { bucket, fileBucket } = getBucket(bucketName);
  const objectPath = buildObjectPath({ folder, fileName });
  const file = fileBucket.file(objectPath);

  await file.save(buffer, {
    resumable: false,
    contentType,
    metadata: {
      contentType,
      cacheControl: visibility === 'public' ? 'public, max-age=31536000' : 'private, max-age=0',
    },
  });

  if (visibility === 'public') {
    try {
      await file.makePublic();
    } catch (error) {
      const message = String(error?.message || '');
      if (!/uniform bucket-level access/i.test(message)) {
        throw error;
      }
    }
  }

  return {
    bucket,
    path: objectPath,
    fullPath: `${bucket}/${objectPath}`,
  };
};

const createSignedUrl = async ({ bucketName, objectPath, expiresIn }) => {
  const ttl = Number(expiresIn) || Number(env.GCS_SIGNED_URL_TTL) || 604800;
  const { fileBucket } = getBucket(bucketName);
  const [url] = await fileBucket.file(objectPath).getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + ttl * 1000,
  });

  return url;
};

const getPublicUrl = ({ bucketName, objectPath }) => {
  const bucket = resolveBucket(bucketName);
  return `https://storage.googleapis.com/${bucket}/${encodeObjectPath(objectPath)}`;
};

const removeObject = async ({ bucketName, objectPath }) => {
  const { fileBucket } = getBucket(bucketName);
  await fileBucket.file(objectPath).delete({ ignoreNotFound: true });
};

module.exports = {
  uploadBuffer,
  createSignedUrl,
  getPublicUrl,
  removeObject,
};
