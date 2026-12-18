import { Fragment, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { eduovaApi } from '../../api/eduovaApi';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import PageLoader from '../../components/ui/PageLoader';
import Select from '../../components/ui/Select';
import { getInstitutionLevels } from '../../lib/institution';
import { useAuthStore } from '../../store/authStore';
import type { EducationLevelCode } from '../../types/auth';
import PageHeader from '../shared/PageHeader';

interface TimetableEntry {
  id?: string;
  day: string;
  period: string;
  subject: string;
  teacher: string;
  room: string;
  group_id?: string;
}

const colorMap: Record<string, string> = {
  Mathematics: 'bg-blue-50 border-blue-200',
  English: 'bg-amber-50 border-amber-200',
  Physics: 'bg-emerald-50 border-emerald-200',
  ICT: 'bg-violet-50 border-violet-200',
};

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const periods = ['8:00', '9:00', '10:00', '11:00', '12:00', '13:00'];

interface AcademicGroup {
  id: string;
  name: string;
  code: string;
  level_code: string;
}

interface AcademicStructureResponse {
  groups: AcademicGroup[];
}

interface TeacherUser {
  id: string;
  first_name?: string;
  last_name?: string;
  email?: string;
}

const TimetableViewPage = () => {
  const [viewMode, setViewMode] = useState<'class' | 'teacher'>('class');
  const [groupId, setGroupId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const institution = useAuthStore((state) => state.institution);
  const tenantContext = useAuthStore((state) => state.tenantContext);
  const activeInstitution = tenantContext || institution;
  const activeInstitutionId = activeInstitution?.id || null;
  const allowedLevels = getInstitutionLevels(activeInstitution);

  const { data: structure, isLoading: structureLoading } = useQuery<AcademicStructureResponse>({
    queryKey: ['academic-structure', 'timetable-view', activeInstitutionId],
    queryFn: () => eduovaApi.academics.structure(),
    enabled: Boolean(activeInstitutionId),
  });
  const teachersQuery = useQuery<TeacherUser[]>({
    queryKey: ['users-teachers', activeInstitutionId],
    queryFn: () => eduovaApi.users.list({ role: 'teacher' }),
    enabled: Boolean(activeInstitutionId),
  });
  const { data, isLoading } = useQuery({
    queryKey: ['timetable-grid', activeInstitutionId, viewMode, groupId, teacherId],
    queryFn: () =>
      eduovaApi.timetable.grid(
        viewMode === 'teacher'
          ? { teacher_id: teacherId || undefined }
          : { group_id: groupId || undefined }
      ),
    enabled: Boolean(activeInstitutionId),
  });

  const groups = ((structure?.groups || []) as AcademicGroup[]).filter(
    (group: AcademicGroup) =>
      !allowedLevels.length || allowedLevels.includes(group.level_code as EducationLevelCode)
  );
  const selectedGroup = groups.find((group: AcademicGroup) => group.id === groupId) || null;
  const teachers = useMemo<TeacherUser[]>(
    () => teachersQuery.data || [],
    [teachersQuery.data]
  );
  const entries = useMemo(() => (data || []) as TimetableEntry[], [data]);

  useEffect(() => {
    if (!groupId && groups[0]?.id) {
      setGroupId(groups[0].id);
    }
  }, [groupId, groups]);

  useEffect(() => {
    if (!teacherId && teachers[0]?.id) {
      setTeacherId(teachers[0].id);
    }
  }, [teacherId, teachers]);

  if (isLoading || structureLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Timetable View"
        description="Review the published weekly timetable by class or by teacher."
        actions={
          <div className="flex gap-3">
            <Button variant={viewMode === 'class' ? 'primary' : 'secondary'} onClick={() => setViewMode('class')}>
              Class View
            </Button>
            <Button variant={viewMode === 'teacher' ? 'primary' : 'secondary'} onClick={() => setViewMode('teacher')}>
              Teacher View
            </Button>
            <Link to="/timetable/generator">
              <Button variant="secondary">Edit / Generate</Button>
            </Link>
          </div>
        }
      />

      <Card title="Scope" description="Choose the class or teacher whose timetable you want to review.">
        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
          {viewMode === 'class' ? (
            <Select label="Class or Level" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">Select class or level</option>
              {groups.map((group: AcademicGroup) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({group.code})
                </option>
              ))}
            </Select>
          ) : (
            <Select label="Teacher" value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>
              <option value="">Select teacher</option>
              {teachers.map((teacher: TeacherUser) => (
                <option key={teacher.id} value={teacher.id}>
                  {`${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || teacher.email}
                </option>
              ))}
            </Select>
          )}
          <div className="flex items-end">
            <Link
              to="/academics/structure"
              className="inline-flex rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Academic Setup
            </Link>
          </div>
        </div>
      </Card>

      <Card
        title="Weekly Grid"
        description={`Showing ${viewMode} timetable${selectedGroup && viewMode === 'class' ? ` for ${selectedGroup.name}` : ''}.`}
      >
        {entries.length ? (
          <div className="overflow-x-auto">
            <div className="grid min-w-[900px] grid-cols-[120px_repeat(5,minmax(0,1fr))] gap-3">
              <div />
              {days.map((day) => (
                <div key={day} className="rounded-2xl bg-brand-navy px-4 py-3 text-sm font-semibold text-white">
                  {day}
                </div>
              ))}
              {periods.map((period) => (
                <Fragment key={period}>
                  <div className="rounded-2xl bg-slate-100 px-4 py-4 text-sm font-semibold text-slate-600">
                    {period}
                  </div>
                  {days.map((day) => {
                    const item = entries.find(
                      (entry: TimetableEntry) => entry.day === day && entry.period === period
                    );
                    return (
                      <div
                        key={`${day}-${period}`}
                        className={`min-h-[110px] rounded-2xl border p-4 ${
                          item ? colorMap[item.subject] || 'bg-slate-50 border-slate-200' : 'bg-white border-slate-200'
                        }`}
                      >
                        {item ? (
                          <>
                            <p className="font-semibold text-brand-navy">{item.subject}</p>
                            <p className="mt-2 text-sm text-slate-600">{item.teacher}</p>
                            <p className="mt-1 text-xs uppercase tracking-[0.14em] text-slate-400">{item.room}</p>
                          </>
                        ) : (
                          <p className="text-sm text-slate-400">Free</p>
                        )}
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
            No published timetable for this selection yet. Open the generator to assign teachers and publish a grid.
          </p>
        )}
      </Card>
    </div>
  );
};

export default TimetableViewPage;
