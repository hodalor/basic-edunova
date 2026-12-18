const mongoose = require('mongoose');

const env = require('../../config/env');
const { connectMongo } = require('../../config/mongo');
const { store } = require('../store/runtime-store');

const schoolSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    education_levels: { type: [String], default: [] },
    subscription_plan: { type: String, default: 'growth' },
    status: { type: String, default: 'active' },
    trial_ends_at: { type: String, default: null },
    monthly_revenue: { type: Number, default: 0 },
    active_students: { type: Number, default: 0 },
    active_staff: { type: Number, default: 0 },
    modules_enabled: { type: mongoose.Schema.Types.Mixed, default: [] },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} },
    created_at: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'schools', versionKey: false }
);

const accountSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    institution_id: { type: String, required: true, index: true },
    email: { type: String, default: null },
    phone: { type: String, default: null },
    student_number: { type: String, default: null },
    admission_number: { type: String, default: null },
    password_hash: { type: String, required: true },
    role: { type: String, required: true },
    first_name: { type: String, default: '' },
    last_name: { type: String, default: '' },
    profile_photo: { type: String, default: null },
    is_active: { type: Boolean, default: true },
    last_login: { type: Date, default: null },
  },
  { collection: 'school_accounts', timestamps: true, versionKey: false }
);

const School = mongoose.models.School || mongoose.model('School', schoolSchema);
const SchoolAccount = mongoose.models.SchoolAccount || mongoose.model('SchoolAccount', accountSchema);

const directoryReady = () => env.NODE_ENV !== 'test' && Boolean(env.MONGODB_URI);

const toSchool = (doc) => {
  if (!doc) {
    return null;
  }
  const plain = doc.toObject ? doc.toObject() : doc;
  return {
    ...plain,
    id: String(plain._id),
    education_levels: (plain.education_levels || []).filter((level) => level !== 'TR'),
  };
};

const asLoginUser = (account, institution) => {
  const user = {
    id: String(account._id || account.id),
    institution_id: account.institution_id,
    email: account.email,
    phone: account.phone || null,
    password_hash: account.password_hash,
    role: account.role,
    first_name: account.first_name,
    last_name: account.last_name,
    profile_photo: account.profile_photo || null,
    is_active: account.is_active !== false,
    email_verified: true,
    phone_verified: true,
    last_login: account.last_login || null,
    '2fa_enabled': false,
    institution,
  };

  user.update = async (patch) => {
    await SchoolAccount.updateOne({ _id: user.id }, patch);
    Object.assign(user, patch);
    return user;
  };

  return user;
};

const ensureDirectory = async () => {
  if (!directoryReady()) {
    return false;
  }
  await connectMongo({ required: true });
  return true;
};

const saveSchool = async ({ institution, account }) => {
  if (!(await ensureDirectory())) {
    return;
  }

  const schoolId = institution.id;
  await School.findByIdAndUpdate(
    schoolId,
    {
      _id: schoolId,
      name: institution.name,
      code: String(institution.code || '').toUpperCase(),
      education_levels: (institution.education_levels || []).filter((level) => level !== 'TR'),
      subscription_plan: institution.subscription_plan,
      status: institution.status || 'active',
      trial_ends_at: institution.trial_ends_at || null,
      monthly_revenue: institution.monthly_revenue || 0,
      active_students: institution.active_students || 0,
      active_staff: institution.active_staff || 0,
      modules_enabled: institution.modules_enabled,
      settings: institution.settings || {},
      created_at: institution.created_at || new Date().toISOString(),
    },
    { upsert: true, setDefaultsOnInsert: true }
  );

  if (account) {
    await SchoolAccount.findByIdAndUpdate(
      account.id,
      {
        _id: account.id,
        institution_id: account.institution_id,
        email: String(account.email || '').toLowerCase(),
        phone: account.phone || null,
        student_number: account.student_number || null,
        admission_number: account.admission_number || null,
        password_hash: account.password_hash,
        role: account.role,
        first_name: account.first_name,
        last_name: account.last_name,
        profile_photo: account.profile_photo || null,
        is_active: account.is_active !== false,
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }
};

const hydrateRuntimeStore = async () => {
  if (!(await ensureDirectory())) {
    return;
  }

  const schools = await School.find().lean();
  store.platform.institutions = schools.map((school) => toSchool(school));
  store.platform.cluster = {
    cluster_name: 'eduova-atlas',
    engine: 'mongodb',
    host: 'mongodb.net',
    port: 27017,
    strategy: 'mongodb_atlas',
  };
};

const findSchoolByCode = async (code) => {
  const normalized = String(code || '').trim().toUpperCase();
  const matches = (item) => {
    const schoolCode = String(item.code || '').toUpperCase();
    const schoolName = String(item.name || '').toUpperCase();
    return schoolCode === normalized || schoolName === normalized || schoolName.includes(normalized);
  };

  if (!(await ensureDirectory())) {
    return (store.platform.institutions || []).find(matches) || null;
  }

  const schools = await School.find().lean();
  const school = schools.map((item) => toSchool(item)).find(matches);
  return school || null;
};

const findSchoolById = async (id) => {
  if (!(await ensureDirectory())) {
    return (store.platform.institutions || []).find((item) => item.id === id) || null;
  }
  const school = await School.findById(id);
  return toSchool(school);
};

const findSchoolUser = async ({ institutionId, identity, rawIdentity }) => {
  if (!(await ensureDirectory())) {
    return null;
  }

  const normalized = String(identity || '').trim().toLowerCase();
  const variants = Array.from(
    new Set([rawIdentity, rawIdentity?.toUpperCase(), rawIdentity?.toLowerCase(), normalized].filter(Boolean))
  );
  const account = await SchoolAccount.findOne({
    institution_id: institutionId,
    $or: [
      { email: normalized },
      { phone: normalized },
      { student_number: { $in: variants } },
      { admission_number: { $in: variants } },
    ],
  });
  if (!account) {
    return null;
  }

  const institution = await findSchoolById(institutionId);
  return asLoginUser(account, institution);
};

const findSchoolUserById = async (id) => {
  if (!(await ensureDirectory())) {
    return null;
  }
  const account = await SchoolAccount.findById(id);
  if (!account) {
    return null;
  }
  const institution = await findSchoolById(account.institution_id);
  return asLoginUser(account, institution);
};

const readSchoolSettings = async (institutionId) => {
  if (await ensureDirectory()) {
    const school = await School.findById(institutionId).lean();
    if (school) {
      return school.settings || {};
    }
  }
  const local = (store.platform.institutions || []).find(
    (item) => String(item.id) === String(institutionId)
  );
  return local?.settings || {};
};

const writeSchoolSettings = async (institutionId, settings) => {
  if (await ensureDirectory()) {
    const school = await School.findById(institutionId);
    if (school) {
      school.settings = settings;
      school.markModified('settings');
      await school.save();
    }
  }
  const local = (store.platform.institutions || []).find(
    (item) => String(item.id) === String(institutionId)
  );
  if (local) {
    local.settings = settings;
  }
  return settings;
};

const saveSchoolAccount = async (account) => {
  if (!(await ensureDirectory()) || !account?.id) {
    return account;
  }
  await SchoolAccount.findByIdAndUpdate(
    account.id,
    {
      _id: account.id,
      institution_id: account.institution_id,
      email: account.email ? String(account.email).toLowerCase() : null,
      phone: account.phone || null,
      student_number: account.student_number || null,
      admission_number: account.admission_number || null,
      password_hash: account.password_hash,
      role: account.role,
      first_name: account.first_name || '',
      last_name: account.last_name || '',
      profile_photo: account.profile_photo || null,
      is_active: account.is_active !== false,
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return account;
};

module.exports = {
  saveSchool,
  saveSchoolAccount,
  hydrateRuntimeStore,
  findSchoolByCode,
  findSchoolById,
  findSchoolUser,
  findSchoolUserById,
  readSchoolSettings,
  writeSchoolSettings,
};
