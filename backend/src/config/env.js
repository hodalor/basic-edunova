const dotenv = require('dotenv');
const Joi = require('joi');

dotenv.config();

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(5000),
  DATABASE_URL: Joi.string()
    .pattern(/^postgres(ql)?:\/\//)
    .allow('')
    .optional(),
  DB_HOST: Joi.string().allow('').optional(),
  DB_PORT: Joi.number().port().default(5432),
  DB_NAME: Joi.string().allow('').optional(),
  DB_USER: Joi.string().allow('').optional(),
  DB_PASSWORD: Joi.string().allow('').optional(),
  REDIS_URL: Joi.string().uri().allow('').optional(),
  JWT_SECRET: Joi.string().required(),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_EXPIRES_IN: Joi.string().default('15m'),
  MONGODB_URI: Joi.string()
    .pattern(/^mongodb(\+srv)?:\/\//)
    .allow('')
    .optional(),
  GCS_BUCKET: Joi.string().allow('').optional(),
  GCS_PROJECT_ID: Joi.string().allow('').optional(),
  GCS_CLIENT_EMAIL: Joi.string().allow('').optional(),
  GCS_PRIVATE_KEY: Joi.string().allow('').optional(),
  GOOGLE_APPLICATION_CREDENTIALS: Joi.string().allow('').optional(),
  GCS_SIGNED_URL_TTL: Joi.number().integer().positive().default(604800),
  SMTP_HOST: Joi.string().required(),
  SMTP_USER: Joi.string().required(),
  SMTP_PASS: Joi.string().allow('').required(),
  TWILIO_SID: Joi.string().allow('').required(),
  TWILIO_TOKEN: Joi.string().allow('').required(),
  TWILIO_PHONE: Joi.string().required(),
  FRONTEND_URL: Joi.string()
    .custom((value, helpers) => {
      const uris = String(value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (uris.length === 0) {
        return helpers.message({ custom: '"FRONTEND_URL" is required' });
      }
      for (const uri of uris) {
        if (!/^https?:\/\/[^\s]+$/.test(uri)) {
          try {
            new URL(uri);
          } catch (_error) {
            return helpers.message({
              custom: `"FRONTEND_URL" entry "${uri}" must be a valid uri (comma-separated list of uris is accepted)`,
            });
          }
        }
      }
      return value;
    })
    .required(),
  CORS_ORIGINS: Joi.string().allow('').optional(),
  MOBILE_API_KEY: Joi.string().required(),
  MAX_FILE_SIZE: Joi.number().integer().positive().default(5242880),
}).unknown();

const { error, value } = schema.validate(process.env, {
  abortEarly: false,
  stripUnknown: false,
});

if (error) {
  throw new Error(`Environment validation error: ${error.message}`);
}

const hasDatabaseUrl = Boolean(value.DATABASE_URL);
const hasSplitDatabaseConfig = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'].every((key) =>
  Boolean(value[key])
);
const hasMongoDatabase = Boolean(value.MONGODB_URI);

if (!hasDatabaseUrl && !hasSplitDatabaseConfig && !hasMongoDatabase) {
  throw new Error(
    'Environment validation error: provide MONGODB_URI, DATABASE_URL, or the DB_HOST/DB_NAME/DB_USER/DB_PASSWORD credentials.'
  );
}

const publicWebOrigin = 'https://basicedunova.netlify.app';
const frontendUrls = String(value.FRONTEND_URL || '')
  .split(',')
  .map((entry) => entry.trim())
  .filter(Boolean);
if (!frontendUrls.includes(publicWebOrigin)) {
  frontendUrls.push(publicWebOrigin);
}
value.FRONTEND_URL = frontendUrls.join(',');

module.exports = value;
