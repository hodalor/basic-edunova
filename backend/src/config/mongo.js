const mongoose = require('mongoose');

const env = require('./env');
const logger = require('./logger');

let connecting = null;

const connectMongo = async ({ required = false } = {}) => {
  if (env.NODE_ENV === 'test') {
    return false;
  }

  if (!env.MONGODB_URI) {
    if (required) {
      throw new Error('Set MONGODB_URI in backend/.env to your MongoDB Atlas connection string.');
    }

    logger.warn('MONGODB_URI is not set. File links will not be saved until Atlas is configured.');
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  if (!connecting) {
    connecting = mongoose
      .connect(env.MONGODB_URI, {
        serverSelectionTimeoutMS: 10000,
      })
      .then(() => {
        logger.info('MongoDB Atlas connection established.');
        return true;
      })
      .catch((error) => {
        connecting = null;
        throw error;
      });
  }

  return connecting;
};

const disconnectMongo = async () => {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
};

module.exports = {
  connectMongo,
  disconnectMongo,
};
