import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import EmptyState from '../../components/ui/EmptyState';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import PageLoader from '../../components/ui/PageLoader';
import Select from '../../components/ui/Select';
import { useAuthStore } from '../../store/authStore';
import PageHeader from '../shared/PageHeader';

interface DisciplineIncident {
  id: string;
  student_id: string;
  student_name: string;
  category: string;
  title: string;
  description?: string;
  action_taken?: string;
  status: string;
  severity: string;
  created_at?: string;
}

interface StudentOption {
  id: string;
  name: string;
  student_number?: string;
}

const DisciplinePage = () => {
  const queryClient = useQueryClient();
  const institutionId =
    useAuthStore((state) => state.tenantContext?.id || state.institution?.id || null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    student_id: '',
    title: '',
    category: 'behaviour',
    severity: 'medium',
    description: '',
    action_taken: '',
  });

  const incidentsQuery = useQuery<DisciplineIncident[]>({
    queryKey: ['discipline-incidents', institutionId],
    queryFn: () => eduovaApi.discipline.incidents(),
    enabled: Boolean(institutionId),
  });
  const studentsQuery = useQuery({
    queryKey: ['students', institutionId],
    queryFn: () => eduovaApi.students.list(),
    enabled: Boolean(institutionId),
  });

  const incidents = useMemo<DisciplineIncident[]>(
    () => incidentsQuery.data || [],
    [incidentsQuery.data]
  );
  const students = useMemo<StudentOption[]>(() => {
    const rows = Array.isArray(studentsQuery.data) ? (studentsQuery.data as Array<Record<string, unknown>>) : [];
    return rows.map((item) => {
      const first = String(item.first_name || '');
      const last = String(item.last_name || '');
      const composed = `${first} ${last}`.trim();
      return {
        id: String(item.id || ''),
        name: String(item.name || item.full_name || composed || 'Student'),
        student_number: item.student_number ? String(item.student_number) : undefined,
      };
    });
  }, [studentsQuery.data]);

  const createIncident = useMutation({
    mutationFn: () =>
      eduovaApi.discipline.createIncident({
        ...form,
        student_name: students.find((item) => item.id === form.student_id)?.name,
      }),
    onSuccess: async () => {
      toast.success('Discipline incident recorded.');
      setOpen(false);
      setForm({
        student_id: '',
        title: '',
        category: 'behaviour',
        severity: 'medium',
        description: '',
        action_taken: '',
      });
      await queryClient.invalidateQueries({ queryKey: ['discipline-incidents', institutionId] });
    },
    onError: () => toast.error('Unable to save this incident.'),
  });

  const resolveIncident = useMutation({
    mutationFn: (id: string) => eduovaApi.discipline.updateIncident(id, { status: 'resolved' }),
    onSuccess: async () => {
      toast.success('Incident marked resolved.');
      await queryClient.invalidateQueries({ queryKey: ['discipline-incidents', institutionId] });
    },
  });

  if (incidentsQuery.isLoading || studentsQuery.isLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discipline"
        description="Record incidents, track interventions, and close cases with a clear audit trail."
        actions={<Button onClick={() => setOpen(true)}>Record Incident</Button>}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Open cases">
          <p className="text-3xl font-semibold text-brand-navy">
            {incidents.filter((item: DisciplineIncident) => item.status !== 'resolved').length}
          </p>
        </Card>
        <Card title="Resolved">
          <p className="text-3xl font-semibold text-brand-navy">
            {incidents.filter((item: DisciplineIncident) => item.status === 'resolved').length}
          </p>
        </Card>
        <Card title="Total logged">
          <p className="text-3xl font-semibold text-brand-navy">{incidents.length}</p>
        </Card>
      </div>

      {incidents.length ? (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50">
              <tr>
                {['Student', 'Incident', 'Severity', 'Status', 'Date', 'Actions'].map((label) => (
                  <th key={label} className="px-4 py-3 text-left font-semibold uppercase text-slate-600">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {incidents.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-semibold text-brand-navy">{item.student_name}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-800">{item.title}</p>
                    <p className="text-xs text-slate-500">{item.category}</p>
                  </td>
                  <td className="px-4 py-3 capitalize">{item.severity}</td>
                  <td className="px-4 py-3">
                    <Badge variant={item.status === 'resolved' ? 'success' : 'warning'}>{item.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{String(item.created_at || '').slice(0, 10)}</td>
                  <td className="px-4 py-3">
                    {item.status !== 'resolved' ? (
                      <Button size="sm" variant="secondary" onClick={() => resolveIncident.mutate(item.id)}>
                        Resolve
                      </Button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No discipline records" message="Record the first incident to start the behaviour log." />
      )}

      <Modal open={open} onOpenChange={setOpen} title="Record discipline incident">
        <div className="space-y-4">
          <Select
            label="Student"
            value={form.student_id}
            onChange={(event) => setForm((current) => ({ ...current, student_id: event.target.value }))}
          >
            <option value="">Select student</option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.name} {student.student_number ? `(${student.student_number})` : ''}
              </option>
            ))}
          </Select>
          <Input
            label="Title"
            value={form.title}
            onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Select
              label="Category"
              value={form.category}
              onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
            >
              <option value="behaviour">Behaviour</option>
              <option value="attendance">Attendance</option>
              <option value="academic">Academic</option>
              <option value="safety">Safety</option>
            </Select>
            <Select
              label="Severity"
              value={form.severity}
              onChange={(event) => setForm((current) => ({ ...current, severity: event.target.value }))}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          </div>
          <Input
            label="Description"
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
          />
          <Input
            label="Action taken"
            value={form.action_taken}
            onChange={(event) => setForm((current) => ({ ...current, action_taken: event.target.value }))}
          />
          <Button
            onClick={() => createIncident.mutate()}
            loading={createIncident.isPending}
            disabled={!form.student_id || !form.title}
          >
            Save incident
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default DisciplinePage;
