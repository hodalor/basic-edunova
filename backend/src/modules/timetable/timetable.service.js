const { store } = require('../../shared/store/runtime-store');
const { readSchoolSettings, writeSchoolSettings } = require('../../shared/services/mongo-directory');

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const PERIODS = ['8:00', '9:00', '10:00', '11:00', '12:00', '13:00'];

const ensureStore = () => {
  store.timetableState = store.timetableState || { slots: [], assignments: [] };
  store.timetableState.slots = store.timetableState.slots || [];
  store.timetableState.assignments = store.timetableState.assignments || [];
  return store.timetableState;
};

const hydrate = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  const saved = settings.timetable || {};
  (saved.slots || []).forEach((item) => {
    if (!state.slots.some((current) => current.id === item.id)) {
      state.slots.push(item);
    }
  });
  (saved.assignments || []).forEach((item) => {
    if (!state.assignments.some((current) => current.id === item.id)) {
      state.assignments.push(item);
    }
  });
  return state;
};

const persist = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  settings.timetable = {
    slots: state.slots.filter((item) => item.institution_id === institutionId),
    assignments: state.assignments.filter((item) => item.institution_id === institutionId),
  };
  await writeSchoolSettings(institutionId, settings);
};

const listGrid = async ({ institutionId, groupId, teacherId }) => {
  const state = await hydrate(institutionId);
  return state.slots
    .filter((item) => item.institution_id === institutionId)
    .filter((item) => !groupId || String(item.group_id) === String(groupId))
    .filter((item) => !teacherId || String(item.teacher_id) === String(teacherId))
    .map((item) => ({
      id: item.id,
      day: item.day,
      period: item.period,
      subject: item.subject_name,
      teacher: item.teacher_name || 'Unassigned',
      room: item.room || '',
      group_id: item.group_id,
      group_name: item.group_name,
      subject_id: item.subject_id,
      teacher_id: item.teacher_id,
    }));
};

const listAssignments = async ({ institutionId }) => {
  const state = await hydrate(institutionId);
  return state.assignments.filter((item) => item.institution_id === institutionId);
};

const saveAssignment = async ({ institutionId, payload }) => {
  const state = await hydrate(institutionId);
  const teacherId = payload.teacher_id;
  const groupId = payload.group_id;
  const subjectId = payload.subject_id;
  if (!teacherId || !groupId || !subjectId) {
    throw Object.assign(new Error('Teacher, class, and subject are required.'), { statusCode: 400 });
  }

  const existing = state.assignments.find(
    (item) =>
      item.institution_id === institutionId &&
      String(item.teacher_id) === String(teacherId) &&
      String(item.group_id) === String(groupId) &&
      String(item.subject_id) === String(subjectId)
  );
  if (existing) {
    existing.teacher_name = payload.teacher_name || existing.teacher_name;
    existing.group_name = payload.group_name || existing.group_name;
    existing.subject_name = payload.subject_name || existing.subject_name;
    await persist(institutionId);
    return existing;
  }

  const record = {
    id: `tta-${Date.now().toString(36)}`,
    institution_id: institutionId,
    teacher_id: teacherId,
    teacher_name: payload.teacher_name || 'Teacher',
    group_id: groupId,
    group_name: payload.group_name || 'Class',
    subject_id: subjectId,
    subject_name: payload.subject_name || 'Subject',
    created_at: new Date().toISOString(),
  };
  state.assignments.push(record);
  await persist(institutionId);
  return record;
};

const deleteAssignment = async ({ institutionId, assignmentId }) => {
  const state = await hydrate(institutionId);
  state.assignments = state.assignments.filter(
    (item) => !(item.institution_id === institutionId && item.id === assignmentId)
  );
  await persist(institutionId);
  return { id: assignmentId, deleted: true };
};

const publishTimetable = async ({ institutionId, payload }) => {
  const state = await hydrate(institutionId);
  const groupId = payload.group_id;
  if (!groupId) {
    throw Object.assign(new Error('Select a class before publishing the timetable.'), { statusCode: 400 });
  }
  const slots = Array.isArray(payload.slots) ? payload.slots : [];
  state.slots = state.slots.filter(
    (item) => !(item.institution_id === institutionId && String(item.group_id) === String(groupId))
  );
  slots.forEach((slot, index) => {
    state.slots.push({
      id: `tts-${Date.now().toString(36)}-${index}`,
      institution_id: institutionId,
      group_id: groupId,
      group_name: payload.group_name || slot.group_name || 'Class',
      day: slot.day,
      period: slot.period,
      subject_id: slot.subject_id || null,
      subject_name: slot.subject || slot.subject_name || 'Subject',
      teacher_id: slot.teacher_id || null,
      teacher_name: slot.teacher || slot.teacher_name || 'Unassigned',
      room: slot.room || '',
      updated_at: new Date().toISOString(),
    });
  });
  await persist(institutionId);
  return listGrid({ institutionId, groupId });
};

const generateDraft = async ({ institutionId, payload }) => {
  await hydrate(institutionId);
  const subjects = Array.isArray(payload.subjects) ? payload.subjects : [];
  const slots = [];
  let dayIndex = 0;
  let periodIndex = 0;
  subjects.forEach((subject) => {
    const periodsNeeded = Math.max(1, Number(subject.periods || 1));
    for (let i = 0; i < periodsNeeded; i += 1) {
      slots.push({
        day: DAYS[dayIndex % DAYS.length],
        period: PERIODS[periodIndex % PERIODS.length],
        subject: subject.subject || subject.subject_name,
        subject_id: subject.id || subject.subject_id || null,
        teacher: subject.teacher || subject.teacher_name || 'Unassigned',
        teacher_id: subject.teacher_id || null,
        room: subject.room || 'Room TBD',
      });
      periodIndex += 1;
      if (periodIndex >= PERIODS.length) {
        periodIndex = 0;
        dayIndex += 1;
      }
    }
  });
  return { days: DAYS, periods: PERIODS, slots };
};

module.exports = {
  DAYS,
  PERIODS,
  listGrid,
  listAssignments,
  saveAssignment,
  deleteAssignment,
  publishTimetable,
  generateDraft,
  listTimetable: async () => ensureStore().slots,
};
