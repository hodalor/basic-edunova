import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import Alert from '../../components/ui/Alert';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import PageLoader from '../../components/ui/PageLoader';
import Select from '../../components/ui/Select';
import { getInstitutionLevels } from '../../lib/institution';
import { useAuthStore } from '../../store/authStore';
import type { EducationLevelCode } from '../../types/auth';
import PageHeader from '../shared/PageHeader';

interface SubjectConfig {
  id: string;
  subject: string;
  teacher: string;
  teacher_id: string;
  periods: number;
  room: string;
}

interface AcademicGroup {
  id: string;
  name: string;
  code: string;
  level_code: string;
}

interface AcademicOffering {
  id: string;
  group_id: string;
  code: string;
  name: string;
  credit_hours?: number | null;
}

interface AcademicStructureResponse {
  groups: AcademicGroup[];
  offerings: AcademicOffering[];
}

interface TeacherUser {
  id: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  role: string;
}

interface AssignmentRow {
  id: string;
  teacher_id: string;
  teacher_name: string;
  group_id: string;
  group_name: string;
  subject_id: string;
  subject_name: string;
}

const teacherLabel = (teacher: TeacherUser) =>
  `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || teacher.email || 'Teacher';

const TimetableGeneratorPage = () => {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [groupId, setGroupId] = useState('');
  const [draftSlots, setDraftSlots] = useState<
    Array<{ day: string; period: string; subject: string; teacher: string; room: string; subject_id?: string; teacher_id?: string }>
  >([]);
  const [assignForm, setAssignForm] = useState({
    teacher_id: '',
    group_id: '',
    subject_id: '',
  });
  const institution = useAuthStore((state) => state.institution);
  const tenantContext = useAuthStore((state) => state.tenantContext);
  const activeInstitution = tenantContext || institution;
  const activeInstitutionId = activeInstitution?.id || null;
  const allowedLevels = getInstitutionLevels(activeInstitution);

  const { data, isLoading } = useQuery<AcademicStructureResponse>({
    queryKey: ['academic-structure', 'timetable-generator', activeInstitutionId],
    queryFn: eduovaApi.academics.structure,
    enabled: Boolean(activeInstitutionId),
  });
  const teachersQuery = useQuery<TeacherUser[]>({
    queryKey: ['users-teachers', activeInstitutionId],
    queryFn: () => eduovaApi.users.list({ role: 'teacher' }),
    enabled: Boolean(activeInstitutionId),
  });
  const assignmentsQuery = useQuery<AssignmentRow[]>({
    queryKey: ['timetable-assignments', activeInstitutionId],
    queryFn: eduovaApi.timetable.assignments,
    enabled: Boolean(activeInstitutionId),
  });

  const [subjects, setSubjects] = useState<SubjectConfig[]>([]);
  const groups = ((data?.groups || []) as AcademicGroup[]).filter(
    (group: AcademicGroup) =>
      !allowedLevels.length || allowedLevels.includes(group.level_code as EducationLevelCode)
  );
  const selectedGroup = groups.find((group: AcademicGroup) => group.id === groupId) || null;
  const teachers: TeacherUser[] = teachersQuery.data || [];
  const assignments: AssignmentRow[] = assignmentsQuery.data || [];
  const offerings = useMemo(
    () =>
      ((data?.offerings || []) as AcademicOffering[]).filter(
        (item: AcademicOffering) => !groupId || item.group_id === groupId
      ),
    [data?.offerings, groupId]
  );

  useEffect(() => {
    if (!groupId && groups[0]?.id) {
      setGroupId(groups[0].id);
    }
  }, [groupId, groups]);

  useEffect(() => {
    if (!data) {
      return;
    }
    const nextSubjects = ((data.offerings || []) as AcademicOffering[])
      .filter((item: AcademicOffering) => !groupId || item.group_id === groupId)
      .map((item: AcademicOffering) => {
        const assignment = assignments.find(
          (row: AssignmentRow) =>
            String(row.subject_id) === String(item.id) && String(row.group_id) === String(item.group_id)
        );
        return {
          id: item.id,
          subject: item.name,
          teacher: assignment?.teacher_name || 'Unassigned',
          teacher_id: assignment?.teacher_id || '',
          periods: Number(item.credit_hours || 2),
          room: selectedGroup?.code || 'Room TBD',
        };
      });
    setSubjects(nextSubjects);
  }, [assignments, data, groupId, selectedGroup?.code]);

  const saveAssignment = useMutation({
    mutationFn: () => {
      const teacher = teachers.find((item: TeacherUser) => item.id === assignForm.teacher_id);
      const group = groups.find((item: AcademicGroup) => item.id === assignForm.group_id);
      const subject = ((data?.offerings || []) as AcademicOffering[]).find(
        (item: AcademicOffering) => item.id === assignForm.subject_id
      );
      return eduovaApi.timetable.saveAssignment({
        teacher_id: assignForm.teacher_id,
        teacher_name: teacher ? teacherLabel(teacher) : 'Teacher',
        group_id: assignForm.group_id,
        group_name: group?.name,
        subject_id: assignForm.subject_id,
        subject_name: subject?.name,
      });
    },
    onSuccess: async () => {
      toast.success('Teacher assigned to class subject.');
      setAssignForm({ teacher_id: '', group_id: '', subject_id: '' });
      await queryClient.invalidateQueries({ queryKey: ['timetable-assignments', activeInstitutionId] });
    },
    onError: () => toast.error('Unable to save teacher assignment.'),
  });

  const generateDraft = useMutation({
    mutationFn: () =>
      eduovaApi.timetable.generate({
        group_id: groupId,
        subjects: subjects.map((item: SubjectConfig) => ({
          id: item.id,
          subject: item.subject,
          teacher: item.teacher,
          teacher_id: item.teacher_id || null,
          periods: item.periods,
          room: item.room,
        })),
      }),
    onSuccess: (result: { slots?: typeof draftSlots }) => {
      setDraftSlots(result.slots || []);
      setStep(3);
      toast.success('Draft timetable generated.');
    },
    onError: () => toast.error('Unable to generate timetable draft.'),
  });

  const publishTimetable = useMutation({
    mutationFn: () =>
      eduovaApi.timetable.publish({
        group_id: groupId,
        group_name: selectedGroup?.name,
        slots: draftSlots,
      }),
    onSuccess: async () => {
      toast.success('Timetable published for this class.');
      await queryClient.invalidateQueries({ queryKey: ['timetable-grid'] });
    },
    onError: () => toast.error('Unable to publish timetable.'),
  });

  if (isLoading || teachersQuery.isLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Timetable Generator"
        description="Assign teachers to class subjects, generate a weekly grid for every grade, then publish it."
      />

      <Card title="Assign teachers to classes and subjects" description="Create lasting teaching loads before you generate the grid.">
        <div className="grid gap-4 md:grid-cols-4">
          <Select
            label="Teacher"
            value={assignForm.teacher_id}
            onChange={(event) => setAssignForm((current) => ({ ...current, teacher_id: event.target.value }))}
          >
            <option value="">Select teacher</option>
            {teachers.map((teacher: TeacherUser) => (
              <option key={teacher.id} value={teacher.id}>
                {teacherLabel(teacher)}
              </option>
            ))}
          </Select>
          <Select
            label="Class"
            value={assignForm.group_id}
            onChange={(event) => setAssignForm((current) => ({ ...current, group_id: event.target.value, subject_id: '' }))}
          >
            <option value="">Select class</option>
            {groups.map((group: AcademicGroup) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </Select>
          <Select
            label="Subject"
            value={assignForm.subject_id}
            onChange={(event) => setAssignForm((current) => ({ ...current, subject_id: event.target.value }))}
          >
            <option value="">Select subject</option>
            {((data?.offerings || []) as AcademicOffering[])
              .filter(
                (item: AcademicOffering) =>
                  !assignForm.group_id || item.group_id === assignForm.group_id
              )
              .map((item: AcademicOffering) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
          <div className="flex items-end">
            <Button
              onClick={() => saveAssignment.mutate()}
              loading={saveAssignment.isPending}
              disabled={!assignForm.teacher_id || !assignForm.group_id || !assignForm.subject_id}
            >
              Assign
            </Button>
          </div>
        </div>
        {assignments.length ? (
          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['Teacher', 'Class', 'Subject'].map((label) => (
                    <th key={label} className="px-4 py-3 text-left font-semibold uppercase text-slate-600">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignments.map((item: AssignmentRow) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">{item.teacher_name}</td>
                    <td className="px-4 py-3">{item.group_name}</td>
                    <td className="px-4 py-3">{item.subject_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">No teacher assignments yet. Add teachers under User Management first if this list is empty.</p>
        )}
      </Card>

      <div className="grid gap-3 md:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className={`rounded-2xl px-4 py-3 text-sm font-semibold ${
              step >= item ? 'bg-brand-navy text-white' : 'bg-slate-100 text-slate-500'
            }`}
          >
            Step {item}
          </div>
        ))}
      </div>

      {step === 1 ? (
        <Card title="Step 1: Choose class" description="Build a timetable for every grade, one class at a time.">
          <div className="grid gap-4 md:grid-cols-2">
            <Select label="Class or Level" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">Select class or level</option>
              {groups.map((group: AcademicGroup) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({group.code})
                </option>
              ))}
            </Select>
            <div className="flex items-end">
              <Button onClick={() => setStep(2)} disabled={!groupId}>
                Continue
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card title="Step 2: Subject load" description="Adjust weekly periods and rooms before generating.">
          <div className="space-y-3">
            {subjects.map((item: SubjectConfig) => (
              <div key={item.id} className="grid gap-3 rounded-2xl border border-slate-200 p-4 md:grid-cols-4">
                <div>
                  <p className="font-semibold text-brand-navy">{item.subject}</p>
                  <p className="text-sm text-slate-500">{item.teacher}</p>
                </div>
                <Input
                  label="Periods / week"
                  type="number"
                  min="1"
                  value={String(item.periods)}
                  onChange={(event) =>
                    setSubjects((current) =>
                      current.map((row: SubjectConfig) =>
                        row.id === item.id ? { ...row, periods: Number(event.target.value || 1) } : row
                      )
                    )
                  }
                />
                <Input
                  label="Room"
                  value={item.room}
                  onChange={(event) =>
                    setSubjects((current) =>
                      current.map((row: SubjectConfig) =>
                        row.id === item.id ? { ...row, room: event.target.value } : row
                      )
                    )
                  }
                />
                <div className="flex items-end text-sm text-slate-500">{item.teacher_id ? 'Teacher assigned' : 'Assign a teacher above'}</div>
              </div>
            ))}
            {!subjects.length ? (
              <Alert
                title="No subjects for this class"
                message="Create subjects under Academic Setup before generating the timetable."
                variant="info"
              />
            ) : null}
            <div className="flex gap-3">
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => generateDraft.mutate()} loading={generateDraft.isPending} disabled={!subjects.length}>
                Generate draft
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {step === 3 ? (
        <div className="space-y-6">
          <Card title="Step 3: Review and publish" description={`Draft for ${selectedGroup?.name || 'selected class'}.`}>
            <div className="flex gap-3">
              <Button onClick={() => publishTimetable.mutate()} loading={publishTimetable.isPending} disabled={!draftSlots.length}>
                Publish timetable
              </Button>
              <Button variant="ghost" onClick={() => setStep(2)}>
                Back
              </Button>
            </div>
          </Card>
          <Card title="Generated slots">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {draftSlots.map((item, index) => (
                <div key={`${item.day}-${item.period}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs uppercase tracking-[0.14em] text-slate-400">
                    {item.day} · {item.period}
                  </p>
                  <p className="mt-2 font-semibold text-brand-navy">{item.subject}</p>
                  <p className="mt-1 text-sm text-slate-500">{item.teacher}</p>
                  <p className="mt-1 text-xs text-slate-400">{item.room}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
};

export default TimetableGeneratorPage;
