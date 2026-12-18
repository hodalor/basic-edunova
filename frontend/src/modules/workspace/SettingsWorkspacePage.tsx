import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import MediaUploadField from '../../components/ui/MediaUploadField';
import Select from '../../components/ui/Select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import PageHeader from '../shared/PageHeader';
import { useAuthStore } from '../../store/authStore';
import {
  getAcademicStructureLabel,
  getInstitutionLevels,
  getWorkspaceLabel,
  isDaycareInstitution,
} from '../../lib/institution';

interface FinanceSettings {
  currencies: string[];
  default_local_currency: string;
  default_international_currency: string;
  manual_approval_required?: boolean;
  branding?: BrandingSettings;
}

interface BrandingSettings {
  letterhead_name: string;
  tagline: string;
  logo_url: string;
  address_line_1: string;
  address_line_2: string;
  phone_primary: string;
  phone_secondary: string;
  email: string;
  website: string;
  registrar_name: string;
  registrar_title: string;
  signature_url: string;
}

const fallbackFinanceSettings: FinanceSettings = {
  currencies: ['GHS', 'ZMW', 'USD'],
  default_local_currency: 'GHS',
  default_international_currency: 'USD',
  branding: {
    letterhead_name: '',
    tagline: '',
    logo_url: '',
    address_line_1: '',
    address_line_2: '',
    phone_primary: '',
    phone_secondary: '',
    email: '',
    website: '',
    registrar_name: '',
    registrar_title: '',
    signature_url: '',
  },
};

const SettingsWorkspacePage = () => {
  const institution = useAuthStore((state) => state.institution);
  const tenantContext = useAuthStore((state) => state.tenantContext);
  const activeInstitution = tenantContext || institution;
  const activeInstitutionId = activeInstitution?.id || null;
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('general');
  const levels = getInstitutionLevels(activeInstitution);

  const financeQuery = useQuery<FinanceSettings>({
    queryKey: ['finance-settings', activeInstitutionId],
    queryFn: () => eduovaApi.finance.settings(),
    enabled: Boolean(activeInstitutionId),
  });
  const financeSettings = financeQuery.data || fallbackFinanceSettings;
  const [currencyInput, setCurrencyInput] = useState(financeSettings.currencies.join(', '));
  const [defaultLocalCurrency, setDefaultLocalCurrency] = useState(financeSettings.default_local_currency);
  const [defaultInternationalCurrency, setDefaultInternationalCurrency] = useState(
    financeSettings.default_international_currency
  );
  const [manualApprovalRequired, setManualApprovalRequired] = useState(
    Boolean(financeSettings.manual_approval_required)
  );
  const [brandingForm, setBrandingForm] = useState<BrandingSettings>(
    financeSettings.branding ?? fallbackFinanceSettings.branding!
  );
  const [idPrefix, setIdPrefix] = useState('');
  const [passMark, setPassMark] = useState('50');
  const identityQuery = useQuery<{ prefix: string; next: number; pass_mark: number }>({
    queryKey: ['school-identity', activeInstitutionId],
    queryFn: () => eduovaApi.finance.identity(),
    enabled: Boolean(activeInstitutionId),
  });

  useEffect(() => {
    if (!identityQuery.data) {
      return;
    }
    setIdPrefix(identityQuery.data.prefix || '');
    setPassMark(String(identityQuery.data.pass_mark ?? 50));
  }, [identityQuery.data]);

  const saveIdentity = useMutation({
    mutationFn: () =>
      eduovaApi.finance.saveIdentity({
        prefix: idPrefix,
        pass_mark: Number(passMark || 50),
      }),
    onSuccess: () => {
      toast.success('Student ID prefix saved.');
      queryClient.invalidateQueries({ queryKey: ['school-identity', activeInstitutionId] });
    },
    onError: (error: unknown) => {
      const message =
        typeof error === 'object' &&
        error &&
        'response' in error &&
        (error as { response?: { data?: { message?: string } } }).response?.data?.message
          ? (error as { response?: { data?: { message?: string } } }).response?.data?.message
          : 'Unable to save the student ID prefix.';
      toast.error(message || 'Unable to save the student ID prefix.');
    },
  });

  useEffect(() => {
    setCurrencyInput(financeSettings.currencies.join(', '));
    setDefaultLocalCurrency(financeSettings.default_local_currency);
    setDefaultInternationalCurrency(financeSettings.default_international_currency);
    setManualApprovalRequired(Boolean(financeSettings.manual_approval_required));
    setBrandingForm(financeSettings.branding ?? fallbackFinanceSettings.branding!);
  }, [
    financeSettings.branding,
    financeSettings.currencies,
    financeSettings.default_international_currency,
    financeSettings.default_local_currency,
    financeSettings.manual_approval_required,
  ]);

  const currencyOptions = useMemo(() => {
    const parsed: string[] = currencyInput
      .split(',')
      .map((item: string) => item.trim().toUpperCase())
      .filter(Boolean);
    return Array.from<string>(new Set(parsed.length ? parsed : fallbackFinanceSettings.currencies));
  }, [currencyInput]);

  useEffect(() => {
    if (!currencyOptions.includes(defaultLocalCurrency)) {
      setDefaultLocalCurrency(currencyOptions[0] || fallbackFinanceSettings.default_local_currency);
    }
    if (!currencyOptions.includes(defaultInternationalCurrency)) {
      setDefaultInternationalCurrency(
        currencyOptions.find((item: string) => item !== (currencyOptions[0] || '')) ||
          currencyOptions[0] ||
          fallbackFinanceSettings.default_international_currency
      );
    }
  }, [currencyOptions, defaultInternationalCurrency, defaultLocalCurrency]);

  const saveFinanceSettings = useMutation({
    mutationFn: () =>
      eduovaApi.finance.updateSettings({
        currencies: currencyOptions,
        default_local_currency: defaultLocalCurrency,
        default_international_currency: defaultInternationalCurrency,
        manual_approval_required: manualApprovalRequired,
        branding: brandingForm,
      }),
    onSuccess: () => {
      toast.success('Finance settings updated.');
      queryClient.invalidateQueries({ queryKey: ['finance-settings', activeInstitutionId] });
    },
    onError: (error: unknown) => {
      const message =
        typeof error === 'object' &&
        error &&
        'response' in error &&
        (error as { response?: { data?: { message?: string } } }).response?.data?.message
          ? (error as { response?: { data?: { message?: string } } }).response?.data?.message
          : 'Unable to update finance settings.';
      toast.error(message || 'Unable to update finance settings.');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Institution Settings"
        description="Manage the institution profile, enabled workflows, and finance defaults from one place."
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="features">Features</TabsTrigger>
          <TabsTrigger value="branding">Branding</TabsTrigger>
          <TabsTrigger value="finance">Finance</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="mt-6">
          <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
            <Card title="Institution Model">
              <div className="space-y-4">
                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                    Workspace
                  </p>
                  <p className="mt-2 text-lg font-semibold text-brand-navy">
                    {getWorkspaceLabel(activeInstitution)}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                    Academic Calendar
                  </p>
                  <p className="mt-2 text-lg font-semibold capitalize text-brand-navy">
                    {getAcademicStructureLabel(activeInstitution)}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                    Education Levels
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {levels.map((level) => (
                      <Badge key={level} variant="info">
                        {level}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Institution Code">
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="font-semibold text-brand-navy">School code</p>
                  <p className="mt-2 text-sm text-slate-500">{activeInstitution?.code || '-'}</p>
                </div>
                <Input
                  label="Student ID prefix"
                  value={idPrefix}
                  onChange={(event) => setIdPrefix(event.target.value.toUpperCase())}
                  helperText="Required before enrollment. BN becomes BN00001, BN00002, and so on."
                />
                <Input
                  label="Pass mark"
                  type="number"
                  min={0}
                  max={100}
                  value={passMark}
                  onChange={(event) => setPassMark(event.target.value)}
                  helperText="Automatic promotion uses this average. Manual moves still need a remark."
                />
                <p className="text-sm text-slate-500">
                  Next number: {identityQuery.data?.prefix || idPrefix || '—'}
                  {String(identityQuery.data?.next || 1).padStart(5, '0')}
                </p>
                <Button onClick={() => saveIdentity.mutate()} loading={saveIdentity.isPending}>
                  Save student IDs
                </Button>
              </div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="branding" className="mt-6">
          <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <Card
              title="Letterhead Branding"
              action={
                <Button onClick={() => saveFinanceSettings.mutate()} loading={saveFinanceSettings.isPending}>
                  Save Branding
                </Button>
              }
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Input
                    label="Letterhead Name"
                    value={brandingForm.letterhead_name}
                    onChange={(event) =>
                      setBrandingForm((current) => ({ ...current, letterhead_name: event.target.value }))
                    }
                    placeholder={activeInstitution?.name || 'Institution name'}
                  />
                </div>
                <div className="md:col-span-2">
                  <Input
                    label="Tagline"
                    value={brandingForm.tagline}
                    onChange={(event) =>
                      setBrandingForm((current) => ({ ...current, tagline: event.target.value }))
                    }
                    placeholder="The University of the Future"
                  />
                </div>
                <div className="md:col-span-2">
                  <MediaUploadField
                    label="Institution Logo"
                    value={brandingForm.logo_url}
                    folder="branding/logos"
                    helperText="Upload the real institution logo with live preview."
                    onUploaded={(media) =>
                      setBrandingForm((current) => ({ ...current, logo_url: media?.url || '' }))
                    }
                  />
                </div>
                <Input
                  label="Address Line 1"
                  value={brandingForm.address_line_1}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, address_line_1: event.target.value }))
                  }
                />
                <Input
                  label="Address Line 2"
                  value={brandingForm.address_line_2}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, address_line_2: event.target.value }))
                  }
                />
                <Input
                  label="Primary Phone"
                  value={brandingForm.phone_primary}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, phone_primary: event.target.value }))
                  }
                />
                <Input
                  label="Secondary Phone"
                  value={brandingForm.phone_secondary}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, phone_secondary: event.target.value }))
                  }
                />
                <Input
                  label="Email"
                  value={brandingForm.email}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, email: event.target.value }))
                  }
                />
                <Input
                  label="Website"
                  value={brandingForm.website}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, website: event.target.value }))
                  }
                />
                <Input
                  label="Registrar Name"
                  value={brandingForm.registrar_name}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, registrar_name: event.target.value }))
                  }
                />
                <Input
                  label="Registrar Title"
                  value={brandingForm.registrar_title}
                  onChange={(event) =>
                    setBrandingForm((current) => ({ ...current, registrar_title: event.target.value }))
                  }
                />
                <div className="md:col-span-2">
                  <MediaUploadField
                    label="Registrar Signature"
                    value={brandingForm.signature_url}
                    folder="branding/signatures"
                    helperText="Upload the signature image used on transcript outputs."
                    onUploaded={(media) =>
                      setBrandingForm((current) => ({ ...current, signature_url: media?.url || '' }))
                    }
                  />
                </div>
              </div>
            </Card>

            <Card title="Transcript Preview Header">
              <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6">
                <div className="flex items-start gap-4 border-b border-slate-200 pb-4">
                  {brandingForm.logo_url ? (
                    <img
                      src={brandingForm.logo_url}
                      alt="Institution logo"
                      className="h-20 w-20 rounded-2xl object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-100 text-xs font-semibold text-slate-500">
                      LOGO
                    </div>
                  )}
                  <div className="flex-1">
                    <p className="text-xl font-bold text-brand-navy">
                      {brandingForm.letterhead_name || activeInstitution?.name || 'Institution Name'}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {brandingForm.tagline || 'Institution tagline'}
                    </p>
                    <p className="mt-4 text-sm font-semibold uppercase tracking-[0.16em] text-slate-600">
                      Official Academic Transcript
                    </p>
                  </div>
                </div>
                <div className="grid gap-4 text-sm text-slate-600 md:grid-cols-2">
                  <div>
                    <p>{brandingForm.address_line_1 || 'Address line 1'}</p>
                    <p>{brandingForm.address_line_2 || 'Address line 2'}</p>
                    <p>{brandingForm.website || 'Website'}</p>
                  </div>
                  <div>
                    <p>{brandingForm.phone_primary || 'Primary phone'}</p>
                    <p>{brandingForm.phone_secondary || 'Secondary phone'}</p>
                    <p>{brandingForm.email || 'Email address'}</p>
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-4 text-right">
                  <p className="font-semibold text-brand-navy">
                    {brandingForm.registrar_name || 'Registrar name'}
                  </p>
                  <p className="text-sm text-slate-500">
                    {brandingForm.registrar_title || 'Registrar title'}
                  </p>
                </div>
                {brandingForm.signature_url ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                      Registrar Signature Preview
                    </p>
                    <img
                      src={brandingForm.signature_url}
                      alt="Registrar signature"
                      className="mt-3 h-16 max-w-[220px] object-contain"
                    />
                  </div>
                ) : null}
              </div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="features" className="mt-6">
          <Card title="Feature Segregation">
            <div className="space-y-3">
              <div className="rounded-2xl border border-slate-200 px-4 py-3">
                <p className="font-semibold text-brand-navy">Daycare workflows</p>
                <p className="mt-1 text-sm text-slate-500">
                  {isDaycareInstitution(activeInstitution)
                    ? 'Pickup safeguards, milestone tracking, and session controls are enabled.'
                    : 'Daycare workflows are hidden for this institution profile.'}
                </p>
              </div>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="finance" className="mt-6">
          <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <Card
              title="Finance Defaults"
              action={
                <Button onClick={() => saveFinanceSettings.mutate()} loading={saveFinanceSettings.isPending}>
                  Save Finance Settings
                </Button>
              }
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Input
                    label="Currencies"
                    value={currencyInput}
                    onChange={(event) => setCurrencyInput(event.target.value.toUpperCase())}
                    placeholder="GHS, ZMW, USD"
                  />
                </div>
                <Select
                  label="Default Local Currency"
                  value={defaultLocalCurrency}
                  onChange={(event) => setDefaultLocalCurrency(event.target.value)}
                >
                  {currencyOptions.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Default International Currency"
                  value={defaultInternationalCurrency}
                  onChange={(event) => setDefaultInternationalCurrency(event.target.value)}
                >
                  {currencyOptions.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ))}
                </Select>
                <label className="md:col-span-2 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={manualApprovalRequired}
                    onChange={(event) => setManualApprovalRequired(event.target.checked)}
                  />
                  <span>
                    Require manual fee approval
                    <span className="mt-1 block text-xs text-slate-500">
                      When on, recorded payments need proof of payment, a manager check, then account officer approval
                      before they hit the invoice.
                    </span>
                  </span>
                </label>
              </div>
            </Card>

            <Card title="Current Finance Profile">
              <div className="space-y-4">
                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                    Local students
                  </p>
                  <p className="mt-2 text-lg font-semibold text-brand-navy">{defaultLocalCurrency}</p>
                </div>
                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                    International students
                  </p>
                  <p className="mt-2 text-lg font-semibold text-brand-navy">
                    {defaultInternationalCurrency}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-sm font-semibold text-brand-navy">Enabled currencies</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {currencyOptions.map((currency) => (
                      <Badge key={currency} variant="info">
                        {currency}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default SettingsWorkspacePage;
