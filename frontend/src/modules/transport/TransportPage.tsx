import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import PageLoader from '../../components/ui/PageLoader';
import Select from '../../components/ui/Select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { useAuthStore } from '../../store/authStore';
import PageHeader from '../shared/PageHeader';

interface TransportOverview {
  vehicles: Array<{
    id: string;
    name: string;
    plate_number?: string;
    route?: string;
    driver_name?: string;
    capacity?: number;
    status?: string;
  }>;
  routes: Array<{
    id: string;
    name: string;
    shift?: string;
    stops?: string[];
    status?: string;
  }>;
  drivers: Array<{
    id: string;
    name: string;
    phone?: string;
    license_number?: string;
    status?: string;
  }>;
  metrics: {
    active_routes: number;
    vehicles: number;
    pickup_points: number;
    drivers: number;
  };
}

const TransportPage = () => {
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.role);
  const canManage = role === 'institution_admin' || role === 'super_admin';
  const institutionId =
    useAuthStore((state) => state.tenantContext?.id || state.institution?.id || null);
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [routeOpen, setRouteOpen] = useState(false);
  const [driverOpen, setDriverOpen] = useState(false);
  const [vehicleForm, setVehicleForm] = useState({
    name: '',
    plate_number: '',
    route: '',
    driver_name: '',
    capacity: '30',
  });
  const [routeForm, setRouteForm] = useState({
    name: '',
    shift: 'morning',
    stops_text: '',
  });
  const [driverForm, setDriverForm] = useState({
    name: '',
    phone: '',
    license_number: '',
  });

  const overviewQuery = useQuery<TransportOverview>({
    queryKey: ['transport-overview', institutionId],
    queryFn: () => eduovaApi.transport.overview(),
    enabled: Boolean(institutionId),
  });

  const overview = overviewQuery.data;
  const metrics = overview?.metrics || {
    active_routes: 0,
    vehicles: 0,
    pickup_points: 0,
    drivers: 0,
  };

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['transport-overview', institutionId] });
  };

  const saveVehicle = useMutation({
    mutationFn: () =>
      eduovaApi.transport.saveVehicle({
        ...vehicleForm,
        capacity: Number(vehicleForm.capacity || 0),
      }),
    onSuccess: async () => {
      toast.success('Vehicle saved.');
      setVehicleOpen(false);
      setVehicleForm({ name: '', plate_number: '', route: '', driver_name: '', capacity: '30' });
      await invalidate();
    },
    onError: () => toast.error('Unable to save vehicle.'),
  });

  const saveRoute = useMutation({
    mutationFn: () => eduovaApi.transport.saveRoute(routeForm),
    onSuccess: async () => {
      toast.success('Route saved.');
      setRouteOpen(false);
      setRouteForm({ name: '', shift: 'morning', stops_text: '' });
      await invalidate();
    },
    onError: () => toast.error('Unable to save route.'),
  });

  const saveDriver = useMutation({
    mutationFn: () => eduovaApi.transport.saveDriver(driverForm),
    onSuccess: async () => {
      toast.success('Driver saved.');
      setDriverOpen(false);
      setDriverForm({ name: '', phone: '', license_number: '' });
      await invalidate();
    },
    onError: () => toast.error('Unable to save driver.'),
  });

  const vehicles = useMemo<TransportOverview['vehicles']>(
    () => overview?.vehicles || [],
    [overview?.vehicles]
  );
  const routes = useMemo<TransportOverview['routes']>(
    () => overview?.routes || [],
    [overview?.routes]
  );
  const drivers = useMemo<TransportOverview['drivers']>(
    () => overview?.drivers || [],
    [overview?.drivers]
  );

  if (overviewQuery.isLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transport"
        description="Manage routes, vehicles, drivers, and pickup points for the school fleet."
      />

      <div className="grid gap-4 md:grid-cols-4">
        <Card title="Active routes">
          <p className="text-3xl font-semibold text-brand-navy">{metrics.active_routes}</p>
        </Card>
        <Card title="Vehicles">
          <p className="text-3xl font-semibold text-brand-navy">{metrics.vehicles}</p>
        </Card>
        <Card title="Pickup points">
          <p className="text-3xl font-semibold text-brand-navy">{metrics.pickup_points}</p>
        </Card>
        <Card title="Drivers">
          <p className="text-3xl font-semibold text-brand-navy">{metrics.drivers}</p>
        </Card>
      </div>

      <Tabs defaultValue="vehicles">
        <TabsList>
          <TabsTrigger value="vehicles">Vehicles</TabsTrigger>
          <TabsTrigger value="routes">Routes</TabsTrigger>
          <TabsTrigger value="drivers">Drivers</TabsTrigger>
        </TabsList>

        <TabsContent value="vehicles" className="mt-4 space-y-4">
          {canManage ? (
            <div className="flex justify-end">
              <Button onClick={() => setVehicleOpen(true)}>Add vehicle</Button>
            </div>
          ) : null}
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['Name', 'Plate', 'Route', 'Driver', 'Capacity', 'Status'].map((label) => (
                    <th key={label} className="px-4 py-3 text-left font-semibold uppercase text-slate-600">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vehicles.map((item: TransportOverview['vehicles'][number]) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-semibold text-brand-navy">{item.name}</td>
                    <td className="px-4 py-3">{item.plate_number || '—'}</td>
                    <td className="px-4 py-3">{item.route || '—'}</td>
                    <td className="px-4 py-3">{item.driver_name || '—'}</td>
                    <td className="px-4 py-3">{item.capacity || 0}</td>
                    <td className="px-4 py-3">
                      <Badge variant="info">{item.status || 'active'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="routes" className="mt-4 space-y-4">
          {canManage ? (
            <div className="flex justify-end">
              <Button onClick={() => setRouteOpen(true)}>Add route</Button>
            </div>
          ) : null}
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['Route', 'Shift', 'Stops', 'Status'].map((label) => (
                    <th key={label} className="px-4 py-3 text-left font-semibold uppercase text-slate-600">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {routes.map((item: TransportOverview['routes'][number]) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-semibold text-brand-navy">{item.name}</td>
                    <td className="px-4 py-3 capitalize">{item.shift}</td>
                    <td className="px-4 py-3">{(item.stops || []).join(', ') || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge variant="info">{item.status || 'active'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="drivers" className="mt-4 space-y-4">
          {canManage ? (
            <div className="flex justify-end">
              <Button onClick={() => setDriverOpen(true)}>Add driver</Button>
            </div>
          ) : null}
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['Name', 'Phone', 'License', 'Status'].map((label) => (
                    <th key={label} className="px-4 py-3 text-left font-semibold uppercase text-slate-600">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drivers.map((item: TransportOverview['drivers'][number]) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-semibold text-brand-navy">{item.name}</td>
                    <td className="px-4 py-3">{item.phone || '—'}</td>
                    <td className="px-4 py-3">{item.license_number || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge variant="info">{item.status || 'active'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>

      <Modal open={vehicleOpen} onOpenChange={setVehicleOpen} title="Add vehicle">
        <div className="space-y-4">
          <Input label="Name" value={vehicleForm.name} onChange={(event) => setVehicleForm((c) => ({ ...c, name: event.target.value }))} />
          <Input label="Plate number" value={vehicleForm.plate_number} onChange={(event) => setVehicleForm((c) => ({ ...c, plate_number: event.target.value }))} />
          <Input label="Route" value={vehicleForm.route} onChange={(event) => setVehicleForm((c) => ({ ...c, route: event.target.value }))} />
          <Input label="Driver" value={vehicleForm.driver_name} onChange={(event) => setVehicleForm((c) => ({ ...c, driver_name: event.target.value }))} />
          <Input label="Capacity" type="number" value={vehicleForm.capacity} onChange={(event) => setVehicleForm((c) => ({ ...c, capacity: event.target.value }))} />
          <Button onClick={() => saveVehicle.mutate()} loading={saveVehicle.isPending} disabled={!vehicleForm.name}>
            Save vehicle
          </Button>
        </div>
      </Modal>

      <Modal open={routeOpen} onOpenChange={setRouteOpen} title="Add route">
        <div className="space-y-4">
          <Input label="Route name" value={routeForm.name} onChange={(event) => setRouteForm((c) => ({ ...c, name: event.target.value }))} />
          <Select label="Shift" value={routeForm.shift} onChange={(event) => setRouteForm((c) => ({ ...c, shift: event.target.value }))}>
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
            <option value="evening">Evening</option>
          </Select>
          <Input
            label="Stops (comma separated)"
            value={routeForm.stops_text}
            onChange={(event) => setRouteForm((c) => ({ ...c, stops_text: event.target.value }))}
          />
          <Button onClick={() => saveRoute.mutate()} loading={saveRoute.isPending} disabled={!routeForm.name}>
            Save route
          </Button>
        </div>
      </Modal>

      <Modal open={driverOpen} onOpenChange={setDriverOpen} title="Add driver">
        <div className="space-y-4">
          <Input label="Name" value={driverForm.name} onChange={(event) => setDriverForm((c) => ({ ...c, name: event.target.value }))} />
          <Input label="Phone" value={driverForm.phone} onChange={(event) => setDriverForm((c) => ({ ...c, phone: event.target.value }))} />
          <Input label="License number" value={driverForm.license_number} onChange={(event) => setDriverForm((c) => ({ ...c, license_number: event.target.value }))} />
          <Button onClick={() => saveDriver.mutate()} loading={saveDriver.isPending} disabled={!driverForm.name}>
            Save driver
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default TransportPage;
