import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import { getApiErrorMessage } from '../../api/axiosInstance';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import PageLoader from '../../components/ui/PageLoader';
import Select from '../../components/ui/Select';
import { useAuthStore } from '../../store/authStore';
import PageHeader from '../shared/PageHeader';

type SubjectScore = {
  subject_name: string;
  subject_code?: string;
  score: number | null;
  grade?: string | null;
  remark?: string | null;
};

type TermResult = {
  group_id: string;
  group_name: string;
  period_id: string;
  period_name: string;
  sequence: number;
  visible: boolean;
  scores: SubjectScore[];
};

type PathwayResponse = {
  pass_mark: number;
  pathway: {
    student_name: string;
    student_number: string;
    current_group_id: string;
    current_period_id: string;
    classes: Array<{
      id: string;
      name: string;
      promotion_sequence: number;
      current: boolean;
      terms: Array<{
        id: string;
        name: string;
        sequence: number;
        current: boolean;
        subjects: Array<{ id: string; name: string; code?: string }>;
      }>;
    }>;
  };
  results: TermResult[];
  requests: Array<{ id: string; period_id: string; status: string }>;
  invoice?: { invoice_number?: string; balance?: number; credit_balance?: number; total_amount?: number } | null;
};

const StudentPathwayPage = () => {
  const { studentId = '' } = useParams();
  const role = useAuthStore((state) => state.role);
  const queryClient = useQueryClient();
  const [remark, setRemark] = useState('');
  const [direction, setDirection] = useState('promote');
  const canDecide = role === 'institution_admin' || role === 'teacher';
  const pathwayQuery = useQuery<PathwayResponse>({
    queryKey: ['student-pathway', studentId],
    queryFn: () => eduovaApi.academics.pathway(studentId),
    enabled: Boolean(studentId),
  });

  const moveStudent = useMutation({
    mutationFn: (mode: 'auto' | 'manual') =>
      eduovaApi.academics.moveStudent(studentId, { mode, direction, remark }),
    onSuccess: async () => {
      toast.success('Student placement updated.');
      setRemark('');
      await queryClient.invalidateQueries({ queryKey: ['student-pathway', studentId] });
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, 'Unable to move this student.')),
  });

  const requestResults = useMutation({
    mutationFn: (periodId: string) => eduovaApi.academics.requestResults(studentId, periodId),
    onSuccess: async () => {
      toast.success('Request sent to the school.');
      await queryClient.invalidateQueries({ queryKey: ['student-pathway', studentId] });
    },
    onError: () => toast.error('Unable to request these results.'),
  });

  const releaseResults = useMutation({
    mutationFn: (requestId: string) => eduovaApi.academics.releaseResults(requestId),
    onSuccess: async () => {
      toast.success('Older results released.');
      await queryClient.invalidateQueries({ queryKey: ['student-pathway', studentId] });
    },
  });

  if (pathwayQuery.isLoading) {
    return <PageLoader />;
  }

  const data = pathwayQuery.data as PathwayResponse | undefined;
  if (!data) {
    return <Card title="Roadmap">This student roadmap is not available yet.</Card>;
  }

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="flex items-start justify-between gap-3 print:block">
        <PageHeader
          title={`${data.pathway.student_name || 'Student'} roadmap`}
          description={`${data.pathway.student_number || ''} · Pass mark ${data.pass_mark}. Each class is a year, and the terms inside it run in sequence.`}
        />
        <Button variant="secondary" onClick={() => window.print()}>
          Download / print
        </Button>
      </div>

      {data.invoice ? (
        <Card title="Current invoice">
          <p className="text-sm text-slate-600">
            {data.invoice.invoice_number} · fees {data.invoice.total_amount ?? 0} · balance {data.invoice.balance ?? 0} · credit{' '}
            {data.invoice.credit_balance ?? 0}
          </p>
        </Card>
      ) : null}

      <Card title="Class and term sequence">
        <div className="space-y-4">
          {data.pathway.classes.map((group) => (
            <div key={group.id} className="rounded-2xl border border-slate-200 p-4">
              <p className="font-semibold text-slate-900">
                {group.promotion_sequence}. {group.name}
                {group.current ? ' · current class' : ''}
              </p>
              <div className="mt-3 space-y-2">
                {group.terms.map((term) => (
                  <div key={term.id} className="text-sm text-slate-600">
                    <p className="font-medium text-slate-800">
                      Term {term.sequence}: {term.name}
                      {term.current ? ' · current term' : ''}
                    </p>
                    <p>{term.subjects.map((subject) => subject.name).join(', ') || 'No subjects yet'}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {canDecide ? (
        <Card title="Promotion decision" description="Automatic promotion follows the pass mark. A manual move either way needs a remark.">
          <div className="grid gap-3 md:grid-cols-[180px_1fr_auto_auto]">
            <Select label="Direction" value={direction} onChange={(event) => setDirection(event.target.value)}>
              <option value="promote">Promote</option>
              <option value="demote">Demote</option>
            </Select>
            <Input label="Remark" value={remark} onChange={(event) => setRemark(event.target.value)} />
            <Button className="self-end" onClick={() => moveStudent.mutate('auto')} loading={moveStudent.isPending}>
              Auto promote
            </Button>
            <Button className="self-end" variant="secondary" onClick={() => moveStudent.mutate('manual')} loading={moveStudent.isPending}>
              Save manual decision
            </Button>
          </div>
        </Card>
      ) : null}

      <Card title="Results">
        <div className="space-y-6">
          {data.results.map((term) => (
            <div key={term.period_id}>
              <p className="font-semibold text-slate-900">
                {term.group_name} · {term.period_name}
              </p>
              {term.visible ? (
                <table className="mt-2 min-w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-2">Subject</th>
                      <th className="py-2">Score</th>
                      <th className="py-2">Grade</th>
                      <th className="py-2">Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {term.scores.map((score) => (
                      <tr key={`${term.period_id}-${score.subject_name}`} className="border-t border-slate-100">
                        <td className="py-2">{score.subject_name}</td>
                        <td className="py-2">{score.score ?? '—'}</td>
                        <td className="py-2">{score.grade || '—'}</td>
                        <td className="py-2">{score.remark || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-500">
                  <p>This older term is released only after the school approves a request.</p>
                  {role === 'student' || role === 'parent' ? (
                    <Button size="sm" variant="secondary" onClick={() => requestResults.mutate(term.period_id)}>
                      Request results
                    </Button>
                  ) : null}
                  {canDecide
                    ? data.requests
                        .filter((item) => item.period_id === term.period_id && item.status === 'requested')
                        .map((item) => (
                          <Button key={item.id} size="sm" onClick={() => releaseResults.mutate(item.id)}>
                            Release for print
                          </Button>
                        ))
                    : null}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

export default StudentPathwayPage;
