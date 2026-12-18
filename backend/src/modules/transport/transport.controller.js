const transportService = require('./transport.service');

const wrap = (handler) => async (req, res) =>
  res.json({
    success: true,
    data: await handler(req),
  });

module.exports = {
  overview: wrap((req) => transportService.overview({ institutionId: req.institutionId })),
  listVehicles: wrap((req) =>
    transportService.listVehicles({
      institutionId: req.institutionId,
    })
  ),
  saveVehicle: async (req, res) => {
    const data = await transportService.saveVehicle({
      institutionId: req.institutionId,
      payload: req.body,
    });
    res.status(201).json({ success: true, data });
  },
  saveRoute: async (req, res) => {
    const data = await transportService.saveRoute({
      institutionId: req.institutionId,
      payload: req.body,
    });
    res.status(201).json({ success: true, data });
  },
  saveDriver: async (req, res) => {
    const data = await transportService.saveDriver({
      institutionId: req.institutionId,
      payload: req.body,
    });
    res.status(201).json({ success: true, data });
  },
  getVehicleLocation: wrap((req) =>
    transportService.getVehicleLocation({
      institutionId: req.institutionId,
      vehicleId: req.params.vehicleId,
    })
  ),
  updateGpsLocation: wrap((req) =>
    transportService.updateGpsLocation({
      institutionId: req.institutionId,
      vehicleId: req.params.vehicleId,
      payload: req.body,
      userId: req.user.id,
      ip: req.ip,
    })
  ),
};
