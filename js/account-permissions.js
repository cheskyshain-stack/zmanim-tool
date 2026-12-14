/** Stored permissions are explicit. Older editor accounts retain their existing tools. */
export const ACCOUNT_PERMISSIONS = [
  { key: 'calendar', label: 'Manage calendar', description: 'Add and edit their calendar events.' },
  { key: 'messages', label: 'Manage messages', description: 'Send, edit and delete shul messages.' },
  { key: 'scheduleMessages', label: 'Schedule messages', description: 'Prepare and copy schedule messages.' },
  { key: 'seating', label: 'Manage seating', description: 'Arrange seats and manage shared seating charts.' },
  { key: 'yahrzeits', label: 'Yahrzeit Calendar', description: 'Manage members and their yahrzeit dates.' },
  { key: 'tv', label: 'Shul View controls', description: 'Manage the TV announcements, dedications and display.' },
];

export function accountPermissions(user) {
  return Object.fromEntries(ACCOUNT_PERMISSIONS.map(({ key }) => [key,
    user?.role === 'owner' || (user?.permissions ? user.permissions[key] === true
      : user?.role === 'editor' && ['calendar', 'messages', 'scheduleMessages'].includes(key))]));
}

export const hasAccountPermission = (user, key) => accountPermissions(user)[key] === true;

export function validatedAccountPermissions(value) {
  const keys = ACCOUNT_PERMISSIONS.map(item => item.key);
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))
    || keys.some(key => typeof value[key] !== 'boolean')) throw Object.assign(new Error('Choose each access switch.'), { status: 400 });
  return Object.fromEntries(keys.map(key => [key, value[key]]));
}
