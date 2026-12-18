const { store } = require('../store/runtime-store');
const { readSchoolSettings, writeSchoolSettings } = require('./mongo-directory');
const academicCalendar = require('./academic-calendar');

const LEVEL_RANK = { DC: 1, PR: 2, JH: 3, SH: 4 };

const emptyLedger = () => ({
  students: [],
  invoices: [],
  payments: [],
  credits: [],
  approvals: [],
  promotions: [],
  result_requests: [],
});

const groupsFor = (institutionId) =>
  (store.academics.structure.groups || [])
    .filter((item) => item.institution_id === institutionId)
    .slice()
    .sort((a, b) => {
      const sequenceDiff = Number(a.promotion_sequence || 0) - Number(b.promotion_sequence || 0);
      if (sequenceDiff !== 0) {
        return sequenceDiff;
      }
      const levelDiff = (LEVEL_RANK[a.level_code] || 9) - (LEVEL_RANK[b.level_code] || 9);
      if (levelDiff !== 0) {
        return levelDiff;
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

const termsFor = (institutionId) => {
  academicCalendar.collapseTerms(institutionId);
  const calendar = academicCalendar.currentCalendar(institutionId);
  const shared = academicCalendar.sharedTerms(institutionId);
  if (shared.length) {
    return shared.map((term) => academicCalendar.decorate(term, calendar));
  }
  return (store.academics.structure.periods || [])
    .filter((item) => item.institution_id === institutionId)
    .slice()
    .sort((a, b) => Number(a.sequence || 0) - Number(b.sequence || 0));
};

const subjectsFor = (institutionId, groupId, periodId) =>
  (store.academics.structure.offerings || []).filter(
    (item) =>
      item.institution_id === institutionId &&
      String(item.group_id) === String(groupId) &&
      String(item.period_id) === String(periodId)
  );

const updateLedger = async (institutionId, mutator) => {
  const settings = (await readSchoolSettings(institutionId)) || {};
  settings.ledger = { ...emptyLedger(), ...(settings.ledger || {}) };
  mutator(settings.ledger);
  await writeSchoolSettings(institutionId, settings);
  return settings;
};

const snapshot = async (institutionId) => {
  await updateLedger(institutionId, (ledger) => {
    ledger.students = (store.students.profiles || []).filter(
      (item) => item.institution_id === institutionId
    );
    ledger.invoices = (store.finance.invoices || []).filter(
      (item) => item.institution_id === institutionId
    );
    ledger.payments = (store.finance.payments || []).filter(
      (item) => !item.institution_id || item.institution_id === institutionId
    );
    ledger.credits = (store.finance.studentCredits || []).filter(
      (item) => !item.institution_id || item.institution_id === institutionId
    );
    ledger.approvals = (store.finance.paymentApprovals || []).filter(
      (item) => item.institution_id === institutionId
    );
  });
};

const restoreLedgers = async () => {
  for (const school of store.platform.institutions || []) {
    const ledger = school.settings?.ledger;
    if (!ledger) {
      continue;
    }
    (ledger.students || []).forEach((student) => {
      if (!(store.students.profiles || []).some((item) => item.id === student.id)) {
        store.students.profiles.push(student);
      }
    });
    (ledger.invoices || []).forEach((invoice) => {
      if (!(store.finance.invoices || []).some((item) => item.id === invoice.id)) {
        store.finance.invoices.push(invoice);
      }
    });
    (ledger.payments || []).forEach((payment) => {
      if (!(store.finance.payments || []).some((item) => item.id === payment.id)) {
        store.finance.payments.push(payment);
      }
    });
    (ledger.credits || []).forEach((credit) => {
      if (!(store.finance.studentCredits || []).some((item) => item.student_id === credit.student_id)) {
        store.finance.studentCredits.push(credit);
      }
    });
    store.finance.paymentApprovals = store.finance.paymentApprovals || [];
    (ledger.approvals || []).forEach((approval) => {
      if (!store.finance.paymentApprovals.some((item) => item.id === approval.id)) {
        store.finance.paymentApprovals.push(approval);
      }
    });
    store.academics.resultRequests = store.academics.resultRequests || [];
    (ledger.result_requests || []).forEach((request) => {
      if (!store.academics.resultRequests.some((item) => item.id === request.id)) {
        store.academics.resultRequests.push(request);
      }
    });
  }
};

const getIdentity = async (institutionId) => {
  const settings = (await readSchoolSettings(institutionId)) || {};
  return {
    prefix: String(settings.identity?.prefix || '').toUpperCase(),
    next: Number(settings.identity?.next || 1),
    pass_mark: Number(settings.identity?.pass_mark ?? 50),
  };
};

const saveIdentity = async (institutionId, payload) => {
  const prefix = String(payload.prefix || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!prefix || prefix.length > 6) {
    throw Object.assign(new Error('Set a student ID prefix of 1 to 6 letters, such as BN.'), {
      statusCode: 400,
    });
  }
  const settings = (await readSchoolSettings(institutionId)) || {};
  const currentNext = Number(settings.identity?.next || 1);
  settings.identity = {
    prefix,
    next: Math.max(currentNext, Number(payload.next || currentNext || 1)),
    pass_mark: Math.min(100, Math.max(0, Number(payload.pass_mark ?? settings.identity?.pass_mark ?? 50))),
  };
  await writeSchoolSettings(institutionId, settings);
  return settings.identity;
};

const allocateStudentNumber = async (institutionId) => {
  const settings = (await readSchoolSettings(institutionId)) || {};
  const prefix = String(settings.identity?.prefix || '').trim().toUpperCase();
  if (!prefix) {
    throw Object.assign(
      new Error('Set the student ID prefix on the Settings page before creating students.'),
      { statusCode: 400 }
    );
  }
  const next = Number(settings.identity?.next || 1);
  settings.identity = {
    ...settings.identity,
    prefix,
    next: next + 1,
  };
  await writeSchoolSettings(institutionId, settings);
  return `${prefix}${String(next).padStart(5, '0')}`;
};

const creditOf = (studentId) => {
  const item = (store.finance.studentCredits || []).find(
    (entry) => String(entry.student_id) === String(studentId)
  );
  return Number(item?.amount || 0);
};

const setCredit = (studentId, institutionId, amount) => {
  store.finance.studentCredits = store.finance.studentCredits || [];
  const nextAmount = Math.max(0, Number(amount || 0));
  const index = store.finance.studentCredits.findIndex(
    (entry) => String(entry.student_id) === String(studentId)
  );
  if (nextAmount <= 0) {
    if (index >= 0) {
      store.finance.studentCredits.splice(index, 1);
    }
    return 0;
  }
  const record = { student_id: studentId, institution_id: institutionId, amount: nextAmount };
  if (index >= 0) {
    store.finance.studentCredits[index] = record;
  } else {
    store.finance.studentCredits.push(record);
  }
  return nextAmount;
};

const feeLines = (institutionId, group, period) => {
  const subjects = period ? subjectsFor(institutionId, group.id, period.id) : [];
  const base = Number(period?.base_fee_amount || 0);
  const items = [];
  if (base > 0) {
    items.push({ name: `${period.name} base fee`, amount: base });
  }
  subjects.forEach((subject) => {
    const amount = Number(subject.fee_amount || subject.base_fee_amount || 0);
    if (amount > 0) {
      items.push({ name: `${subject.code || ''} ${subject.name || 'Subject'}`.trim(), amount });
    }
  });
  if (!items.length) {
    items.push({ name: `${period?.name || 'Term'} school fees`, amount: base });
  }
  const total = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  return { items, total };
};

const openTermInvoice = ({ institutionId, student, group, period }) => {
  store.finance.invoices = store.finance.invoices || [];
  const existing = store.finance.invoices.find(
    (item) =>
      item.institution_id === institutionId &&
      String(item.student_id) === String(student.id) &&
      String(item.period_id || '') === String(period?.id || '')
  );
  if (existing) {
    return existing;
  }

  const priced = feeLines(institutionId, group, period);
  const credit = creditOf(student.id);
  const applied = Math.min(credit, priced.total);
  const balance = Math.max(priced.total - applied, 0);
  setCredit(student.id, institutionId, credit - applied);

  const invoice = {
    id: `inv-${store.finance.invoices.length + 1}`,
    institution_id: institutionId,
    student_id: student.id,
    student_name: student.full_name,
    class_name: group?.name || student.class_name || null,
    invoice_number: `INV-${String(student.student_number || student.id)}-${period?.sequence || 1}`,
    period_id: period?.id || null,
    period_name: period?.name || null,
    group_id: group?.id || null,
    total_amount: priced.total,
    paid_amount: applied,
    balance,
    credit_applied: applied,
    credit_balance: credit - applied,
    status: balance === 0 && priced.total > 0 ? 'paid' : applied > 0 ? 'partial' : 'pending',
    due_date: period?.start_date || new Date().toISOString().slice(0, 10),
    items: priced.items,
    currency_code: 'ZMW',
  };
  store.finance.invoices.push(invoice);
  student.current_invoice_id = invoice.id;
  return invoice;
};

const findStudent = (institutionId, studentId) =>
  (store.students.profiles || []).find(
    (item) => item.institution_id === institutionId && String(item.id) === String(studentId)
  );

const buildPathway = (institutionId, student) => {
  const classes = groupsFor(institutionId);
  return {
    student_id: student?.id || null,
    student_number: student?.student_number || null,
    student_name: student?.full_name || null,
    current_group_id: student?.current_group_id || student?.class_id || null,
    current_period_id: student?.current_period_id || null,
    classes: classes.map((group) => ({
      id: group.id,
      name: group.name,
      code: group.code,
      level_code: group.level_code,
      promotion_sequence: Number(group.promotion_sequence || 0),
      current: String(group.id) === String(student?.current_group_id || student?.class_id || ''),
      terms: termsFor(institutionId, group.id).map((period) => ({
        id: period.id,
        name: period.name,
        sequence: Number(period.sequence || 1),
        current: String(period.id) === String(student?.current_period_id || ''),
        subjects: subjectsFor(institutionId, group.id, period.id).map((subject) => ({
          id: subject.id,
          name: subject.name,
          code: subject.code,
        })),
      })),
    })),
  };
};

const stepFrom = (institutionId, groupId, periodId, direction) => {
  const classes = groupsFor(institutionId);
  const classIndex = classes.findIndex((item) => String(item.id) === String(groupId));
  const group = classes[classIndex];
  if (!group) {
    return null;
  }
  const terms = termsFor(institutionId, group.id);
  const termIndex = terms.findIndex((item) => String(item.id) === String(periodId));
  if (direction === 'demote') {
    if (termIndex > 0) {
      return { group, period: terms[termIndex - 1], kind: 'term' };
    }
    const previous = classes[classIndex - 1];
    if (!previous) {
      return null;
    }
    const previousTerms = termsFor(institutionId, previous.id);
    return { group: previous, period: previousTerms[previousTerms.length - 1] || null, kind: 'class' };
  }
  if (termIndex >= 0 && termIndex < terms.length - 1) {
    return { group, period: terms[termIndex + 1], kind: 'term' };
  }
  const next = classes[classIndex + 1];
  if (!next) {
    return null;
  }
  const nextTerms = termsFor(institutionId, next.id);
  return { group: next, period: nextTerms[0] || null, kind: 'class' };
};

const averageForPeriod = (institutionId, studentId, groupId, periodId) => {
  const subjects = subjectsFor(institutionId, groupId, periodId);
  const subjectIds = new Set(subjects.map((item) => String(item.id)));
  const scores = (store.academics.scores || []).filter(
    (item) =>
      item.institution_id === institutionId &&
      String(item.student_id) === String(studentId) &&
      subjectIds.has(String(item.subject_id))
  );
  if (!scores.length) {
    return null;
  }
  const total = scores.reduce((sum, item) => sum + Number(item.score || 0), 0);
  return total / scores.length;
};

const promoteStudent = async ({ institutionId, studentId, payload, actor }) => {
  const student = findStudent(institutionId, studentId);
  if (!student) {
    throw Object.assign(new Error('Student not found.'), { statusCode: 404 });
  }
  const direction = String(payload.direction || 'promote') === 'demote' ? 'demote' : 'promote';
  const mode = String(payload.mode || 'manual');
  const remark = String(payload.remark || '').trim();
  const identity = await getIdentity(institutionId);
  const currentGroupId = student.current_group_id || student.class_id;
  const currentPeriodId = student.current_period_id || termsFor(institutionId, currentGroupId)[0]?.id;
  const destination = stepFrom(institutionId, currentGroupId, currentPeriodId, direction);
  if (!destination?.period) {
    throw Object.assign(new Error('There is no further class or term on this roadmap.'), {
      statusCode: 400,
    });
  }

  if (mode === 'auto') {
    if (direction === 'demote') {
      throw Object.assign(new Error('Automatic movement only promotes a student who meets the pass mark.'), {
        statusCode: 400,
      });
    }
    const average = averageForPeriod(institutionId, student.id, currentGroupId, currentPeriodId);
    if (average === null) {
      throw Object.assign(new Error('Enter this term’s results before automatic promotion.'), {
        statusCode: 400,
      });
    }
    if (average < identity.pass_mark) {
      throw Object.assign(
        new Error(
          `Average ${average.toFixed(1)} is below the pass mark of ${identity.pass_mark}. Use a manual decision with a remark.`
        ),
        { statusCode: 400 }
      );
    }
  } else if (!remark) {
    throw Object.assign(new Error('A remark is required for a manual promotion or demotion.'), {
      statusCode: 400,
    });
  }

  const from = {
    group_id: currentGroupId,
    period_id: currentPeriodId,
  };
  student.current_group_id = destination.group.id;
  student.class_id = destination.group.id;
  student.class_name = destination.group.name;
  student.current_period_id = destination.period.id;
  const invoice = openTermInvoice({
    institutionId,
    student,
    group: destination.group,
    period: destination.period,
  });
  const record = {
    id: `promo-${Date.now()}`,
    institution_id: institutionId,
    student_id: student.id,
    direction,
    mode,
    remark: remark || `Met the pass mark of ${identity.pass_mark}.`,
    from,
    to: { group_id: destination.group.id, period_id: destination.period.id },
    invoice_id: invoice.id,
    actor_id: actor?.id || null,
    created_at: new Date().toISOString(),
  };
  await updateLedger(institutionId, (ledger) => {
    ledger.promotions = ledger.promotions || [];
    ledger.promotions.unshift(record);
  });
  await snapshot(institutionId);
  return { student, invoice, promotion: record, pathway: buildPathway(institutionId, student) };
};

const visiblePeriodIds = (institutionId, student) => {
  const terms = termsFor(institutionId, student.current_group_id || student.class_id);
  const currentIndex = terms.findIndex((item) => String(item.id) === String(student.current_period_id));
  const allowed = new Set();
  if (currentIndex >= 0) {
    allowed.add(String(terms[currentIndex].id));
    if (currentIndex > 0) {
      allowed.add(String(terms[currentIndex - 1].id));
    }
  }
  return allowed;
};

const termResults = ({ institutionId, studentId, actor }) => {
  const student = findStudent(institutionId, studentId);
  if (!student) {
    throw Object.assign(new Error('Student not found.'), { statusCode: 404 });
  }
  const role = actor?.role;
  const adminView = role === 'institution_admin' || role === 'teacher' || role === 'super_admin';
  const allowed = visiblePeriodIds(institutionId, student);
  const released = new Set(
    (store.academics.resultRequests || [])
      .filter(
        (item) =>
          item.institution_id === institutionId &&
          String(item.student_id) === String(studentId) &&
          item.status === 'released'
      )
      .map((item) => String(item.period_id))
  );
  const classes = groupsFor(institutionId);
  const rows = [];
  classes.forEach((group) => {
    termsFor(institutionId, group.id).forEach((period) => {
      const subjects = subjectsFor(institutionId, group.id, period.id);
      const scores = subjects.map((subject) => {
        const score = (store.academics.scores || []).find(
          (item) =>
            item.institution_id === institutionId &&
            String(item.student_id) === String(studentId) &&
            String(item.subject_id) === String(subject.id)
        );
        return {
          subject_id: subject.id,
          subject_name: subject.name,
          subject_code: subject.code,
          score: score ? Number(score.score) : null,
          grade: score?.grade || null,
          remark: score?.remark || null,
        };
      });
      const visible =
        adminView || allowed.has(String(period.id)) || released.has(String(period.id));
      rows.push({
        group_id: group.id,
        group_name: group.name,
        period_id: period.id,
        period_name: period.name,
        sequence: period.sequence,
        visible,
        scores: visible ? scores : [],
      });
    });
  });
  return {
    student,
    pass_mark: null,
    results: rows,
    requests: (store.academics.resultRequests || []).filter(
      (item) => item.institution_id === institutionId && String(item.student_id) === String(studentId)
    ),
  };
};

const requestOlderResults = async ({ institutionId, studentId, periodId, actor }) => {
  store.academics.resultRequests = store.academics.resultRequests || [];
  const request = {
    id: `resreq-${Date.now()}`,
    institution_id: institutionId,
    student_id: studentId,
    period_id: periodId,
    status: 'requested',
    requested_by: actor?.id || null,
    requested_at: new Date().toISOString(),
  };
  store.academics.resultRequests.unshift(request);
  await updateLedger(institutionId, (ledger) => {
    ledger.result_requests = store.academics.resultRequests.filter(
      (item) => item.institution_id === institutionId
    );
  });
  return request;
};

const releaseResultRequest = async ({ institutionId, requestId }) => {
  const request = (store.academics.resultRequests || []).find(
    (item) => item.id === requestId && item.institution_id === institutionId
  );
  if (!request) {
    throw Object.assign(new Error('Result request not found.'), { statusCode: 404 });
  }
  request.status = 'released';
  request.released_at = new Date().toISOString();
  await updateLedger(institutionId, (ledger) => {
    ledger.result_requests = store.academics.resultRequests.filter(
      (item) => item.institution_id === institutionId
    );
  });
  return request;
};

const listResultSheets = (institutionId) => {
  const students = (store.students.profiles || []).filter((item) => item.institution_id === institutionId);
  return students.map((student) => ({
    student_id: student.id,
    student_number: student.student_number,
    student_name: student.full_name,
    class_name: student.class_name,
    results: termResults({
      institutionId,
      studentId: student.id,
      actor: { role: 'institution_admin' },
    }).results,
  }));
};

module.exports = {
  snapshot,
  restoreLedgers,
  getIdentity,
  saveIdentity,
  allocateStudentNumber,
  openTermInvoice,
  buildPathway,
  promoteStudent,
  termResults,
  requestOlderResults,
  releaseResultRequest,
  listResultSheets,
};
