const { store } = require('../../shared/store/runtime-store');
const { readSchoolSettings, writeSchoolSettings } = require('../../shared/services/mongo-directory');

const ensureStore = () => {
  store.discipline = store.discipline || { incidents: [] };
  store.discipline.incidents = store.discipline.incidents || [];
  return store.discipline;
};

const hydrate = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  (settings.discipline?.incidents || []).forEach((item) => {
    if (!state.incidents.some((current) => current.id === item.id)) {
      state.incidents.push(item);
    }
  });
  return state;
};

const persist = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  settings.discipline = {
    incidents: state.incidents.filter((item) => item.institution_id === institutionId),
  };
  await writeSchoolSettings(institutionId, settings);
};

const listIncidents = async ({ institutionId, studentId }) => {
  const state = await hydrate(institutionId);
  return state.incidents
    .filter((item) => item.institution_id === institutionId)
    .filter((item) => !studentId || String(item.student_id) === String(studentId))
    .slice()
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
};

const createIncident = async ({ institutionId, payload, userId }) => {
  const state = await hydrate(institutionId);
  const studentId = payload.student_id;
  if (!studentId) {
    throw Object.assign(new Error('Select a student for this incident.'), { statusCode: 400 });
  }
  const title = String(payload.title || payload.category || '').trim();
  if (!title) {
    throw Object.assign(new Error('Incident title is required.'), { statusCode: 400 });
  }

  const student =
    (store.students.profiles || []).find(
      (item) => item.institution_id === institutionId && String(item.id) === String(studentId)
    ) || null;

  const record = {
    id: `dsc-${Date.now().toString(36)}`,
    institution_id: institutionId,
    student_id: studentId,
    student_name:
      payload.student_name ||
      student?.name ||
      student?.full_name ||
      `${student?.first_name || ''} ${student?.last_name || ''}`.trim() ||
      'Student',
    category: payload.category || 'behaviour',
    title,
    description: payload.description || '',
    action_taken: payload.action_taken || '',
    status: payload.status || 'open',
    severity: payload.severity || 'medium',
    recorded_by: userId || null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  state.incidents.unshift(record);
  await persist(institutionId);
  return record;
};

const updateIncident = async ({ institutionId, incidentId, payload }) => {
  const state = await hydrate(institutionId);
  const record = state.incidents.find(
    (item) => item.institution_id === institutionId && item.id === incidentId
  );
  if (!record) {
    throw Object.assign(new Error('Discipline incident not found.'), { statusCode: 404 });
  }
  ['title', 'description', 'action_taken', 'status', 'severity', 'category'].forEach((key) => {
    if (payload[key] !== undefined) {
      record[key] = payload[key];
    }
  });
  record.updated_at = new Date().toISOString();
  await persist(institutionId);
  return record;
};

module.exports = {
  listIncidents,
  createIncident,
  updateIncident,
};
