const express = require('express');

const controller = require('./finance.controller');
const { authenticate, resolveInstitution, institutionGuard } = require('../auth/auth.middleware');
const { withCacheHeaders } = require('../../shared/middleware/cacheHeaders');
const { blockSuperAdminInstitutionAccess } = require('../../shared/middleware/privacy-guard');
const { generalApiRateLimiter, reportGenerationRateLimiter } = require('../../shared/middleware/rateLimits');
const { enforceSubscriptionAccess } = require('../../shared/middleware/subscription-enforcement');

const router = express.Router();

router.use(
  authenticate,
  resolveInstitution,
  institutionGuard,
  blockSuperAdminInstitutionAccess,
  enforceSubscriptionAccess('finance'),
  generalApiRateLimiter
);

router.get('/settings', controller.getFinanceSettings);
router.get('/school-identity', controller.getSchoolIdentity);
router.put('/school-identity', controller.saveSchoolIdentity);
router.patch('/settings', controller.updateFinanceSettings);
router.get('/invoices', controller.listInvoices);
router.post('/invoices', controller.createInvoice);
router.get('/payments', controller.listPayments);
router.post('/payments', controller.recordPayment);
router.get('/payment-approvals', controller.listPaymentApprovals);
router.post('/payment-approvals', controller.initiatePaymentApproval);
router.post('/payment-approvals/:id/action', controller.approvePaymentApproval);
router.get('/payment-channels/requests', controller.listPaymentGatewayRequests);
router.get('/payment-channels/account', controller.getPaymentAccountLookup);
router.post('/payment-channels/initiate', controller.initiateGatewayPayment);
router.post('/payment-channels/callback', controller.handleGatewayCallback);
router.get('/debtors', reportGenerationRateLimiter, controller.listDebtors);
router.get('/reports/defaulters', reportGenerationRateLimiter, controller.getOverdueInvoices);
router.get('/fee-structures', withCacheHeaders({ maxAge: 3600 }), controller.listFeeStructures);
router.get('/payment-terms', withCacheHeaders({ maxAge: 300 }), controller.listPaymentTerms);
router.post('/payment-terms', controller.createPaymentTerm);
router.patch('/payment-terms/:id', controller.updatePaymentTerm);
router.delete('/payment-terms/:id', controller.deletePaymentTerm);

module.exports = router;
