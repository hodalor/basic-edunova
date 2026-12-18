const { Op } = require('sequelize');

const { models } = require('../../config/database');
const env = require('../../config/env');
const { connectMongo } = require('../../config/mongo');
const PlatformUser = require('../../modules/auth/platform-user.model');
const { getClusterMetadata } = require('./tenant-cluster.service');

const PLATFORM_LEVELS = ['DC', 'PR', 'JH', 'SH'];
const PLATFORM_CODE = 'MASTER';

const buildPlatformSettings = (settings = {}) => ({
  ...(settings || {}),
  platform: {
    ...(settings?.platform || {}),
    god_mode: true,
    cluster: getClusterMetadata(),
  },
});

const buildPlatformInstitutionPayload = () => ({
  name: 'EDUOVA Master Control',
  code: PLATFORM_CODE,
  subscription_plan: 'enterprise',
  education_levels: PLATFORM_LEVELS,
  is_active: true,
  settings: buildPlatformSettings(),
});

const serializePlatformInstitution = (institution) => {
  const base = institution?.toJSON ? institution.toJSON() : institution || {};
  const defaults = buildPlatformInstitutionPayload();

  return {
    ...defaults,
    ...base,
    code: PLATFORM_CODE,
    education_levels: base.education_levels?.length ? base.education_levels : defaults.education_levels,
    settings: buildPlatformSettings(base.settings),
  };
};

const platformUserDatabaseReady = () => Boolean(models.Institution && models.User);

const ensurePlatformInstitution = async ({ transaction } = {}) => {
  if (!platformUserDatabaseReady()) {
    return serializePlatformInstitution({ id: 'platform' });
  }

  const institution = await models.Institution.findOne({
    where: { code: PLATFORM_CODE },
    transaction,
  });

  if (institution) {
    return institution;
  }

  return models.Institution.create(buildPlatformInstitutionPayload(), { transaction });
};

const normalizePlatformIdentity = (value) => String(value || '').trim().toLowerCase();

const resolvePlatformUsername = (user) => {
  const base = user?.toJSON ? user.toJSON() : user || {};
  return String(base.phone || base.username || base.email || '')
    .trim()
    .toLowerCase();
};

const toPlatformUser = (doc) => {
  if (!doc) {
    return null;
  }

  const plain = doc.toObject({ versionKey: false });
  const user = {
    id: String(doc._id),
    institution_id: plain.institution_id || 'platform',
    username: plain.username,
    email: plain.email,
    phone: plain.phone || plain.username,
    password_hash: plain.password_hash,
    role: plain.role,
    first_name: plain.first_name,
    last_name: plain.last_name,
    profile_photo: plain.profile_photo || null,
    is_active: plain.is_active !== false,
    email_verified: plain.email_verified !== false,
    phone_verified: plain.phone_verified !== false,
    last_login: plain.last_login || null,
    institution: null,
  };

  user.update = async (patch) => {
    Object.assign(doc, patch);
    await doc.save();
    if (Object.prototype.hasOwnProperty.call(patch, 'last_login')) {
      user.last_login = doc.last_login;
    }
    return user;
  };

  return user;
};

const mongoPlatformUsersReady = () => env.NODE_ENV !== 'test' && Boolean(env.MONGODB_URI);

const findMongoPlatformUser = async (filter) => {
  if (!mongoPlatformUsersReady()) {
    return null;
  }

  await connectMongo({ required: true });
  const doc = await PlatformUser.findOne(filter);
  return toPlatformUser(doc);
};

const findPlatformUserByIdentity = async (identity) => {
  if (!platformUserDatabaseReady()) {
    const normalizedIdentity = normalizePlatformIdentity(identity);
    return findMongoPlatformUser({
      role: 'super_admin',
      $or: [{ username: normalizedIdentity }, { email: normalizedIdentity }, { phone: normalizedIdentity }],
    });
  }

  const platformInstitution = await ensurePlatformInstitution();
  const normalizedIdentity = normalizePlatformIdentity(identity);

  return models.User.findOne({
    where: {
      institution_id: platformInstitution.id,
      role: 'super_admin',
      [Op.or]: [{ email: normalizedIdentity }, { phone: normalizedIdentity }],
    },
    include: [{ model: models.Institution, as: 'institution' }],
  });
};

const findPlatformUserById = async (id) => {
  if (!platformUserDatabaseReady()) {
    return findMongoPlatformUser({ _id: String(id || '') });
  }

  return models.User.findByPk(id, {
    include: [{ model: models.Institution, as: 'institution' }],
  });
};

module.exports = {
  PLATFORM_CODE,
  PLATFORM_LEVELS,
  buildPlatformSettings,
  serializePlatformInstitution,
  platformUserDatabaseReady,
  ensurePlatformInstitution,
  normalizePlatformIdentity,
  resolvePlatformUsername,
  findPlatformUserByIdentity,
  findPlatformUserById,
};
