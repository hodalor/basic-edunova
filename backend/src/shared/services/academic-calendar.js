const { store } = require('../store/runtime-store');
const { readSchoolSettings, writeSchoolSettings } = require('./mongo-directory');

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const structure = () => {
  store.academics.structure.groups = store.academics.structure.groups || [];
  store.academics.structure.periods = store.academics.structure.periods || [];
  store.academics.structure.offerings = store.academics.structure.offerings || [];
  store.academics.structure.intakes = store.academics.structure.intakes || [];
  store.academics.structure.calendars = store.academics.structure.calendars || [];
  store.academics.structure.progression_rules = store.academics.structure.progression_rules || [];
  return store.academics.structure;
};

const termKey = (period) =>
  `${String(period.name || '').trim().toLowerCase()}|${Number(period.sequence || 1)}`;

const money = (value, fallback = 0) => {
  if (value === '' || value === null || value === undefined) {
    return fallback;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : fallback;
};

const shiftDate = (value, years) => {
  if (!value || !years) {
    return value || null;
  }
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  date.setFullYear(date.getFullYear() + years);
  return date.toISOString().slice(0, 10);
};

const replaceId = (collection, field, idMap) => {
  (collection || []).forEach((item) => {
    const next = idMap.get(String(item[field] || ''));
    if (next) {
      item[field] = next;
    }
  });
};

const sharedTerms = (institutionId) =>
  structure()
    .periods.filter((item) => item.institution_id === institutionId && !item.group_id)
    .slice()
    .sort((a, b) => Number(a.sequence || 0) - Number(b.sequence || 0));

const calendarsFor = (institutionId) =>
  structure()
    .calendars.filter((item) => item.institution_id === institutionId)
    .slice()
    .sort((a, b) => Number(a.year || 0) - Number(b.year || 0));

const currentCalendar = (institutionId, year) => {
  const calendars = calendarsFor(institutionId);
  if (year) {
    return calendars.find((item) => Number(item.year) === Number(year)) || null;
  }
  const today = new Date().toISOString().slice(0, 10);
  return (
    calendars.find(
      (item) => item.status !== 'closed' && item.start_date && item.end_date && item.start_date <= today && item.end_date >= today
    ) ||
    calendars.find((item) => item.status === 'active') ||
    calendars[calendars.length - 1] ||
    null
  );
};

const emptySlot = (term) => ({
  term_id: term.id,
  start_date: null,
  end_date: null,
  status: term.status || 'planned',
  registration_open: Boolean(term.registration_open),
  base_fee_amount: money(term.base_fee_amount),
  minimum_payment_percent: money(term.minimum_payment_percent),
  late_registration_penalty: money(term.late_registration_penalty),
  penalty_deadline: term.penalty_deadline || null,
});

const ensureCalendarForYear = (institutionId, year) => {
  const numericYear = Number(year || new Date().getFullYear());
  const calendars = structure().calendars;
  let calendar = calendars.find(
    (item) => item.institution_id === institutionId && Number(item.year) === numericYear
  );
  if (!calendar) {
    const previous = calendarsFor(institutionId)
      .filter((item) => Number(item.year) < numericYear)
      .pop();
    const yearGap = previous ? numericYear - Number(previous.year) : 0;
    calendar = {
      id: `cal-${numericYear}-${String(institutionId).slice(-6)}`,
      institution_id: institutionId,
      name: String(numericYear),
      year: numericYear,
      start_date: previous ? shiftDate(previous.start_date, yearGap) : `${numericYear}-01-01`,
      end_date: previous ? shiftDate(previous.end_date, yearGap) : `${numericYear}-12-31`,
      status: 'active',
      terms: sharedTerms(institutionId).map((term) => {
        const previousSlot = previous?.terms?.find((slot) => slot.term_id === term.id);
        if (!previousSlot) {
          return emptySlot(term);
        }
        return {
          ...previousSlot,
          start_date: shiftDate(previousSlot.start_date, yearGap),
          end_date: shiftDate(previousSlot.end_date, yearGap),
          penalty_deadline: shiftDate(previousSlot.penalty_deadline, yearGap),
          status: 'planned',
        };
      }),
    };
    calendars.push(calendar);
  }

  sharedTerms(institutionId).forEach((term) => {
    if (!calendar.terms.some((slot) => slot.term_id === term.id)) {
      calendar.terms.push(emptySlot(term));
    }
  });
  return calendar;
};

const decorate = (term, calendar) => {
  const slot = calendar?.terms?.find((item) => item.term_id === term.id);
  if (!slot) {
    return { ...term, group_id: null, calendar_id: calendar?.id || null, calendar_year: calendar?.year || null };
  }
  return {
    ...term,
    group_id: null,
    calendar_id: calendar.id,
    calendar_year: calendar.year,
    start_date: slot.start_date,
    end_date: slot.end_date,
    status: slot.status || term.status,
    registration_open: Boolean(slot.registration_open),
    base_fee_amount: money(slot.base_fee_amount, money(term.base_fee_amount)),
    minimum_payment_percent: money(slot.minimum_payment_percent, money(term.minimum_payment_percent)),
    late_registration_penalty: money(slot.late_registration_penalty, money(term.late_registration_penalty)),
    penalty_deadline: slot.penalty_deadline || null,
  };
};

const liftDatesIntoCalendar = (institutionId, term) => {
  if (!term.start_date) {
    return;
  }
  const year = Number(String(term.start_date).slice(0, 4));
  if (!year) {
    return;
  }
  const calendar = ensureCalendarForYear(institutionId, year);
  const slot = calendar.terms.find((item) => item.term_id === term.id) || emptySlot(term);
  if (!calendar.terms.includes(slot)) {
    calendar.terms.push(slot);
  }
  if (!slot.start_date) {
    slot.start_date = term.start_date;
    slot.end_date = term.end_date || null;
    slot.base_fee_amount = money(term.base_fee_amount);
    slot.minimum_payment_percent = money(term.minimum_payment_percent);
    slot.late_registration_penalty = money(term.late_registration_penalty);
    slot.penalty_deadline = term.penalty_deadline || null;
    slot.status = term.status || slot.status;
    slot.registration_open = Boolean(term.registration_open);
  }
  term.start_date = null;
  term.end_date = null;
};

const collapseTerms = (institutionId) => {
  const academics = structure();
  const owned = academics.periods.filter((item) => item.institution_id === institutionId);
  const grouped = new Map();
  owned.forEach((period) => {
    const key = termKey(period);
    grouped.set(key, [...(grouped.get(key) || []), period]);
  });

  const idMap = new Map();
  grouped.forEach((items) => {
    const canonical = items.find((item) => !item.group_id) || items[0];
    canonical.group_id = null;
    items.forEach((item) => {
      if (item.id !== canonical.id) {
        idMap.set(String(item.id), canonical.id);
      }
      if (item.start_date && !canonical.start_date) {
        canonical.start_date = item.start_date;
        canonical.end_date = item.end_date;
        canonical.base_fee_amount = item.base_fee_amount;
        canonical.minimum_payment_percent = item.minimum_payment_percent;
        canonical.late_registration_penalty = item.late_registration_penalty;
        canonical.penalty_deadline = item.penalty_deadline;
        canonical.status = item.status || canonical.status;
        canonical.registration_open = item.registration_open;
      }
    });
  });

  if (idMap.size) {
    academics.periods = academics.periods.filter(
      (item) => item.institution_id !== institutionId || !idMap.has(String(item.id))
    );
    replaceId(academics.offerings, 'period_id', idMap);
    replaceId(store.students.profiles, 'current_period_id', idMap);
    replaceId(store.finance.invoices, 'period_id', idMap);
    academics.calendars.forEach((calendar) => {
      if (calendar.institution_id !== institutionId) {
        return;
      }
      calendar.terms = (calendar.terms || []).map((slot) => ({
        ...slot,
        term_id: idMap.get(String(slot.term_id)) || slot.term_id,
      }));
    });
  }

  sharedTerms(institutionId).forEach((term) => liftDatesIntoCalendar(institutionId, term));
};

const applySlot = (slot, payload) => {
  if (payload.start_date !== undefined) slot.start_date = payload.start_date || null;
  if (payload.end_date !== undefined) slot.end_date = payload.end_date || null;
  if (payload.status) slot.status = payload.status;
  if (payload.registration_open !== undefined) slot.registration_open = Boolean(payload.registration_open);
  if (payload.base_fee_amount !== undefined) slot.base_fee_amount = money(payload.base_fee_amount);
  if (payload.minimum_payment_percent !== undefined) {
    slot.minimum_payment_percent = money(payload.minimum_payment_percent);
  }
  if (payload.late_registration_penalty !== undefined) {
    slot.late_registration_penalty = money(payload.late_registration_penalty);
  }
  if (payload.penalty_deadline !== undefined) slot.penalty_deadline = payload.penalty_deadline || null;
};

const writeDates = (institutionId, term, payload) => {
  const hasDates = ['start_date', 'end_date', 'base_fee_amount', 'minimum_payment_percent', 'late_registration_penalty', 'penalty_deadline'].some(
    (key) => payload[key] !== undefined && payload[key] !== null && payload[key] !== ''
  );
  if (!hasDates && payload.registration_open === undefined && !payload.status) {
    return currentCalendar(institutionId);
  }
  const year = payload.start_date ? Number(String(payload.start_date).slice(0, 4)) : currentCalendar(institutionId)?.year;
  const calendar = ensureCalendarForYear(institutionId, year || new Date().getFullYear());
  const slot = calendar.terms.find((item) => item.term_id === term.id);
  applySlot(slot, payload);
  return calendar;
};

const saveTerm = ({ institutionId, payload }) => {
  collapseTerms(institutionId);
  const name = String(payload.name || '').trim();
  const sequence = Number(payload.sequence || 1);
  if (!name) {
    throw Object.assign(new Error('Term name is required.'), { statusCode: 400 });
  }
  const existing = sharedTerms(institutionId).find(
    (item) => termKey(item) === termKey({ name, sequence }) || String(item.name).trim().toLowerCase() === name.toLowerCase()
  );
  if (existing) {
    if (payload.sequence) existing.sequence = sequence;
    const calendar = writeDates(institutionId, existing, payload);
    return decorate(existing, calendar);
  }

  const term = {
    id: payload.id || `prd-${structure().periods.length + 1}`,
    institution_id: institutionId,
    group_id: null,
    name,
    sequence,
    calendar_type: payload.calendar_type || 'term',
    status: 'planned',
    registration_open: false,
    start_date: null,
    end_date: null,
    base_fee_amount: 0,
    minimum_payment_percent: 0,
    late_registration_penalty: 0,
    penalty_deadline: null,
  };
  structure().periods.push(term);
  calendarsFor(institutionId).forEach((calendar) => {
    if (!calendar.terms.some((slot) => slot.term_id === term.id)) {
      calendar.terms.push(emptySlot(term));
    }
  });
  const calendar = writeDates(institutionId, term, payload);
  return decorate(term, calendar);
};

const updateTerm = ({ institutionId, periodId, payload }) => {
  collapseTerms(institutionId);
  const term = sharedTerms(institutionId).find((item) => item.id === periodId);
  if (!term) {
    throw Object.assign(new Error('Academic period not found.'), { statusCode: 404 });
  }
  if (payload.name) term.name = String(payload.name).trim();
  if (payload.sequence !== undefined && payload.sequence !== '') term.sequence = Number(payload.sequence);
  if (payload.calendar_type) term.calendar_type = payload.calendar_type;
  const calendar = writeDates(institutionId, term, payload);
  return decorate(term, calendar);
};

const deleteTerm = ({ institutionId, periodId }) => {
  collapseTerms(institutionId);
  const academics = structure();
  const term = academics.periods.find((item) => item.id === periodId && item.institution_id === institutionId);
  if (!term) {
    throw Object.assign(new Error('Academic period not found.'), { statusCode: 404 });
  }
  const removedOfferings = academics.offerings.filter(
    (item) => item.institution_id === institutionId && item.period_id === periodId
  );
  academics.periods = academics.periods.filter((item) => item.id !== periodId);
  academics.offerings = academics.offerings.filter(
    (item) => !(item.institution_id === institutionId && item.period_id === periodId)
  );
  academics.calendars.forEach((calendar) => {
    if (calendar.institution_id === institutionId) {
      calendar.terms = (calendar.terms || []).filter((slot) => slot.term_id !== periodId);
    }
  });
  return { id: periodId, deleted: true, removed_offerings: removedOfferings.length, term };
};

const saveCalendar = ({ institutionId, payload }) => {
  collapseTerms(institutionId);
  const year = Number(payload.year || new Date().getFullYear());
  if (!year) {
    throw Object.assign(new Error('Academic calendar year is required.'), { statusCode: 400 });
  }
  const calendar = ensureCalendarForYear(institutionId, year);
  calendar.name = String(payload.name || calendar.name || year).trim();
  calendar.start_date = payload.start_date || calendar.start_date;
  calendar.end_date = payload.end_date || calendar.end_date;
  calendar.status = payload.status || 'active';
  (payload.terms || []).forEach((incoming) => {
    const slot = calendar.terms.find((item) => item.term_id === incoming.term_id);
    if (slot) {
      applySlot(slot, incoming);
    }
  });
  return calendar;
};

const normalizeMonth = (value) => {
  const match = MONTHS.find((month) => month.toLowerCase() === String(value || '').trim().toLowerCase());
  if (!match) {
    throw Object.assign(new Error('Choose a month from January to December.'), { statusCode: 400 });
  }
  return match;
};

const saveIntake = ({ institutionId, payload }) => {
  collapseTerms(institutionId);
  const month = normalizeMonth(payload.month);
  const year = Number(payload.year || new Date().getFullYear());
  const shift = String(payload.shift || 'morning').trim().toLowerCase();
  const calendar = ensureCalendarForYear(institutionId, year);
  const academics = structure();
  const record = {
    id: `intake-${academics.intakes.length + 1}`,
    institution_id: institutionId,
    year,
    month,
    shift,
    class_id: payload.class_id || null,
    calendar_id: calendar.id,
    name: String(payload.name || `${year} ${month} ${shift} intake`).trim(),
  };
  academics.intakes.push(record);
  return record;
};

const activeTerm = (institutionId, year) => {
  collapseTerms(institutionId);
  const calendar = year ? ensureCalendarForYear(institutionId, year) : currentCalendar(institutionId);
  const today = new Date().toISOString().slice(0, 10);
  const terms = sharedTerms(institutionId).map((term) => decorate(term, calendar));
  return (
    terms.find((term) => term.start_date && term.end_date && term.start_date <= today && term.end_date >= today) ||
    terms.find((term) => term.registration_open) ||
    terms.find((term) => term.status === 'active') ||
    terms[0] ||
    null
  );
};

const present = async (institutionId, levelCode) => {
  await hydrateInstitution(institutionId);
  const academics = structure();
  const groups = academics.groups.filter(
    (item) => item.institution_id === institutionId && (!levelCode || item.level_code === levelCode)
  );
  const calendar = currentCalendar(institutionId);
  return {
    groups,
    periods: sharedTerms(institutionId).map((term) => decorate(term, calendar)),
    offerings: academics.offerings.filter((item) => item.institution_id === institutionId),
    progression_rules: [...academics.progression_rules],
    intakes: academics.intakes.filter((item) => item.institution_id === institutionId),
    calendars: calendarsFor(institutionId),
    current_calendar_id: calendar?.id || null,
  };
};

const mergeSavedAcademics = (institutionId, saved) => {
  if (!saved) {
    return;
  }
  const academics = structure();
  const merge = (key) => {
    academics[key] = academics[key] || [];
    (saved[key] || []).forEach((item) => {
      if (!item || !item.id) {
        return;
      }
      if (!academics[key].some((current) => String(current.id) === String(item.id))) {
        academics[key].push(item);
      }
    });
  };
  ['groups', 'periods', 'offerings', 'intakes', 'calendars'].forEach(merge);
  if (Array.isArray(saved.progression_rules) && saved.progression_rules.length) {
    academics.progression_rules = Array.from(
      new Set([...(academics.progression_rules || []), ...saved.progression_rules])
    );
  }
  collapseTerms(institutionId);
};

const hydrateInstitution = async (institutionId) => {
  const settings = (await readSchoolSettings(institutionId)) || {};
  mergeSavedAcademics(institutionId, settings.academics);
  return settings;
};

const persist = async (institutionId) => {
  const settings = await hydrateInstitution(institutionId);
  const academics = structure();
  const next = {
    groups: academics.groups.filter((item) => item.institution_id === institutionId),
    periods: academics.periods.filter((item) => item.institution_id === institutionId),
    offerings: academics.offerings.filter((item) => item.institution_id === institutionId),
    intakes: academics.intakes.filter((item) => item.institution_id === institutionId),
    calendars: academics.calendars.filter((item) => item.institution_id === institutionId),
    progression_rules: academics.progression_rules || [],
  };
  const previous = settings.academics || {};
  const prefer = (key) => {
    if (next[key].length > 0) {
      return next[key];
    }
    return Array.isArray(previous[key]) ? previous[key] : [];
  };
  settings.academics = {
    ...previous,
    groups: prefer('groups'),
    periods: prefer('periods'),
    offerings: prefer('offerings'),
    intakes: prefer('intakes'),
    calendars: prefer('calendars'),
    progression_rules:
      next.progression_rules.length > 0
        ? next.progression_rules
        : previous.progression_rules || [],
  };
  await writeSchoolSettings(institutionId, settings);
};

const restoreAll = async () => {
  for (const school of store.platform.institutions || []) {
    await hydrateInstitution(school.id);
  }
};

module.exports = {
  MONTHS,
  collapseTerms,
  sharedTerms,
  currentCalendar,
  decorate,
  saveTerm,
  updateTerm,
  deleteTerm,
  saveCalendar,
  saveIntake,
  activeTerm,
  present,
  persist,
  hydrateInstitution,
  restoreAll,
};
