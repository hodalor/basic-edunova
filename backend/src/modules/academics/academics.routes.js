const express = require('express');

const controller = require('./academics.controller');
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
  enforceSubscriptionAccess('academics'),
  generalApiRateLimiter
);

router.get('/structure', controller.listAcademicStructure);
router.get('/intakes', controller.listIntakes);
router.post('/intakes', controller.createIntake);
router.post('/calendars', controller.saveCalendar);
router.post('/groups', controller.createAcademicGroup);
router.put('/groups/:id', controller.updateAcademicGroup);
router.delete('/groups/:id', controller.deleteAcademicGroup);
router.post('/periods', controller.createAcademicPeriod);
router.put('/periods/:id', controller.updateAcademicPeriod);
router.delete('/periods/:id', controller.deleteAcademicPeriod);
router.post('/offerings', controller.createAcademicOffering);
router.put('/offerings/:id', controller.updateAcademicOffering);
router.delete('/offerings/:id', controller.deleteAcademicOffering);
router.get('/assessments', controller.listAssessments);
router.get('/grade-scales', controller.listGradeScales);
router.put('/grade-scales', controller.updateGradeScale);
router.get('/gradebook', controller.getGradebook);
router.post('/scores', controller.saveScores);
router.get('/report-cards', withCacheHeaders({ maxAge: 60 }), controller.getReportCards);
router.post(
  '/report-cards/:id/workflow',
  reportGenerationRateLimiter,
  controller.transitionReportCardWorkflow
);
router.put('/report-cards/:id/publish', reportGenerationRateLimiter, controller.publishReportCard);
router.get('/ranking', controller.getRanking);
router.get('/school-identity', controller.getSchoolIdentity);
router.put('/school-identity', controller.saveSchoolIdentity);
router.get('/pathway/:studentId', controller.getPathway);
router.post('/pathway/:studentId/move', controller.moveStudent);
router.post('/pathway/:studentId/result-requests', controller.requestOlderResults);
router.post('/result-requests/:id/release', controller.releaseResultRequest);
router.get('/result-sheets', controller.listResultSheets);

module.exports = router;
