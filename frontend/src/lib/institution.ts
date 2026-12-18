import type { InstitutionSummary, UserRole } from '../types/auth';

export const DEFAULT_LEVELS = ['PR', 'JH', 'SH'] as const;
export const PLATFORM_LEVELS = ['DC', 'PR', 'JH', 'SH'] as const;

export const getInstitutionLevels = (institution?: InstitutionSummary | null) => {
  const levels = institution?.education_levels?.length
    ? institution.education_levels
    : institution?.code === 'MASTER'
      ? [...PLATFORM_LEVELS]
      : [];
  return levels.filter((level) => level !== 'TR');
};

export const hasLevel = (institution: InstitutionSummary | null | undefined, level: string) =>
  getInstitutionLevels(institution).includes(level as never);

export const isTertiaryInstitution = (_institution?: InstitutionSummary | null) => false;

export const isDaycareInstitution = (institution?: InstitutionSummary | null) =>
  hasLevel(institution, 'DC');

export const isBasicInstitution = (institution?: InstitutionSummary | null) =>
  hasLevel(institution, 'PR') ||
  hasLevel(institution, 'JH') ||
  hasLevel(institution, 'SH');

export const supportsAcademics = (institution?: InstitutionSummary | null) =>
  isBasicInstitution(institution) || isTertiaryInstitution(institution);

export const supportsBasicAttendance = supportsAcademics;

export const supportsFinance = (institution?: InstitutionSummary | null) =>
  isDaycareInstitution(institution) || isBasicInstitution(institution) || isTertiaryInstitution(institution);

export const supportsAnalytics = supportsFinance;

export const getAcademicStructureLabel = (institution?: InstitutionSummary | null) => {
  if (hasLevel(institution, 'SH') || hasLevel(institution, 'JH') || hasLevel(institution, 'PR')) {
    return 'term';
  }

  return 'session';
};

export const getWorkspaceLabel = (institution?: InstitutionSummary | null) => {
  const levels = getInstitutionLevels(institution);
  if (levels.length === 1 && levels[0] === 'DC') {
    return 'Daycare';
  }
  if (levels.includes('DC') && levels.length > 1) {
    return 'Daycare and School';
  }
  if (levels.includes('SH')) {
    return 'Basic and Secondary';
  }
  if (levels.includes('PR')) {
    return 'Basic Education';
  }
  return 'Institution';
};

export const getRoleHomeTitle = (role: UserRole | null, institution?: InstitutionSummary | null) => {
  switch (role) {
    case 'teacher':
      return 'Teacher Workspace';
    case 'student':
      return 'Student Workspace';
    case 'parent':
      return 'Parent Workspace';
    case 'super_admin':
      return 'Platform Workspace';
    default:
      return `${getWorkspaceLabel(institution)} Operations Portal`;
  }
};
