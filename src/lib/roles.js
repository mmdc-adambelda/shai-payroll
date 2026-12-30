import { ROLES } from './supabase'

// Keep in step with supabase_schema_v5.sql, which enforces the same rules.
export const ROLE_LABELS = {
  [ROLES.SUPER_ADMIN]: 'Super Admin',
  [ROLES.ADMIN]:       'Admin',
  [ROLES.MANAGER]:     'Manager',
  [ROLES.STAFF]:       'Staff',
}

// See other employees' records
export const canViewAll = (role) => [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.MANAGER].includes(role)

// Change other employees' records, approve requests, process payroll
export const canManage = (role) => [ROLES.SUPER_ADMIN, ROLES.MANAGER].includes(role)
