const express = require('express');

const timetableService = require('./timetable.service');
const { authenticate, resolveInstitution, institutionGuard } = require('../auth/auth.middleware');
const { blockSuperAdminInstitutionAccess } = require('../../shared/middleware/privacy-guard');
const { generalApiRateLimiter } = require('../../shared/middleware/rateLimits');
const { enforceSubscriptionAccess } = require('../../shared/middleware/subscription-enforcement');

const router = express.Router();
const wrap = (handler) => async (req, res) =>
  res.json({
    success: true,
    data: await handler(req),
  });

router.use(
  authenticate,
  resolveInstitution,
  institutionGuard,
  blockSuperAdminInstitutionAccess,
  enforceSubscriptionAccess('timetable'),
  generalApiRateLimiter
);

router.get(
  '/',
  wrap((req) =>
    timetableService.listGrid({
      institutionId: req.institutionId,
      groupId: req.query.group_id,
      teacherId: req.query.teacher_id,
    })
  )
);

router.get(
  '/assignments',
  wrap((req) => timetableService.listAssignments({ institutionId: req.institutionId }))
);

router.post(
  '/assignments',
  wrap(async (req) => {
    const data = await timetableService.saveAssignment({
      institutionId: req.institutionId,
      payload: req.body,
    });
    return data;
  })
);

router.delete(
  '/assignments/:id',
  wrap((req) =>
    timetableService.deleteAssignment({
      institutionId: req.institutionId,
      assignmentId: req.params.id,
    })
  )
);

router.post(
  '/generate',
  wrap((req) =>
    timetableService.generateDraft({
      institutionId: req.institutionId,
      payload: req.body,
    })
  )
);

router.post(
  '/publish',
  wrap((req) =>
    timetableService.publishTimetable({
      institutionId: req.institutionId,
      payload: req.body,
    })
  )
);

module.exports = router;
