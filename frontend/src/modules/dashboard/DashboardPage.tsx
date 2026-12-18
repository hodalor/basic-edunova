import { useQuery } from '@tanstack/react-query';
import { Baby, BellRing, FileText, Receipt, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { eduovaApi } from '../../api/eduovaApi';
import Alert from '../../components/ui/Alert';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import PageLoader from '../../components/ui/PageLoader';
import Stat from '../../components/ui/Stat';
import Table from '../../components/ui/Table';
import {
  getInstitutionLevels,
  isTertiaryInstitution,
  isDaycareInstitution,
  supportsAcademics,
  supportsFinance,
} from '../../lib/institution';
import { useAuthStore } from '../../store/authStore';
import { formatCurrencyAmount, resolvePrimaryCurrencyCode } from '../../utils/currency';
import PageHeader from '../shared/PageHeader';
import ParentWorkspacePage from '../workspace/ParentWorkspacePage';
import StudentWorkspacePage from '../workspace/StudentWorkspacePage';
import TeacherWorkspacePage from '../workspace/TeacherWorkspacePage';

interface DashboardStat {
  id: string;
  label: string;
  value: string;
  icon: string;
  trend: {
    value: number;
    direction: 'up' | 'down';
    label: string;
  };
}

interface RecentPaymentRow {
  id: string;
  student: string;
  className: string;
  amount: number;
  currencyCode?: string;
  method: string;
  receivedAt: string;
  status: string;
}

interface DashboardAlert {
  id: string;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'error';
}

const DashboardPage = () => {
  const navigate = useNavigate();
  const role = useAuthStore((state) => state.role);
  const institution = useAuthStore((state) => state.tenantContext || state.institution);
  const institutionLevels = getInstitutionLevels(institution);
  const isPureTertiaryWorkspace =
    institutionLevels.length === 1 && institutionLevels[0] === 'TR';
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-overview', institution?.id],
    queryFn: () => eduovaApi.analytics.getOverview(),
    enabled: Boolean(institution?.id),
  });
  const recentPayments = (data?.recentPayments as RecentPaymentRow[] | undefined) || [];
  const primaryCurrencyCode = resolvePrimaryCurrencyCode(recentPayments);

  if (role === 'teacher') {
    return <TeacherWorkspacePage />;
  }

  if (role === 'student') {
    return <StudentWorkspacePage />;
  }

  if (role === 'parent') {
    return <ParentWorkspacePage />;
  }

  if (isLoading) {
    return <PageLoader />;
  }

  const emptyDashboard = {
    stats: [
      { id: 'students', label: 'Total Students', value: '0', icon: 'Users', trend: { value: 0, direction: 'up' as const, label: 'No records yet' } },
      { id: 'collection', label: 'Fee Collection Rate', value: '0%', icon: 'Wallet', trend: { value: 0, direction: 'up' as const, label: 'No records yet' } },
      { id: 'attendance', label: "Today's Attendance", value: '0%', icon: 'ClipboardCheck', trend: { value: 0, direction: 'up' as const, label: 'No records yet' } },
      { id: 'staff', label: 'Active Staff', value: '0', icon: 'Briefcase', trend: { value: 0, direction: 'up' as const, label: 'No records yet' } },
    ],
    revenueTrend: [
      { name: 'Jan', revenue: 0, billed: 0 },
      { name: 'Feb', revenue: 0, billed: 0 },
      { name: 'Mar', revenue: 0, billed: 0 },
      { name: 'Apr', revenue: 0, billed: 0 },
      { name: 'May', revenue: 0, billed: 0 },
      { name: 'Jun', revenue: 0, billed: 0 },
    ],
    enrollmentByLevel: [{ level: 'Enrolled', count: 0 }],
    recentPayments: [],
    alerts: [
      {
        id: 'empty-school',
        title: 'No records yet',
        description: 'Charts stay at zero until this school adds students, fees, or attendance.',
        severity: 'info' as const,
      },
    ],
  };
  const dashboard = data || emptyDashboard;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isPureTertiaryWorkspace ? 'Tertiary Dashboard' : 'Executive Dashboard'}
        description={
          isPureTertiaryWorkspace
            ? 'Institution performance at a glance across finance, academics, registration, and daily operations.'
            : 'Institution performance at a glance across finance, academics, attendance, and daily operations.'
        }
      />
      <div className="grid gap-5 xl:grid-cols-4">
        {(dashboard.stats as DashboardStat[]).map((item) => (
          <Stat key={item.id} item={item} />
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.65fr_1fr]">
        <Card title="Revenue Trend" description="Monthly billed versus collected revenue.">
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dashboard.revenueTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" stroke="#64748B" />
                <YAxis stroke="#64748B" />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="revenue" stroke="#0F1B3C" strokeWidth={3} />
                <Line type="monotone" dataKey="billed" stroke="#F5A623" strokeWidth={3} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card
          title="Enrollment by Level"
          description={
            isPureTertiaryWorkspace
              ? 'Current distribution of students across tertiary levels.'
              : 'Current distribution of students across education levels.'
          }
        >
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.enrollmentByLevel}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="level" stroke="#64748B" />
                <YAxis stroke="#64748B" />
                <Tooltip />
                <Bar dataKey="count" fill="#0F1B3C" radius={[12, 12, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <Table<RecentPaymentRow>
          title="Recent Payments"
          data={recentPayments}
          columns={[
            { header: 'Student', accessorKey: 'student' },
            { header: isPureTertiaryWorkspace ? 'Level' : 'Class', accessorKey: 'className' },
            { header: 'Method', accessorKey: 'method' },
            {
              header: 'Amount',
              cell: ({ row }) =>
                formatCurrencyAmount(
                  row.original.currencyCode || primaryCurrencyCode,
                  row.original.amount
                ),
            },
            { header: 'Received', accessorKey: 'receivedAt' },
            { header: 'Status', accessorKey: 'status' },
          ]}
        />
        <Card title="Active Alerts" description="Rule-based alerts requiring operational attention.">
          <div className="space-y-3">
            {(dashboard.alerts as DashboardAlert[]).map((alert) => (
              <Alert
                key={alert.id}
                title={alert.title}
                message={alert.description}
                variant={alert.severity}
              />
            ))}
          </div>
        </Card>
      </div>

      <Card
        title="Quick Actions"
        description={
          isPureTertiaryWorkspace
            ? 'Launch the most common tertiary administrative workflows.'
            : 'Launch the most common administrative workflows.'
        }
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Button
            variant="secondary"
            leftIcon={<UserPlus className="h-4 w-4" />}
            onClick={() => navigate('/students/enroll')}
          >
            New Student
          </Button>
          <Button
            variant="secondary"
            leftIcon={<FileText className="h-4 w-4" />}
            onClick={() => navigate('/staff/users')}
          >
            Create User
          </Button>
          {supportsAcademics(institution) ? (
            <Button
              variant="secondary"
              leftIcon={<BellRing className="h-4 w-4" />}
              onClick={() => navigate('/academics/structure')}
            >
              Academic Setup
            </Button>
          ) : null}
          {isDaycareInstitution(institution) ? (
            <Button
              variant="secondary"
              leftIcon={<Baby className="h-4 w-4" />}
              onClick={() => navigate('/daycare')}
            >
              Daycare Setup
            </Button>
          ) : null}
          {isTertiaryInstitution(institution) ? (
            <Button
              variant="secondary"
              leftIcon={<FileText className="h-4 w-4" />}
              onClick={() => navigate('/admissions/applications')}
            >
              New Applications
            </Button>
          ) : null}
          {isTertiaryInstitution(institution) ? (
            <Button
              variant="secondary"
              leftIcon={<Receipt className="h-4 w-4" />}
              onClick={() => navigate('/tertiary')}
            >
              {isPureTertiaryWorkspace ? 'Program Setup' : 'Tertiary Setup'}
            </Button>
          ) : null}
          {supportsFinance(institution) ? (
            <Button
              variant="secondary"
              leftIcon={<Receipt className="h-4 w-4" />}
              onClick={() => navigate('/finance')}
            >
              Finance
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  );
};

export default DashboardPage;
