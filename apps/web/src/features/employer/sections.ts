export const EMPLOYER_SECTIONS = [
  'dashboard',
  'employees',
  'groups',
  'attendance',
  'payments',
] as const
export type EmployerSection = (typeof EMPLOYER_SECTIONS)[number]

export function sectionPath(section: EmployerSection) {
  return section === 'dashboard' ? '/employer' : `/employer/${section}`
}
