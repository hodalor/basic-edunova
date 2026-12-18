const { logAudit } = require('../../shared/services/audit-log.service');
const { store } = require('../../shared/store/runtime-store');
const socketService = require('../notifications/socket.service');
const { readSchoolSettings, writeSchoolSettings } = require('../../shared/services/mongo-directory');

const ensureStore = () => {
  store.transport = store.transport || {};
  store.transport.vehicles = store.transport.vehicles || [];
  store.transport.routes = store.transport.routes || [];
  store.transport.drivers = store.transport.drivers || [];
  return store.transport;
};

const hydrate = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  const saved = settings.transport || {};
  ['vehicles', 'routes', 'drivers'].forEach((key) => {
    (saved[key] || []).forEach((item) => {
      if (!state[key].some((current) => current.id === item.id)) {
        state[key].push(item);
      }
    });
  });
  return state;
};

const persist = async (institutionId) => {
  const state = ensureStore();
  const settings = (await readSchoolSettings(institutionId)) || {};
  settings.transport = {
    vehicles: state.vehicles.filter((item) => item.institution_id === institutionId),
    routes: state.routes.filter((item) => item.institution_id === institutionId),
    drivers: state.drivers.filter((item) => item.institution_id === institutionId),
  };
  await writeSchoolSettings(institutionId, settings);
};

const overview = async ({ institutionId }) => {
  const state = await hydrate(institutionId);
  const vehicles = state.vehicles.filter((item) => item.institution_id === institutionId);
  const routes = state.routes.filter((item) => item.institution_id === institutionId);
  const drivers = state.drivers.filter((item) => item.institution_id === institutionId);
  return {
    vehicles,
    routes,
    drivers,
    metrics: {
      active_routes: routes.filter((item) => item.status !== 'inactive').length,
      vehicles: vehicles.length,
      pickup_points: routes.reduce((sum, item) => sum + (item.stops?.length || 0), 0),
      drivers: drivers.length,
    },
  };
};

const listVehicles = async ({ institutionId }) => {
  const state = await hydrate(institutionId);
  return state.vehicles.filter((vehicle) => vehicle.institution_id === institutionId);
};

const saveVehicle = async ({ institutionId, payload }) => {
  const state = await hydrate(institutionId);
  const name = String(payload.name || '').trim();
  if (!name) {
    throw Object.assign(new Error('Vehicle name is required.'), { statusCode: 400 });
  }
  const record = {
    id: payload.id || `veh-${Date.now().toString(36)}`,
    institution_id: institutionId,
    vehicle_id: payload.id || `veh-${Date.now().toString(36)}`,
    name,
    plate_number: payload.plate_number || '',
    route_id: payload.route_id || null,
    route: payload.route || '',
    driver_id: payload.driver_id || null,
    driver_name: payload.driver_name || '',
    capacity: Number(payload.capacity || 0),
    lat: Number(payload.lat || 0),
    lng: Number(payload.lng || 0),
    speed: Number(payload.speed || 0),
    next_stop: payload.next_stop || '',
    eta: payload.eta || '',
    status: payload.status || 'active',
    updated_at: new Date().toISOString(),
  };
  const index = state.vehicles.findIndex(
    (item) => item.institution_id === institutionId && item.id === record.id
  );
  if (index >= 0) {
    state.vehicles[index] = { ...state.vehicles[index], ...record };
  } else {
    state.vehicles.push(record);
  }
  await persist(institutionId);
  return record;
};

const saveRoute = async ({ institutionId, payload }) => {
  const state = await hydrate(institutionId);
  const name = String(payload.name || '').trim();
  if (!name) {
    throw Object.assign(new Error('Route name is required.'), { statusCode: 400 });
  }
  const stops = String(payload.stops_text || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const record = {
    id: payload.id || `rte-${Date.now().toString(36)}`,
    institution_id: institutionId,
    name,
    shift: payload.shift || 'morning',
    stops,
    status: payload.status || 'active',
    updated_at: new Date().toISOString(),
  };
  const index = state.routes.findIndex(
    (item) => item.institution_id === institutionId && item.id === record.id
  );
  if (index >= 0) {
    state.routes[index] = { ...state.routes[index], ...record };
  } else {
    state.routes.push(record);
  }
  await persist(institutionId);
  return record;
};

const saveDriver = async ({ institutionId, payload }) => {
  const state = await hydrate(institutionId);
  const name = String(payload.name || '').trim();
  if (!name) {
    throw Object.assign(new Error('Driver name is required.'), { statusCode: 400 });
  }
  const record = {
    id: payload.id || `drv-${Date.now().toString(36)}`,
    institution_id: institutionId,
    name,
    phone: payload.phone || '',
    license_number: payload.license_number || '',
    vehicle_id: payload.vehicle_id || null,
    status: payload.status || 'active',
    updated_at: new Date().toISOString(),
  };
  const index = state.drivers.findIndex(
    (item) => item.institution_id === institutionId && item.id === record.id
  );
  if (index >= 0) {
    state.drivers[index] = { ...state.drivers[index], ...record };
  } else {
    state.drivers.push(record);
  }
  await persist(institutionId);
  return record;
};

const getVehicleLocation = async ({ institutionId, vehicleId }) => {
  const state = await hydrate(institutionId);
  const vehicle = state.vehicles.find(
    (item) =>
      item.institution_id === institutionId &&
      (item.vehicle_id === vehicleId || item.id === vehicleId)
  );
  if (!vehicle) {
    throw Object.assign(new Error('Vehicle not found.'), { statusCode: 404 });
  }
  return vehicle;
};

const updateGpsLocation = async ({ institutionId, vehicleId, payload, userId, ip }) => {
  const vehicle = await getVehicleLocation({ institutionId, vehicleId });
  const previous = { ...vehicle };

  vehicle.lat = Number(payload.lat);
  vehicle.lng = Number(payload.lng);
  vehicle.speed = Number(payload.speed || vehicle.speed || 0);
  vehicle.next_stop = payload.next_stop || vehicle.next_stop;
  vehicle.eta = payload.eta || vehicle.eta;
  vehicle.updated_at = new Date().toISOString();

  socketService.emitBusLocationUpdate({
    vehicleId: vehicle.vehicle_id || vehicle.id,
    payload: {
      vehicle_id: vehicle.vehicle_id || vehicle.id,
      lat: vehicle.lat,
      lng: vehicle.lng,
      speed: vehicle.speed,
      next_stop: vehicle.next_stop,
      eta: vehicle.eta,
      updated_at: vehicle.updated_at,
      student_stop: vehicle.student_stop,
    },
  });

  await persist(institutionId);
  await logAudit({
    userId,
    action: 'UPDATE',
    resourceType: 'transport_vehicle_gps',
    resourceId: vehicle.vehicle_id || vehicle.id,
    oldValues: previous,
    newValues: vehicle,
    ip,
  });

  return vehicle;
};

module.exports = {
  overview,
  listVehicles,
  saveVehicle,
  saveRoute,
  saveDriver,
  getVehicleLocation,
  updateGpsLocation,
};
