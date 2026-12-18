const logger = require('../../config/logger');

const enqueueNotification = async ({ notificationId, recipientIds }) => {
  logger.info('Notification queued in memory', {
    notification_id: notificationId,
    recipients: (recipientIds || []).length,
  });
  return { id: notificationId, queued: true };
};

module.exports = {
  enqueueNotification,
};
