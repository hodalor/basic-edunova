const communicationService = require('../communication/communication.service');
const socketService = require('../notifications/socket.service');
const analyticsService = require('../analytics/analytics.service');
const { models } = require('../../config/database');
const { logAudit } = require('../../shared/services/audit-log.service');
const { store } = require('../../shared/store/runtime-store');

const databaseReady = () =>
  Boolean(models.Student && models.User && models.AttendanceRecord && models.AttendanceSession);

const markAttendance = async ({ institutionId, sessionId, payload, userId, ip }) => {
  const session = store.attendance.sessions.find(
    (item) => item.id === sessionId && item.institution_id === institutionId
  );
  if (!session) {
    throw Object.assign(new Error('Attendance session not found.'), { statusCode: 404 });
  }

  const record = {
    id: `att-${store.attendance.records.length + 1}`,
    institution_id: institutionId,
    session_id: sessionId,
    student_id: payload.student_id,
    student_name: payload.student_name,
    status: payload.status,
    marked_at: new Date().toISOString(),
    arrival_time: payload.arrival_time || null,
  };
  store.attendance.records.push(record);

  socketService.emitAttendanceMarked({
    sessionId,
    payload: {
      student_id: record.student_id,
      status: record.status,
    },
  });

  if (record.status === 'absent') {
    await communicationService.saveAndDispatch({
      institutionId,
      senderId: userId,
      title: 'Attendance Alert',
      body: `${record.student_name} was marked absent.`,
      type: 'attendance',
      targetIds: payload.parent_ids || [],
      channels: ['push'],
      priority: 'high',
    });
  }

  await logAudit({
    userId,
    action: 'CREATE',
    resourceType: 'attendance_record',
    resourceId: record.id,
    newValues: record,
    ip,
  });

  return record;
};

const closeSession = async ({ institutionId, sessionId, userId, ip }) => {
  const session = store.attendance.sessions.find(
    (item) => item.id === sessionId && item.institution_id === institutionId
  );
  if (!session) {
    throw Object.assign(new Error('Attendance session not found.'), { statusCode: 404 });
  }

  session.status = 'closed';
  await analyticsService.invalidateAnalyticsCache(institutionId);
  await logAudit({
    userId,
    action: 'UPDATE',
    resourceType: 'attendance_session',
    resourceId: session.id,
    oldValues: { status: 'open' },
    newValues: session,
    ip,
  });
  return session;
};

const getToday = async ({ institutionId, groupId }) => {
  await hydrateAttendance(institutionId);
  const today = new Date().toISOString().slice(0, 10);

  if (databaseReady()) {
    const [students, records] = await Promise.all([
      models.Student.findAll({
        where: { institution_id: institutionId, status: 'active' },
        include: [{ model: models.User, as: 'user', required: false }],
        order: [['created_at', 'DESC']],
      }).catch(() => []),
      models.AttendanceRecord.findAll({
        include: [
          {
            model: models.Student,
            as: 'student',
            required: true,
            where: { institution_id: institutionId },
          },
          {
            model: models.AttendanceSession,
            as: 'session',
            required: true,
            where: { date: today },
          },
        ],
        order: [['created_at', 'DESC']],
      }).catch(() => []),
    ]);

    const statusMap = new Map(records.map((item) => [item.student_id, item.status]));
    return students.map((student) => ({
      id: student.id,
      student: `${student.user?.first_name || ''} ${student.user?.last_name || ''}`.trim() || student.student_number,
      status: statusMap.get(student.id) || 'present',
    }));
  }

  const statusMap = new Map(
    store.attendance.records
      .filter((item) => item.institution_id === institutionId)
      .map((item) => [item.student_id, item.status])
  );

  return store.students.profiles
    .filter(
      (item) =>
        item.institution_id === institutionId &&
        (!groupId ||
          String(item.class_id || item.current_group_id || '') === String(groupId) ||
          String(item.className || item.class_name || '') === String(groupId))
    )
    .map((student) => ({
      id: student.id,
      student:
        student.name ||
        student.full_name ||
        `${student.first_name || ''} ${student.last_name || ''}`.trim() ||
        student.student_number,
      status: statusMap.get(student.id) || 'present',
    }));
};

const persistAttendance = async (institutionId) => {
  try {
    const { readSchoolSettings, writeSchoolSettings } = require('../../shared/services/mongo-directory');
    const settings = (await readSchoolSettings(institutionId)) || {};
    settings.attendance = {
      sessions: (store.attendance.sessions || []).filter((item) => item.institution_id === institutionId),
      records: (store.attendance.records || []).filter((item) => item.institution_id === institutionId),
    };
    await writeSchoolSettings(institutionId, settings);
  } catch (_error) {
    // Keep attendance in memory if Mongo is unavailable.
  }
};

const hydrateAttendance = async (institutionId) => {
  store.attendance.sessions = store.attendance.sessions || [];
  store.attendance.records = store.attendance.records || [];
  try {
    const { readSchoolSettings } = require('../../shared/services/mongo-directory');
    const settings = (await readSchoolSettings(institutionId)) || {};
    (settings.attendance?.sessions || []).forEach((item) => {
      if (!store.attendance.sessions.some((current) => current.id === item.id)) {
        store.attendance.sessions.push(item);
      }
    });
    (settings.attendance?.records || []).forEach((item) => {
      if (!store.attendance.records.some((current) => current.id === item.id)) {
        store.attendance.records.push(item);
      }
    });
  } catch (_error) {
    // Ignore hydrate failures.
  }
};

const submitSession = async ({ institutionId, payload, userId, ip }) => {
  await hydrateAttendance(institutionId);
  const date = String(payload.date || new Date().toISOString().slice(0, 10));
  const sessionType = String(payload.session_type || payload.sessionType || 'Morning');
  const groupId = payload.group_id || payload.class_id || null;
  const marks = Array.isArray(payload.marks) ? payload.marks : [];
  if (!marks.length) {
    throw Object.assign(new Error('Mark at least one student before submitting attendance.'), {
      statusCode: 400,
    });
  }

  store.attendance.sessions = store.attendance.sessions || [];
  store.attendance.records = store.attendance.records || [];
  const session = {
    id: `ats-${Date.now().toString(36)}`,
    institution_id: institutionId,
    date,
    session_type: sessionType,
    group_id: groupId,
    status: 'closed',
    created_by: userId || null,
    created_at: new Date().toISOString(),
  };
  store.attendance.sessions.push(session);

  const saved = marks.map((mark) => {
    const record = {
      id: `att-${store.attendance.records.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      institution_id: institutionId,
      session_id: session.id,
      student_id: mark.student_id || mark.id,
      student_name: mark.student_name || mark.student || 'Student',
      status: mark.status || 'present',
      marked_at: new Date().toISOString(),
      date,
      group_id: groupId,
      session_type: sessionType,
    };
    store.attendance.records.push(record);
    return record;
  });

  await persistAttendance(institutionId);
  try {
    await analyticsService.invalidateAnalyticsCache(institutionId);
  } catch (_error) {
    // Analytics cache is optional.
  }
  await logAudit({
    userId,
    action: 'CREATE',
    resourceType: 'attendance_session',
    resourceId: session.id,
    newValues: { session, count: saved.length },
    ip,
  });

  return { session, records: saved, count: saved.length };
};

const getReport = async ({ institutionId, from, to, groupId }) => {
  await hydrateAttendance(institutionId);
  const records = store.attendance.records.filter((item) => {
    if (item.institution_id !== institutionId) {
      return false;
    }
    if (groupId && String(item.group_id || '') !== String(groupId)) {
      return false;
    }
    const day = String(item.date || item.marked_at || '').slice(0, 10);
    if (from && day && day < from) {
      return false;
    }
    if (to && day && day > to) {
      return false;
    }
    return true;
  });
  const grouped = records.reduce((acc, record) => {
    if (!acc[record.student_id]) {
      acc[record.student_id] = {
        id: record.student_id,
        student: record.student_name,
        days: 0,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
      };
    }
    acc[record.student_id].days += 1;
    const status = record.status || 'present';
    if (acc[record.student_id][status] === undefined) {
      acc[record.student_id][status] = 0;
    }
    acc[record.student_id][status] += 1;
    return acc;
  }, {});

  return Object.values(grouped).map((item) => ({
    ...item,
    rate: item.days ? Math.round(((item.present + item.late) / item.days) * 100) : 0,
  }));
};

module.exports = {
  markAttendance,
  closeSession,
  getToday,
  getReport,
  submitSession,
  hydrateAttendance,
};
