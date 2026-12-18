import { useEffect, useMemo, useState } from 'react';
import type { BaseSyntheticEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Search, UserCircle2, X } from 'lucide-react';
import toast from 'react-hot-toast';

import { eduovaApi, type UploadedMedia } from '../../api/eduovaApi';
import Alert from '../../components/ui/Alert';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import MediaUploadField from '../../components/ui/MediaUploadField';
import PageLoader from '../../components/ui/PageLoader';
import ProgressBar from '../../components/ui/ProgressBar';
import Select from '../../components/ui/Select';
import { getInstitutionLevels, isTertiaryInstitution } from '../../lib/institution';
import { useAuthStore } from '../../store/authStore';
import type { EducationLevelCode } from '../../types/auth';
import PageHeader from '../shared/PageHeader';
import { useCreateStudent } from './hooks/useCreateStudent';

const draftKey = 'eduova.studentEnrollmentDraft';

const enrollmentSchema = z
  .object({
    level: z.string().min(1, 'Education level is required'),
    firstName: z.string().min(2, 'First name is required'),
    lastName: z.string().min(2, 'Last name is required'),
    email: z.string().optional(),
    dateOfBirth: z.string().min(1, 'Date of birth is required'),
    nationality: z.string().min(2, 'Nationality is required'),
    idType: z.string().min(1, 'ID type is required'),
    idNumber: z.string().min(3, 'ID number is required'),
    maritalStatus: z.string().min(1, 'Marital status is required'),
    residentialAddress: z.string().min(5, 'Residential address is required'),
    postalAddress: z.string().min(5, 'Postal address is required'),
    temporaryPassword: z.string().min(8, 'Password must be at least 8 characters'),
    guardianName: z.string().min(3, 'Guardian name is required'),
    guardianPhone: z.string().min(6, 'Guardian phone is required'),
    guardianEmail: z.string().email('Enter a valid email').optional().or(z.literal('')),
    guardianPassword: z.string().optional(),
    sponsorType: z.string().min(1, 'Sponsor type is required'),
    sponsorName: z.string().min(2, 'Sponsor name is required'),
    parentLink: z.string().optional(),
    medicalNotes: z.string().optional(),
    dietaryRestrictions: z.string().optional(),
    pickupPersons: z.string().optional(),
    previousSchool: z.string().optional(),
    previousResults: z.string().optional(),
    qualification: z.string().optional(),
    studentCategory: z.enum(['local', 'international']),
    facultyId: z.string().optional(),
    departmentId: z.string().optional(),
    programId: z.string().optional(),
    groupId: z.string().min(1, 'Class or level assignment is required'),
    intakeId: z.string().optional(),
    feePlan: z.string().min(1, 'Fee plan is required'),
  })
  .superRefine((values, context) => {
    if (values.level === 'TR' && !values.facultyId) {
      context.addIssue({
        code: 'custom',
        path: ['facultyId'],
        message: 'Faculty is required for tertiary enrollment',
      });
    }
    if (values.level === 'TR' && !values.departmentId) {
      context.addIssue({
        code: 'custom',
        path: ['departmentId'],
        message: 'Department is required for tertiary enrollment',
      });
    }
    if (values.level === 'TR' && !values.programId) {
      context.addIssue({
        code: 'custom',
        path: ['programId'],
        message: 'Program is required for tertiary enrollment',
      });
    }
  });

type EnrollmentValues = z.infer<typeof enrollmentSchema>;

interface AcademicGroup {
  id: string;
  name: string;
  code: string;
  group_type: 'class' | 'level';
  level_code: string;
  calendar_type: string;
}

interface AcademicStructureResponse {
  groups: AcademicGroup[];
  intakes?: Array<{ id: string; name: string; year: number; month: string; shift: string; class_id?: string | null }>;
}

interface TertiaryOverview {
  faculties: Array<{ id: string; name: string; code: string }>;
  departments: Array<{ id: string; name: string; code: string; faculty_id: string }>;
  credentials: string[];
  programs: Array<{
    id: string;
    name: string;
    code: string;
    credential: string;
    department_id: string;
    faculty_id: string;
    duration: string;
    calendar: string;
    roadmap_group_ids?: string[];
    roadmap?: {
      level_count: number;
      total_courses: number;
    };
  }>;
}

interface ParentOption {
  id: string;
  full_name: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  role: string;
  is_active: boolean;
}

const collectFormErrorMessages = (value: unknown): string[] => {
  if (!value || typeof value !== 'object') {
    return [];
  }

  if (Array.isArray(value)) {
    return value.flatMap(collectFormErrorMessages);
  }

  const item = value as Record<string, unknown>;
  const messages: string[] = [];

  if (typeof item.message === 'string' && item.message.trim()) {
    messages.push(item.message.trim());
  }

  Object.values(item).forEach((entry) => {
    messages.push(...collectFormErrorMessages(entry));
  });

  return Array.from(new Set(messages));
};

const levelLabels: Partial<Record<EducationLevelCode, string>> = {
  DC: 'Daycare',
  PR: 'Primary',
  JH: 'Junior High',
  SH: 'Senior High',
};

const steps = [
  'Level',
  'Personal',
  'Guardian',
  'Level Specific',
  'Assignment',
  'Review',
];

const studentIdTypeOptions = [
  { value: 'minor', label: 'Minor' },
  { value: 'national_id', label: 'National ID' },
  { value: 'passport', label: 'Passport' },
  { value: 'drivers_license', label: 'Driver License' },
  { value: 'voters_id', label: 'Voter ID' },
  { value: 'other', label: 'Other' },
];

const maritalStatusOptions = [
  { value: 'single', label: 'Single' },
  { value: 'married', label: 'Married' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'widowed', label: 'Widowed' },
];

const sponsorTypeOptions = [
  { value: 'self', label: 'Self Sponsored' },
  { value: 'parent', label: 'Parent' },
  { value: 'spouse', label: 'Spouse' },
  { value: 'ngo', label: 'NGO' },
  { value: 'other', label: 'Other' },
];

const defaultValues: EnrollmentValues = {
  level: '',
  firstName: '',
  lastName: '',
  email: '',
  dateOfBirth: '',
  nationality: '',
  idType: '',
  idNumber: '',
  maritalStatus: 'single',
  residentialAddress: '',
  postalAddress: '',
  temporaryPassword: '',
  guardianName: '',
  guardianPhone: '',
  guardianEmail: '',
  guardianPassword: '',
  sponsorType: 'self',
  sponsorName: '',
  parentLink: '',
  medicalNotes: '',
  dietaryRestrictions: '',
  pickupPersons: '',
  previousSchool: '',
  previousResults: '',
  qualification: '',
  studentCategory: 'local',
  facultyId: '',
  departmentId: '',
  programId: '',
  groupId: '',
  intakeId: '',
  feePlan: 'Standard Term Plan',
};

const StudentEnrollmentForm = () => {
  const navigate = useNavigate();
  const institution = useAuthStore((state) => state.institution);
  const tenantContext = useAuthStore((state) => state.tenantContext);
  const activeInstitution = tenantContext || institution;
  const activeInstitutionId = activeInstitution?.id || null;
  const allowedLevels = getInstitutionLevels(activeInstitution);
  const activeLevelSet = useMemo<EducationLevelCode[]>(
    () => (allowedLevels.length ? allowedLevels : []),
    [allowedLevels]
  );
  const defaultLevel = activeLevelSet[0] || '';
  const isTertiaryOnly = activeLevelSet.length === 1 && activeLevelSet[0] === 'TR';
  const isBasicOnly = activeLevelSet.length > 0 && !activeLevelSet.includes('TR');
  const assignmentLabel = isTertiaryOnly ? 'Level' : isBasicOnly ? 'Class' : 'Class or Level';
  const roadmapLabel = isTertiaryOnly ? 'program roadmap' : 'class placement';
  const [step, setStep] = useState(0);
  const createStudent = useCreateStudent();
  const { data: structure, isLoading: structureLoading } = useQuery<AcademicStructureResponse>({
    queryKey: ['academic-structure', 'enrollment', activeInstitutionId],
    queryFn: () => eduovaApi.academics.structure(),
    enabled: Boolean(activeInstitutionId),
  });
  const { data: tertiaryOverview, isLoading: tertiaryLoading } = useQuery<TertiaryOverview>({
    queryKey: ['tertiary-overview', 'enrollment', activeInstitutionId],
    queryFn: () => eduovaApi.tertiary.overview(),
    enabled: Boolean(activeInstitutionId && isTertiaryInstitution(activeInstitution)),
  });

  const [parentSearch, setParentSearch] = useState('');
  const [parentSearchOpen, setParentSearchOpen] = useState(false);
  const [selectedParent, setSelectedParent] = useState<ParentOption | null>(null);
  const [parentDebounceTimer, setParentDebounceTimer] = useState<number | null>(null);
  const [studentPhoto, setStudentPhoto] = useState<UploadedMedia | null>(null);
  const [idCardFront, setIdCardFront] = useState<UploadedMedia | null>(null);
  const [idCardBack, setIdCardBack] = useState<UploadedMedia | null>(null);

  const parentsQuery = useQuery<ParentOption[]>({
    queryKey: ['parents-search', parentSearch, activeInstitutionId],
    queryFn: () => eduovaApi.users.searchParents(parentSearch, 15),
    enabled: Boolean(activeInstitutionId) && parentSearchOpen,
    staleTime: 1000 * 30,
  });
  const parentResults: ParentOption[] = parentsQuery.data ?? [];
  const parentsLoading = parentsQuery.isFetching;

  const savedDraft = useMemo(() => {
    const draft = window.localStorage.getItem(draftKey);
    return draft ? (JSON.parse(draft) as Partial<EnrollmentValues>) : null;
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm<EnrollmentValues>({
    resolver: zodResolver(enrollmentSchema),
    defaultValues: {
      ...defaultValues,
      ...savedDraft,
      level:
        savedDraft?.level && activeLevelSet.includes(savedDraft.level as EducationLevelCode)
          ? savedDraft.level
          : defaultLevel,
    },
  });

  const values = watch();
  const completion = ((step + 1) / steps.length) * 100;
  const groups: AcademicGroup[] = (structure?.groups || []).filter((item: AcademicGroup) =>
    activeLevelSet.includes(item.level_code as EducationLevelCode)
  );
  const faculties: TertiaryOverview['faculties'] = useMemo(
    () => tertiaryOverview?.faculties || [],
    [tertiaryOverview?.faculties]
  );
  const departments: TertiaryOverview['departments'] = (tertiaryOverview?.departments || []).filter(
    (item: TertiaryOverview['departments'][number]) =>
      !values.facultyId || item.faculty_id === values.facultyId
  );
  const qualifications = tertiaryOverview?.credentials || [];
  const programs: TertiaryOverview['programs'] = (tertiaryOverview?.programs || []).filter(
    (item: TertiaryOverview['programs'][number]) =>
      (!values.facultyId || item.faculty_id === values.facultyId) &&
      (!values.departmentId || item.department_id === values.departmentId)
  );
  const selectedProgram = programs.find(
    (item: TertiaryOverview['programs'][number]) => item.id === values.programId
  );
  const availableGroups = groups.filter((item: AcademicGroup) => {
    if (item.level_code !== values.level) {
      return false;
    }
    if (values.level !== 'TR' || !selectedProgram?.roadmap_group_ids?.length) {
      return true;
    }
    return selectedProgram.roadmap_group_ids.includes(item.id);
  });
  const selectedGroup = availableGroups.find((item: AcademicGroup) => item.id === values.groupId);

  useEffect(() => {
    window.localStorage.setItem(draftKey, JSON.stringify(values));
  }, [values]);

  useEffect(() => {
    if (!activeLevelSet.includes(values.level as EducationLevelCode)) {
      setValue('level', defaultLevel);
      setValue('groupId', '');
      setValue('facultyId', '');
      setValue('departmentId', '');
      setValue('programId', '');
    }
  }, [activeLevelSet, defaultLevel, setValue, values.level]);

  useEffect(() => {
    if (values.groupId && !availableGroups.some((item) => item.id === values.groupId)) {
      setValue('groupId', '');
    }
  }, [availableGroups, setValue, values.groupId]);

  useEffect(() => {
    if (values.facultyId && !departments.some((item) => item.id === values.departmentId)) {
      setValue('departmentId', '');
      setValue('programId', '');
    }
  }, [departments, setValue, values.departmentId, values.facultyId]);

  useEffect(() => {
    if (values.departmentId && !programs.some((item) => item.id === values.programId)) {
      setValue('programId', '');
    }
  }, [programs, setValue, values.departmentId, values.programId]);

  useEffect(() => {
    if (values.level !== 'TR') {
      return;
    }

    if (!values.facultyId && faculties.length === 1) {
      setValue('facultyId', faculties[0].id);
    }
  }, [faculties, setValue, values.facultyId, values.level]);

  useEffect(() => {
    if (values.level !== 'TR') {
      return;
    }

    const selectedDepartment = (tertiaryOverview?.departments || []).find(
      (item: TertiaryOverview['departments'][number]) => item.id === values.departmentId
    );

    if (selectedDepartment && values.facultyId !== selectedDepartment.faculty_id) {
      setValue('facultyId', selectedDepartment.faculty_id);
    }

    if (!values.departmentId && departments.length === 1) {
      setValue('departmentId', departments[0].id);
    }
  }, [
    departments,
    setValue,
    tertiaryOverview?.departments,
    values.departmentId,
    values.facultyId,
    values.level,
  ]);

  useEffect(() => {
    if (values.level !== 'TR') {
      return;
    }

    const selectedProgramEntry = (tertiaryOverview?.programs || []).find(
      (item: TertiaryOverview['programs'][number]) => item.id === values.programId
    );

    if (selectedProgramEntry) {
      if (values.facultyId !== selectedProgramEntry.faculty_id) {
        setValue('facultyId', selectedProgramEntry.faculty_id);
      }
      if (values.departmentId !== selectedProgramEntry.department_id) {
        setValue('departmentId', selectedProgramEntry.department_id);
      }
      if (!values.qualification) {
        setValue('qualification', selectedProgramEntry.credential);
      }
      if (
        selectedProgramEntry.roadmap_group_ids?.length === 1 &&
        values.groupId !== selectedProgramEntry.roadmap_group_ids[0]
      ) {
        setValue('groupId', selectedProgramEntry.roadmap_group_ids[0]);
      }
      return;
    }

    if (!values.programId && programs.length === 1) {
      setValue('programId', programs[0].id);
      if (!values.qualification) {
        setValue('qualification', programs[0].credential);
      }
    }
  }, [
    programs,
    setValue,
    tertiaryOverview?.programs,
    values.departmentId,
    values.facultyId,
      values.groupId,
    values.level,
    values.programId,
    values.qualification,
  ]);

  const handleParentSearchChange = (text: string) => {
    setParentSearch(text);
    if (parentDebounceTimer) window.clearTimeout(parentDebounceTimer);
    const timer = window.setTimeout(() => {
      setParentSearchOpen(true);
    }, 250);
    setParentDebounceTimer(timer);
  };

  const handleSelectParent = (parent: ParentOption) => {
    setSelectedParent(parent);
    setValue('parentLink', parent.id);
    if (!values.guardianName) {
      setValue('guardianName', parent.full_name);
    }
    if (!values.guardianPhone && parent.phone) {
      setValue('guardianPhone', String(parent.phone));
    }
    setParentSearch('');
    setParentSearchOpen(false);
    toast.success(`Linked parent: ${parent.full_name}`);
  };

  const handleClearParent = () => {
    setSelectedParent(null);
    setValue('parentLink', '');
    setParentSearch('');
    setParentSearchOpen(false);
  };

  const nextStep = async () => {
    const fieldsByStep: Array<Array<keyof EnrollmentValues>> = [
      ['level'],
      [
        'firstName',
        'lastName',
        'email',
        'dateOfBirth',
        'nationality',
        'idType',
        'idNumber',
        'maritalStatus',
        'residentialAddress',
        'postalAddress',
        'temporaryPassword',
      ],
      ['guardianName', 'guardianPhone', 'sponsorType', 'sponsorName'],
      values.level === 'TR'
        ? ['facultyId', 'departmentId', 'programId', 'qualification', 'studentCategory']
        : [],
      ['groupId', 'feePlan'],
      [],
    ];

    const isValid = await trigger(fieldsByStep[step]);
    if (isValid) {
      setStep((current) => Math.min(current + 1, steps.length - 1));
    }
  };

  const previousStep = () => setStep((current) => Math.max(current - 1, 0));

  const onSubmit = handleSubmit(
    async (payload) => {
      try {
        await createStudent.mutateAsync({
          level_code: payload.level,
          first_name: payload.firstName,
          last_name: payload.lastName,
          email: payload.email || undefined,
          date_of_birth: payload.dateOfBirth,
          nationality: payload.nationality,
          id_type: payload.idType,
          id_number: payload.idNumber,
          admission_intake_id: payload.intakeId || undefined,
          admission_intake_name:
            (structure?.intakes || []).find((item: NonNullable<AcademicStructureResponse['intakes']>[number]) => item.id === payload.intakeId)?.name || undefined,
          shift: (structure?.intakes || []).find((item: NonNullable<AcademicStructureResponse['intakes']>[number]) => item.id === payload.intakeId)?.shift || undefined,
          marital_status: payload.maritalStatus,
          residential_address: payload.residentialAddress,
          postal_address: payload.postalAddress,
          sponsor_type: payload.sponsorType,
          sponsor_name: payload.sponsorName,
          photo_url: studentPhoto?.url || undefined,
          id_card_front_url: idCardFront?.url || undefined,
          id_card_back_url: idCardBack?.url || undefined,
          temporary_password: payload.temporaryPassword,
          guardian_name: payload.guardianName,
          guardian_phone: payload.guardianPhone,
          guardian_email: payload.guardianEmail || undefined,
          guardian_password: payload.guardianPassword || undefined,
          parent_link: payload.parentLink || undefined,
          medical_notes: payload.medicalNotes || undefined,
          dietary_restrictions: payload.dietaryRestrictions || undefined,
          pickup_persons: payload.pickupPersons || undefined,
          previous_school: payload.previousSchool || undefined,
          previous_results: payload.previousResults || undefined,
          qualification: payload.qualification || undefined,
          student_category: payload.studentCategory,
          faculty_id: payload.facultyId || undefined,
          department_id: payload.departmentId || undefined,
          program_id: payload.programId || undefined,
          group_id: payload.groupId,
          fee_plan: payload.feePlan,
        });
        window.localStorage.removeItem(draftKey);
        navigate('/students');
      } catch (_error) {
        // The mutation already shows a toast; keep the form open for correction/retry.
      }
    },
    (formErrors) => {
      const errorFields = Object.keys(formErrors);
      if (
        errorFields.some((field) =>
          ['facultyId', 'departmentId', 'programId', 'qualification', 'studentCategory'].includes(field)
        )
      ) {
        setStep(3);
      } else if (errorFields.some((field) => ['groupId', 'feePlan'].includes(field))) {
        setStep(4);
      } else if (
        errorFields.some((field) =>
          ['guardianName', 'guardianPhone', 'sponsorType', 'sponsorName'].includes(field)
        )
      ) {
        setStep(2);
      } else if (
        errorFields.some((field) =>
          [
            'firstName',
            'lastName',
            'email',
            'dateOfBirth',
            'nationality',
            'idType',
            'idNumber',
            'maritalStatus',
            'residentialAddress',
            'postalAddress',
            'temporaryPassword',
          ].includes(field)
        )
      ) {
        setStep(1);
      } else {
        setStep(0);
      }
      const [firstError] = collectFormErrorMessages(formErrors);
      toast.error(
        firstError
          ? `Enrollment cannot be submitted yet: ${firstError}`
          : 'Please complete the required enrollment fields before submitting.'
      );
    }
  );

  const handleFormSubmit = async (event: BaseSyntheticEvent) => {
    event.preventDefault();

    if (step < steps.length - 1) {
      await nextStep();
      return;
    }

    await onSubmit(event);
  };

  if (structureLoading || tertiaryLoading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enroll Student"
        description={`Capture learner information in a guided flow for ${activeInstitution?.name || 'the selected school'}.`}
      />

      <Card title={`Step ${step + 1} of ${steps.length}`} description={steps[step]}>
        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-sm font-medium text-slate-500">
              <span>Enrollment Progress</span>
              <span>{Math.round(completion)}%</span>
            </div>
            <ProgressBar value={completion} />
          </div>
          <div className="grid gap-2 md:grid-cols-6">
            {steps.map((item, index) => (
              <div
                key={item}
                className={`rounded-2xl px-3 py-2 text-center text-xs font-semibold ${
                  index <= step ? 'bg-brand-navy text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {item}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <form className="space-y-6" onSubmit={handleFormSubmit}>
        {step === 0 ? (
          <Card title="Education Level" description="Choose the pathway available for this school.">
            <Select label="Education Level" error={errors.level?.message} {...register('level')}>
              {activeLevelSet.map((level) => (
                <option key={level} value={level}>
                  {levelLabels[level]}
                </option>
              ))}
            </Select>
          </Card>
        ) : null}

        {step === 1 ? (
          <Card title="Personal Information" description="Capture core student biodata and login credentials.">
            <div className="grid gap-4 xl:grid-cols-2">
              <Input label="First Name" error={errors.firstName?.message} {...register('firstName')} />
              <Input label="Last Name" error={errors.lastName?.message} {...register('lastName')} />
              <Input label="Email" error={errors.email?.message} {...register('email')} />
              <Input
                label="Date of Birth"
                type="date"
                error={errors.dateOfBirth?.message}
                {...register('dateOfBirth')}
              />
              <Input
                label="Nationality"
                error={errors.nationality?.message}
                {...register('nationality')}
              />
              <Select label="ID Type" error={errors.idType?.message} {...register('idType')}>
                <option value="">Select ID type</option>
                {studentIdTypeOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
              <Input
                label={values.idType === 'minor' ? 'Parent or Guardian ID Number' : 'ID Number'}
                error={errors.idNumber?.message}
                {...register('idNumber')}
              />
              {values.idType === 'minor' ? (
                <p className="xl:col-span-2 text-xs text-slate-500">
                  This learner is a minor, so enter the parent or guardian ID instead of a child ID.
                </p>
              ) : null}
              <Select
                label="Marital Status"
                error={errors.maritalStatus?.message}
                {...register('maritalStatus')}
              >
                {maritalStatusOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
              <Input
                label="Residential Address"
                error={errors.residentialAddress?.message}
                {...register('residentialAddress')}
              />
              <Input
                label="Postal Address"
                error={errors.postalAddress?.message}
                {...register('postalAddress')}
              />
              <Input
                label="Student Password"
                type="password"
                error={errors.temporaryPassword?.message}
                {...register('temporaryPassword')}
              />
              <div className="xl:col-span-2">
                <div className="grid gap-4 md:grid-cols-3">
                  <MediaUploadField
                    label="Student Photo"
                    value={studentPhoto?.url || ''}
                    folder="students/photos"
                    helperText="Upload the actual student passport photo."
                    onUploaded={setStudentPhoto}
                  />
                  <MediaUploadField
                    label="ID Card Front"
                    value={idCardFront?.url || ''}
                    folder="students/id-cards"
                    helperText="Upload the front side of the student ID card."
                    onUploaded={setIdCardFront}
                  />
                  <MediaUploadField
                    label="ID Card Back"
                    value={idCardBack?.url || ''}
                    folder="students/id-cards"
                    helperText="Upload the back side of the student ID card."
                    onUploaded={setIdCardBack}
                  />
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        {step === 2 ? (
          <Card title="Guardian Information" description="Add the primary guardian or link an existing parent account.">
            <div className="grid gap-4 xl:grid-cols-2">
              <Input
                label="Guardian Name"
                error={errors.guardianName?.message}
                {...register('guardianName')}
              />
              <Input
                label="Guardian Phone"
                error={errors.guardianPhone?.message}
                {...register('guardianPhone')}
              />
              <Input
                label="Guardian Email (optional)"
                type="email"
                {...register('guardianEmail')}
              />
              <Input
                label="Guardian Login Password"
                type="password"
                helperText="Creates a parent login if you do not link an existing parent. Default is the student temporary password if left blank."
                {...register('guardianPassword')}
              />
              <Select label="Sponsor Type" error={errors.sponsorType?.message} {...register('sponsorType')}>
                {sponsorTypeOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
              <Input
                label="Sponsor Name"
                error={errors.sponsorName?.message}
                {...register('sponsorName')}
              />
              <div className="xl:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Link Existing Parent User
                </label>
                {selectedParent ? (
                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-brand-gold/30 bg-brand-gold/[0.06] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-slate-200">
                        <UserCircle2 className="h-5 w-5 text-brand-navy" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-brand-navy">
                          {selectedParent.full_name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {[selectedParent.email, selectedParent.phone].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={<X className="h-4 w-4" />}
                      onClick={handleClearParent}
                    >
                      Unlink
                    </Button>
                  </div>
                ) : (
                  <div className="relative">
                    <Input
                      value={parentSearch}
                      onChange={(event) => handleParentSearchChange(event.target.value)}
                      onFocus={() => setParentSearchOpen(true)}
                      onBlur={() => window.setTimeout(() => setParentSearchOpen(false), 200)}
                      placeholder="Search by parent name, email, or phone…"
                      prefix={<Search className="h-4 w-4 text-slate-400" />}
                    />
                    {parentSearchOpen ? (
                      <div className="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
                        {parentsLoading ? (
                          <div className="px-4 py-6 text-center text-sm text-slate-400">
                            Searching parents…
                          </div>
                        ) : parentResults.length === 0 ? (
                          <div className="px-4 py-6 text-center text-sm text-slate-400">
                            {parentSearch.trim()
                              ? 'No matching parent accounts found.'
                              : 'Start typing to search registered parents.'}
                          </div>
                        ) : (
                          parentResults.map((parent) => (
                            <button
                              key={parent.id}
                              type="button"
                              className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-brand-navy/[0.03]"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => handleSelectParent(parent)}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-navy/5 text-brand-navy">
                                <UserCircle2 className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-brand-navy">
                                  {parent.full_name}
                                </p>
                                <p className="truncate text-xs text-slate-500">
                                  {[parent.email, parent.phone].filter(Boolean).join(' · ')}
                                </p>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                    <p className="mt-1.5 text-xs text-slate-400">
                      Skip to create a new guardian account during enrollment.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </Card>
        ) : null}

        {step === 3 ? (
          <Card title="School-Specific Details" description="The fields below adapt to the selected level.">
            <div className="grid gap-4 xl:grid-cols-2">
              {values.level === 'DC' ? (
                <>
                  <Input label="Medical Form Notes" {...register('medicalNotes')} />
                  <Input label="Dietary Restrictions" {...register('dietaryRestrictions')} />
                  <Input label="Pickup Persons" {...register('pickupPersons')} />
                </>
              ) : null}
              {values.level === 'PR' ? <Input label="Previous School" {...register('previousSchool')} /> : null}
              {(values.level === 'JH' || values.level === 'SH') ? (
                <>
                  <Input label="Previous Results Reference" {...register('previousResults')} />
                </>
              ) : null}
              {values.level === 'TR' ? (
                <>
                  <Select label="Faculty" error={errors.facultyId?.message} {...register('facultyId')}>
                    <option value="">Select faculty</option>
                    {faculties.map((faculty) => (
                      <option key={faculty.id} value={faculty.id}>
                        {faculty.name}
                      </option>
                    ))}
                  </Select>
                  <Select label="Department" error={errors.departmentId?.message} {...register('departmentId')}>
                    <option value="">Select department</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </Select>
                  <Select label="Program" error={errors.programId?.message} {...register('programId')}>
                    <option value="">Select program</option>
                    {programs.map((program) => (
                      <option key={program.id} value={program.id}>
                        {program.name}
                      </option>
                    ))}
                  </Select>
                  <Select label="Qualification" error={errors.qualification?.message} {...register('qualification')}>
                    <option value="">Select qualification</option>
                    {qualifications.map((qualification: string) => (
                      <option key={qualification} value={qualification}>
                        {qualification}
                      </option>
                    ))}
                  </Select>
                  <Select
                    label="Student Category"
                    error={errors.studentCategory?.message}
                    {...register('studentCategory')}
                  >
                    <option value="local">Local</option>
                    <option value="international">International</option>
                  </Select>
                  {selectedProgram ? (
                    <div className="xl:col-span-2">
                      <Alert
                        title="Program-linked enrollment"
                          message={`${selectedProgram.name} automatically keeps faculty, department, and qualification aligned. Duration: ${selectedProgram.duration}. Calendar: ${selectedProgram.calendar}. Roadmap: ${selectedProgram.roadmap?.level_count || selectedProgram.roadmap_group_ids?.length || 0} levels and ${selectedProgram.roadmap?.total_courses || 0} courses.`}
                        variant="info"
                      />
                    </div>
                  ) : null}
                </>
              ) : null}
              {values.level === 'PR' ? (
                <div className="xl:col-span-2">
                  <Alert
                    title="Primary intake"
                    message="Previous school history will be used to guide placement and fees."
                    variant="info"
                  />
                </div>
              ) : null}
            </div>
          </Card>
        ) : null}

        {step === 4 ? (
          <Card
            title={`${assignmentLabel} Assignment And Fees`}
            description={`Assign the learner to the right ${assignmentLabel.toLowerCase()} and fee plan.`}
          >
            <div className="grid gap-4 xl:grid-cols-2">
              <Select label={`Assigned ${assignmentLabel}`} error={errors.groupId?.message} {...register('groupId')}>
                <option value="">Select assignment</option>
                {availableGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name} ({group.code})
                  </option>
                ))}
              </Select>
              <Select label="Admission intake" {...register('intakeId')}>
                <option value="">Select intake</option>
                {(structure?.intakes || [])
                  .filter((intake: NonNullable<AcademicStructureResponse['intakes']>[number]) => !intake.class_id || intake.class_id === values.groupId)
                  .map((intake: NonNullable<AcademicStructureResponse['intakes']>[number]) => (
                    <option key={intake.id} value={intake.id}>
                      {intake.name}
                    </option>
                  ))}
              </Select>
              <Input label="Fee Structure" error={errors.feePlan?.message} {...register('feePlan')} />
              <div className="xl:col-span-2 rounded-3xl bg-slate-50 p-5">
                <p className="text-sm font-semibold text-brand-navy">Fee Preview</p>
                <p className="mt-2 text-sm text-slate-600">
                  Tuition and fee lines will follow the selected {assignmentLabel.toLowerCase()} and the school setup.
                </p>
              </div>
            </div>
          </Card>
        ) : null}

        {step === 5 ? (
          <Card title="Review and Submit" description="Confirm all details before creating the student record.">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Student</p>
                {studentPhoto?.url ? (
                  <img
                    src={studentPhoto.url}
                    alt="Student preview"
                    className="mt-3 h-16 w-16 rounded-2xl object-cover ring-1 ring-slate-200"
                  />
                ) : null}
                <p className="mt-2 font-semibold text-brand-navy">
                  {[values.firstName, values.lastName].filter(Boolean).join(' ') || 'Not provided'}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {levelLabels[values.level as EducationLevelCode] || values.level}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {values.nationality || 'Nationality pending'} · {values.idNumber || 'ID pending'}
                </p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Guardian</p>
                <p className="mt-2 font-semibold text-brand-navy">{values.guardianName || 'Not provided'}</p>
                <p className="mt-1 text-sm text-slate-500">{values.guardianPhone || 'No phone yet'}</p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Sponsor</p>
                <p className="mt-2 font-semibold text-brand-navy">{values.sponsorName || 'Not provided'}</p>
                <p className="mt-1 text-sm text-slate-500">
                  {sponsorTypeOptions.find((item) => item.value === values.sponsorType)?.label ||
                    values.sponsorType ||
                    'Sponsor type pending'}
                </p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">{assignmentLabel} Assignment</p>
                <p className="mt-2 font-semibold text-brand-navy">
                  {selectedGroup?.name || 'Pending assignment'}
                </p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Addresses</p>
                <p className="mt-2 font-semibold text-brand-navy">
                  {values.residentialAddress || 'Residential address pending'}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {values.postalAddress || 'Postal address pending'}
                </p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Identity Uploads</p>
                <p className="mt-2 font-semibold text-brand-navy">
                  {studentPhoto?.url ? 'Student photo uploaded' : 'Student photo pending'}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {idCardFront?.url ? 'Front ID uploaded' : 'Front ID pending'} ·{' '}
                  {idCardBack?.url ? 'Back ID uploaded' : 'Back ID pending'}
                </p>
              </div>
              <div className="surface-muted p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Fee Plan</p>
                <p className="mt-2 font-semibold text-brand-navy">{values.feePlan}</p>
              </div>
              {values.level === 'TR' ? (
                <div className="surface-muted p-4 md:col-span-2">
                  <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Tertiary Roadmap</p>
                  <p className="mt-2 font-semibold text-brand-navy">
                    {selectedProgram?.name || 'Program not selected'}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {selectedProgram
                      ? `${values.studentCategory === 'international' ? 'International' : 'Local'} student · ${
                          selectedProgram.credential
                        } · ${selectedProgram.duration} · ${selectedProgram.calendar}`
                      : 'Faculty, department, program, and student category will drive the semester roadmap.'}
                  </p>
                </div>
              ) : (
                <div className="surface-muted p-4 md:col-span-2">
                  <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Placement Note</p>
                  <p className="mt-2 text-sm text-slate-600">
                    The learner will follow the {roadmapLabel} tied to the selected {assignmentLabel.toLowerCase()}.
                  </p>
                </div>
              )}
            </div>
          </Card>
        ) : null}

        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" onClick={previousStep} disabled={step === 0}>
            Previous
          </Button>
          <div className="flex gap-3">
            {step < steps.length - 1 ? (
              <Button key="continue-enrollment" type="button" onClick={nextStep}>
                Continue
              </Button>
            ) : (
              <Button key="submit-enrollment" type="submit" loading={createStudent.isPending}>
                Submit Enrollment
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};

export default StudentEnrollmentForm;
