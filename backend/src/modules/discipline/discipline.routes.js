const express = require('express');

const disciplineService = require('./discipline.service');
const { authenticate, resolveInstitution, institutionGuard } = require('../auth/auth.middleware');
const { blockSuperAdminInstitutionAccess } = require('../../shared/middleware/privacy-guard');
const { generalApiRateLimiter } = require('../../shared/middleware/rateLimits');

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
  generalApiRateLimiter
);

router.get(
  '/incidents',
  wrap((req) =>
    disciplineService.listIncidents({
      institutionId: req.institutionId,
      studentId: req.query.student_id,
    })
  )
);

router.post('/incidents', async (req, res) => {
  const data = await disciplineService.createIncident({
    institutionId: req.institutionId,
    payload: req.body,
    userId: req.user.id,
  });
  res.status(201).json({ success: true, data });
});

router.patch(
  '/incidents/:id',
  wrap((req) =>
    disciplineService.updateIncident({
      institutionId: req.institutionId,
      incidentId: req.params.id,
      payload: req.body,
    })
  )
);

module.exports = router;
