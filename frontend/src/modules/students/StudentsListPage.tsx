import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, MessageSquare, Printer, Trash2, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';

import { eduovaApi } from '../../api/eduovaApi';
import Avatar from '../../components/ui/Avatar';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import EmptyState from '../../components/ui/EmptyState';
import Input from '../../components/ui/Input';
import MediaUploadField from '../../components/ui/MediaUploadField';
import PageLoader from '../../components/ui/PageLoader';
import SearchInput from '../../components/ui/SearchInput';
import Select from '../../components/ui/Select';
import Table from '../../components/ui/Table';
import { ConfirmDialog, Modal } from '../../components/ui/core';
import { getInstitutionLevels } from '../../lib/institution';
import { useAuthStore } from '../../store/authStore';
import type { EducationLevelCode } from '../../types/auth';
import PageHeader from '../shared/PageHeader';
import { type StudentListItem, useStudents } from './hooks/useStudents';

const LEVEL_LABELS: Partial<Record<EducationLevelCode, string>> = {
  DC: 'Day Care',
  PR: 'Primary',
  JH: 'Junior High',
  SH: 'Senior High',
};

const StudentsListPage = () => {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const institution = useAuthStore((state) => state.institution);
  const tenantContext = useAuthStore((state) => state.tenantContext);
  const activeInstitution = tenantContext || institution;
  const activeInstitutionId = activeInstitution?.id || null;
  const allowedLevels = useMemo<EducationLevelCode[]>(
    () => getInstitutionLevels(activeInstitution),
    [activeInstitution]
  );
  const isPureTertiaryWorkspace =
    allowedLevels.length === 1 && allowedLevels[0] === 'TR';

  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('all');
  const [className, setClassName] = useState('all');
  const [program, setProgram] = useState('all');
  const [status, setStatus] = useState('all');
  const [confirmDeleteState, setConfirmDeleteState] = useState<{
    open: boolean;
    studentId: string | null;
    studentName: string;
  }>({
    open: false,
    studentId: null,
    studentName: '',
  });

  const filters = useMemo(
    () => ({
      search,
      level,
      className,
      program,
      status,
    }),
    [className, level, program, search, status]
  );

  const { data, allRows, isLoading } = useStudents(filters);
  const rows = (data || []) as StudentListItem[];
  const allStudentRows = useMemo<StudentListItem[]>(() => allRows || [], [allRows]);
  const filterBaseRows = useMemo(
    () =>
      allStudentRows.filter((row: StudentListItem) => {
        const matchesLevel = level === 'all' || row.level === level;
        const matchesProgram =
          !isPureTertiaryWorkspace ||
          program === 'all' ||
          String(row.program_name || '').trim() === program;
        return matchesLevel && matchesProgram;
      }),
    [allStudentRows, isPureTertiaryWorkspace, level, program]
  );
  const classes = useMemo<string[]>(
    () =>
      Array.from(
        new Set(filterBaseRows.map((row: StudentListItem) => row.className).filter(Boolean))
      ).sort(),
    [filterBaseRows]
  );
  const programs = useMemo<string[]>(
    () =>
      Array.from(
        new Set(
          allStudentRows
            .map((row: StudentListItem) => String(row.program_name || '').trim())
            .filter(Boolean)
        )
      ).sort(),
    [allStudentRows]
  );
  const canManageDeletion = user?.role === 'institution_admin';
  const permissions = useAuthStore((state) => state.permissions) || [];
  const canRecordFees =
    user?.role === 'institution_admin' || permissions.includes('finance_record_fees');
  const [recordStudent, setRecordStudent] = useState<StudentListItem | null>(null);
  const [recordAmount, setRecordAmount] = useState('');
  const [recordProof, setRecordProof] = useState('');
  const [recordInvoiceId, setRecordInvoiceId] = useState('');

  const deleteStudent = useMutation({
    mutationFn: (studentId: string) => eduovaApi.students.delete(studentId),
    onSuccess: async () => {
      toast.success('Student moved to recycle bin.');
      await queryClient.invalidateQueries({ queryKey: ['students', activeInstitutionId] });
      await queryClient.invalidateQueries({ queryKey: ['students-deleted', activeInstitutionId] });
    },
    onError: () => toast.error('Unable to delete this student.'),
  });

  const recordFee = useMutation({
    mutationFn: () =>
      eduovaApi.finance.initiatePaymentApproval({
        invoice_id: recordInvoiceId,
        amount: Number(recordAmount || 0),
        payment_method: 'bank',
        proof_url: recordProof,
        notes: `Recorded for ${recordStudent?.name || 'student'}`,
      }),
    onSuccess: () => {
      toast.success('Fee recorded. The manager and account officer still need to approve it.');
      setRecordStudent(null);
      setRecordAmount('');
      setRecordProof('');
    },
    onError: () => toast.error('Unable to record this fee. Choose the invoice and upload the proof of payment.'),
  });

  const invoicesQuery = useQuery({
    queryKey: ['student-invoices', activeInstitutionId],
    queryFn: () => eduovaApi.finance.invoices(),
    enabled: canRecordFees && Boolean(recordStudent),
  });

  if (isLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        actions={
          <div className="flex flex-wrap gap-2">
            {canManageDeletion ? (
              <Link to="/students/bin">
                <Button variant="secondary" leftIcon={<Trash2 className="h-4 w-4" />}>
                  Student Bin
                </Button>
              </Link>
            ) : null}
          </div>
        }
      />

      <Card>
        <div
          className={`grid gap-4 ${
            isPureTertiaryWorkspace
              ? 'xl:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]'
              : 'xl:grid-cols-[1.4fr_1fr_1fr_1fr]'
          }`}
        >
          <SearchInput
            value={search}
            placeholder="Search name or student number"
            onDebouncedChange={setSearch}
          />
          <Select label="Education Level" value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="all">All levels</option>
            {allowedLevels.map((code) => (
              <option key={code} value={code}>{LEVEL_LABELS[code]}</option>
            ))}
          </Select>
          {isPureTertiaryWorkspace ? (
            <Select
              label="Program"
              value={program}
              onChange={(event) => setProgram(event.target.value)}
            >
              <option value="all">All programs</option>
              {programs.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          ) : null}
          <Select
            label={isPureTertiaryWorkspace ? 'Assigned Level' : 'Class'}
            value={className}
            onChange={(event) => setClassName(event.target.value)}
          >
            <option value="all">{isPureTertiaryWorkspace ? 'All levels' : 'All classes'}</option>
            {classes.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          <Select label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Link to="/students/enroll">
          <Button variant="secondary" leftIcon={<UserPlus className="h-4 w-4" />}>
            Enroll Student
          </Button>
        </Link>
        <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />}>
          Export CSV
        </Button>
        <Button variant="secondary" leftIcon={<Printer className="h-4 w-4" />}>
          Print List
        </Button>
        <Button variant="secondary" leftIcon={<MessageSquare className="h-4 w-4" />}>
          Bulk SMS
        </Button>
      </div>

      {rows.length ? (
        <Table<StudentListItem>
          title="Student Register"
          data={rows}
          selectable
          columns={[
            {
              header: 'Student',
              cell: ({ row }) => (
                <div className="flex items-center gap-3">
                  <Avatar name={row.original.name || 'Student'} src={row.original.photo} />
                  <div>
                    <Link
                      to={`/students/${row.original.id}`}
                      className="font-semibold text-brand-navy hover:underline"
                    >
                      {row.original.name || 'Student'}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {isPureTertiaryWorkspace
                        ? row.original.program_name || 'Program not assigned'
                        : row.original.guardian}
                    </p>
                  </div>
                </div>
              ),
            },
            { header: 'Student Number', accessorKey: 'student_number' },
            { header: isPureTertiaryWorkspace ? 'Level' : 'Class', accessorKey: 'className' },
            {
              header: 'Level',
              cell: ({ row }) => <Badge variant="info">{row.original.level}</Badge>,
            },
            {
              header: 'Status',
              cell: ({ row }) => (
                <Badge
                  variant={
                    row.original.status === 'active'
                      ? 'success'
                      : row.original.status === 'pending'
                        ? 'warning'
                        : 'inactive'
                  }
                >
                  {row.original.status}
                </Badge>
              ),
            },
            {
              header: 'Actions',
              cell: ({ row }) => (
                <div className="flex gap-2">
                  <Link to={`/students/${row.original.id}`}>
                    <Button size="sm" variant="secondary">
                      View
                    </Button>
                  </Link>
                  <Link to={`/students/${row.original.id}/pathway`}>
                    <Button size="sm" variant="secondary">
                      Roadmap
                    </Button>
                  </Link>
                  {canRecordFees ? (
                    <Button size="sm" onClick={() => setRecordStudent(row.original)}>
                      Record
                    </Button>
                  ) : null}
                  <Link to={`/students/${row.original.id}/id-card`}>
                    <Button size="sm">ID Card</Button>
                  </Link>
                  {isPureTertiaryWorkspace ? (
                    <Link to={`/students/${row.original.id}#transcript`}>
                      <Button size="sm" variant="secondary">
                        Transcript
                      </Button>
                    </Link>
                  ) : null}
                  {canManageDeletion ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        setConfirmDeleteState({
                          open: true,
                          studentId: row.original.id,
                          studentName: row.original.name,
                        })
                      }
                    >
                      Delete
                    </Button>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : (
        <EmptyState
          title="No students matched the current filters"
          message="Adjust the search or filter values to see more records."
        />
      )}

      <Modal
        open={Boolean(recordStudent)}
        onOpenChange={(open) => {
          if (!open) setRecordStudent(null);
        }}
        title={`Record fee for ${recordStudent?.name || 'student'}`}
      >
        <div className="space-y-4">
          <Select label="Invoice" value={recordInvoiceId} onChange={(event) => setRecordInvoiceId(event.target.value)}>
            <option value="">Select invoice</option>
            {((invoicesQuery.data || []) as Array<{ id: string; student_id?: string; invoice_number?: string; balance?: number }>)
              .filter((item) => String(item.student_id || '') === String(recordStudent?.id || ''))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.invoice_number} · balance {item.balance}
                </option>
              ))}
          </Select>
          <Input label="Amount paid" type="number" value={recordAmount} onChange={(event) => setRecordAmount(event.target.value)} />
          <MediaUploadField
            label="Proof of payment"
            folder="finance-proofs"
            accept="image/*,.pdf"
            value={recordProof}
            onUploaded={(file) => setRecordProof(file?.url || '')}
          />
          <Button onClick={() => recordFee.mutate()} loading={recordFee.isPending} disabled={!recordInvoiceId || !recordAmount || !recordProof}>
            Submit for approval
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDeleteState.open}
        onOpenChange={(open) =>
          setConfirmDeleteState((current) => ({
            ...current,
            open,
          }))
        }
        title="Delete Student"
        description={`Move ${confirmDeleteState.studentName || 'this student'} to the recycle bin? You can restore the record later from Student Bin.`}
        onConfirm={() => {
          if (confirmDeleteState.studentId) {
            deleteStudent.mutate(confirmDeleteState.studentId);
          }
        }}
        confirmLabel="Move to Bin"
      />
    </div>
  );
};

export default StudentsListPage;
