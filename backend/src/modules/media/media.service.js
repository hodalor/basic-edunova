const { createSignedUrl, getPublicUrl, removeObject, uploadBuffer } = require('../../shared/helpers/storage');
const { connectMongo } = require('../../config/mongo');
const { scanBuffer } = require('../../shared/services/virus-scan.service');
const StoredFile = require('./stored-file.model');

const FILE_SIZE_LIMITS = {
  'image/jpeg': 15 * 1024 * 1024,
  'image/png': 15 * 1024 * 1024,
  'image/webp': 15 * 1024 * 1024,
  'image/gif': 15 * 1024 * 1024,
  'application/pdf': 25 * 1024 * 1024,
  'text/csv': 10 * 1024 * 1024,
  'application/vnd.ms-excel': 15 * 1024 * 1024,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 15 * 1024 * 1024,
  'application/msword': 25 * 1024 * 1024,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 25 * 1024 * 1024,
  'video/mp4': 100 * 1024 * 1024,
  'video/webm': 100 * 1024 * 1024,
  'video/quicktime': 100 * 1024 * 1024,
};

const sniffMimeType = (file) => {
  const bytes = file.buffer;
  if (!bytes || bytes.length < 4) {
    return file.mimetype;
  }

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (String.fromCharCode(...bytes.slice(0, 4)) === '%PDF') {
    return 'application/pdf';
  }
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && file.mimetype === 'image/webp') {
    return 'image/webp';
  }

  return file.mimetype;
};

const toStoredFile = (record) => ({
  id: String(record._id),
  bucket: record.bucket,
  path: record.objectPath,
  fullPath: `${record.bucket}/${record.objectPath}`,
  fileName: record.fileName,
  mimeType: record.mimeType,
  size: record.size,
  folder: record.folder,
  visibility: record.visibility,
  url: record.url,
});

const uploadMediaFile = async ({
  file,
  bucketName,
  folder,
  visibility = 'private',
}) => {
  const maxSize = FILE_SIZE_LIMITS[file.mimetype];
  if (!maxSize) {
    throw Object.assign(new Error('Unsupported file type.'), { statusCode: 400 });
  }
  if (file.size > maxSize) {
    throw Object.assign(new Error('File exceeds the size limit for its type.'), { statusCode: 400 });
  }

  const detectedMimeType = sniffMimeType(file);
  if (detectedMimeType !== file.mimetype) {
    throw Object.assign(new Error('File MIME type validation failed.'), {
      statusCode: 400,
    });
  }

  const scanResult = await scanBuffer(file.buffer);
  if (!scanResult.clean) {
    throw Object.assign(new Error('File failed virus scan.'), {
      statusCode: 400,
    });
  }

  await connectMongo({ required: true });

  const uploaded = await uploadBuffer({
    bucketName,
    buffer: file.buffer,
    fileName: file.originalname,
    folder,
    contentType: file.mimetype,
    visibility,
  });

  const url =
    visibility === 'public'
      ? getPublicUrl({ bucketName: uploaded.bucket, objectPath: uploaded.path })
      : await createSignedUrl({
          bucketName: uploaded.bucket,
          objectPath: uploaded.path,
        });

  try {
    const record = await StoredFile.create({
      bucket: uploaded.bucket,
      objectPath: uploaded.path,
      url,
      fileName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      folder: folder || 'uploads',
      visibility,
    });

    return toStoredFile(record);
  } catch (error) {
    await removeObject({ bucketName: uploaded.bucket, objectPath: uploaded.path }).catch(() => {});
    throw error;
  }
};

const deleteMediaFile = async ({ bucketName, objectPath }) => {
  await connectMongo({ required: true });
  await removeObject({ bucketName, objectPath });
  await StoredFile.deleteOne({ objectPath, ...(bucketName ? { bucket: bucketName } : {}) });
};

const getSignedMediaUrl = async ({ bucketName, objectPath, expiresIn }) =>
  createSignedUrl({ bucketName, objectPath, expiresIn });

const getStoredFile = async (id) => {
  await connectMongo({ required: true });
  const record = await StoredFile.findById(id);
  if (!record) {
    throw Object.assign(new Error('Stored file not found.'), { statusCode: 404 });
  }

  if (record.visibility === 'private') {
    record.url = await createSignedUrl({
      bucketName: record.bucket,
      objectPath: record.objectPath,
    });
    await record.save();
  }

  return toStoredFile(record);
};

module.exports = {
  uploadMediaFile,
  deleteMediaFile,
  getSignedMediaUrl,
  getStoredFile,
};
