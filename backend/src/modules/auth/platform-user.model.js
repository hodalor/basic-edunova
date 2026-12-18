const mongoose = require('mongoose');

const platformUserSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    institution_id: { type: String, default: 'platform' },
    username: { type: String, required: true, lowercase: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, default: null },
    password_hash: { type: String, required: true },
    role: { type: String, default: 'super_admin' },
    first_name: { type: String, default: 'Master' },
    last_name: { type: String, default: 'Admin' },
    profile_photo: { type: String, default: null },
    is_active: { type: Boolean, default: true },
    email_verified: { type: Boolean, default: true },
    phone_verified: { type: Boolean, default: true },
    last_login: { type: Date, default: null },
  },
  { timestamps: true, collection: 'platform_users' }
);

module.exports = mongoose.models.PlatformUser || mongoose.model('PlatformUser', platformUserSchema);
