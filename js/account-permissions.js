/** Stored permissions are explicit. Older editor accounts retain their existing tools. */
export const ACCOUNT_PERMISSIONS = [
  { key: 'calendar', label: 'Manage calendar', description: 'Add and edit their calendar events.' },
  { key: 'messages', label: 'Manage messages', description: 'Send, edit and delete shul messages.' },
  { key: 'lectures', label: 'Manage lectures', description: 'Organize, preview, publish and unpublish recordings.' },
  { key: 'scheduleMessages', label: 'Schedule messages', description: 'Prepare and copy schedule messages.' },
  { key: 'seating', label: 'Manage seating', description: 'Arrange seats and manage shared seating charts.' },
  { key: 'yahrzeits', label: 'Yahrzeit Calendar', description: 'Manage members and their yahrzeit dates.' },
  { key: 'tvView', label: 'View shul screen', description: 'See the shared shul screen.' },
  { key: 'tv', label: 'Manage shul screen', description: 'Edit and control the shul screen. Includes viewing.' },
  { key: 'phoneBook', label: 'View phone book', description: 'Search names, addresses and contact details in Info.' },
  { key: 'officeDemo', label: 'Shul office demo', description: 'Practice with fictional records, payments and message previews only.' },
  { key: 'billing', label: 'Billing & balances', description: 'Manage household balances, charges and payments.' },
];

export function accountPermissions(user) {
  return Object.fromEntries(ACCOUNT_PERMISSIONS.map(({ key }) => [key,
    user?.role === 'owner' || (user?.permissions ? user.permissions[key] === true || key === 'tvView' && user.permissions.tv === true
      : user?.role === 'editor' && ['calendar', 'messages', 'scheduleMessages'].includes(key))]));
}

export const hasAccountPermission = (user, key) => accountPermissions(user)[key] === true;

// Older session services can still authorize existing tools, but do not
// advertise either office tool. Wait for an explicit grant even for the owner UI.
export const hasSessionPermission = (user, key) => ['officeDemo','billing'].includes(key)
  ? user?.permissions?.[key] === true : hasAccountPermission(user, key);

export function updatedAccountPermissions(user, key, checked) {
  const permissions = { ...accountPermissions(user), [key]: checked };
  if (key === 'tv' && checked) permissions.tvView = true;
  if (key === 'tvView' && !checked) permissions.tv = false;
  return permissions;
}

export function validatedAccountPermissions(value, previous = {}) {
  const keys = ACCOUNT_PERMISSIONS.map(item => item.key);
  const optional = ['tvView', 'lectures', 'phoneBook', 'officeDemo', 'billing'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))
    || keys.some(key => optional.includes(key) && value[key] === undefined ? false : typeof value[key] !== 'boolean')) throw Object.assign(new Error('Choose each access switch.'), { status: 400 });
  const previousView = previous.tv && !value.tv ? false : previous.tvView;
  return Object.fromEntries(keys.map(key => [key, key === 'tvView' ? value.tv === true || (value.tvView ?? previousView ?? false) : value[key] ?? (previous[key] === true)]));
}
