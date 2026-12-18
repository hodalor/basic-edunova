const academicsService = require('./academics.service');
const schoolRecords = require('../../shared/services/school-records');

const wrap = (handler) => async (req, res) =>
  res.json({
    success: true,
    data: await handler(req),
  });

module.exports = {
  listAcademicStructure: wrap((req) =>
    academicsService.listAcademicStructure({
      institutionId: req.institutionId,
      levelCode: req.query.level_code,
    })
  ),
  listIntakes: wrap((req) => academicsService.listIntakes({ institutionId: req.institutionId })),
  createIntake: async (req, res) => {
    const data = await academicsService.createIntake({
      institutionId: req.institutionId,
      payload: req.body,
    });
    res.status(201).json({ success: true, data });
  },
  saveCalendar: async (req, res) => {
    const data = await academicsService.saveCalendar({
      institutionId: req.institutionId,
      payload: req.body,
    });
    res.status(201).json({ success: true, data });
  },
  createAcademicGroup: async (req, res) => {
    const data = await academicsService.createAcademicGroup({
      institutionId: req.institutionId,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    });
    res.status(201).json({ success: true, data });
  },
  updateAcademicGroup: wrap((req) =>
    academicsService.updateAcademicGroup({
      institutionId: req.institutionId,
      groupId: req.params.id,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    })
  ),
  deleteAcademicGroup: wrap((req) =>
    academicsService.deleteAcademicGroup({
      institutionId: req.institutionId,
      groupId: req.params.id,
      userId: req.user.id,
      ip: req.ip,
    })
  ),
  createAcademicPeriod: async (req, res) => {
    const data = await academicsService.createAcademicPeriod({
      institutionId: req.institutionId,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    });
    res.status(201).json({ success: true, data });
  },
  updateAcademicPeriod: wrap((req) =>
    academicsService.updateAcademicPeriod({
      institutionId: req.institutionId,
      periodId: req.params.id,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    })
  ),
  deleteAcademicPeriod: wrap((req) =>
    academicsService.deleteAcademicPeriod({
      institutionId: req.institutionId,
      periodId: req.params.id,
      userId: req.user.id,
      ip: req.ip,
    })
  ),
  createAcademicOffering: async (req, res) => {
    const data = await academicsService.createAcademicOffering({
      institutionId: req.institutionId,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    });
    res.status(201).json({ success: true, data });
  },
  updateAcademicOffering: wrap((req) =>
    academicsService.updateAcademicOffering({
      institutionId: req.institutionId,
      offeringId: req.params.id,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    })
  ),
  deleteAcademicOffering: wrap((req) =>
    academicsService.deleteAcademicOffering({
      institutionId: req.institutionId,
      offeringId: req.params.id,
      userId: req.user.id,
      ip: req.ip,
    })
  ),
  listAssessments: wrap((req) =>
    academicsService.listAssessments({
      institutionId: req.institutionId,
    })
  ),
  listGradeScales: wrap((req) =>
    academicsService.listGradeScales({
      institutionId: req.institutionId,
      levelCodes: req.query.level_code ? [req.query.level_code] : undefined,
    })
  ),
  updateGradeScale: async (req, res) => {
    const data = await academicsService.updateGradeScale({
      institutionId: req.institutionId,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    });
    res.status(200).json({ success: true, data });
  },
  getGradebook: wrap((req) =>
    academicsService.getGradebook({
      institutionId: req.institutionId,
    })
  ),
  saveScores: async (req, res) => {
    const data = await academicsService.saveScores({
      institutionId: req.institutionId,
      userId: req.user.id,
      payload: req.body,
      ip: req.ip,
    });
    res.status(201).json({ success: true, data });
  },
  getReportCards: wrap((req) =>
    academicsService.getReportCards({
      institutionId: req.institutionId,
      actor: req.user,
    })
  ),
  transitionReportCardWorkflow: wrap((req) =>
    academicsService.transitionReportCardWorkflow({
      institutionId: req.institutionId,
      reportCardId: req.params.id,
      action: req.body.action,
      note: req.body.note,
      actor: req.user,
      ip: req.ip,
    })
  ),
  publishReportCard: wrap((req) =>
    academicsService.publishReportCard({
      institutionId: req.institutionId,
      reportCardId: req.params.id,
      userId: req.user.id,
      actor: req.user,
      ip: req.ip,
    })
  ),
  getRanking: wrap((req) =>
    academicsService.getRanking({
      className: req.query.class_name,
    })
  ),
  getSchoolIdentity: wrap((req) => schoolRecords.getIdentity(req.institutionId)),
  saveSchoolIdentity: async (req, res) => {
    const data = await schoolRecords.saveIdentity(req.institutionId, req.body);
    res.json({ success: true, data });
  },
  getPathway: wrap(async (req) => {
    const student = (require('../../shared/store/runtime-store').store.students.profiles || []).find(
      (item) => item.institution_id === req.institutionId && String(item.id) === String(req.params.studentId)
    );
    if (!student) {
      throw Object.assign(new Error('Student not found.'), { statusCode: 404 });
    }
    const identity = await schoolRecords.getIdentity(req.institutionId);
    const sheet = schoolRecords.termResults({
      institutionId: req.institutionId,
      studentId: student.id,
      actor: req.user,
    });
    return {
      pathway: schoolRecords.buildPathway(req.institutionId, student),
      pass_mark: identity.pass_mark,
      results: sheet.results,
      requests: sheet.requests,
      invoice: (require('../../shared/store/runtime-store').store.finance.invoices || []).find(
        (item) => item.id === student.current_invoice_id
      ) || null,
    };
  }),
  moveStudent: async (req, res) => {
    const data = await schoolRecords.promoteStudent({
      institutionId: req.institutionId,
      studentId: req.params.studentId,
      payload: req.body,
      actor: req.user,
    });
    res.json({ success: true, data });
  },
  requestOlderResults: async (req, res) => {
    const data = await schoolRecords.requestOlderResults({
      institutionId: req.institutionId,
      studentId: req.params.studentId,
      periodId: req.body.period_id,
      actor: req.user,
    });
    res.status(201).json({ success: true, data });
  },
  releaseResultRequest: async (req, res) => {
    const data = await schoolRecords.releaseResultRequest({
      institutionId: req.institutionId,
      requestId: req.params.id,
    });
    res.json({ success: true, data });
  },
  listResultSheets: wrap((req) => schoolRecords.listResultSheets(req.institutionId)),
};
