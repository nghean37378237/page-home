import {
  AppUser,
  GroupAccessScope,
  GroupRecord,
  TabKey,
  UserAccount,
  areStaffNamesEquivalent,
} from '../types';

export function findMatchingAccountForUser(
  accounts: readonly UserAccount[] | undefined | null,
  user: Pick<AppUser, 'id' | 'name' | 'email' | 'role'>
): UserAccount | undefined {
  if (!Array.isArray(accounts) || accounts.length === 0) return undefined;

  const userId = (user.id || '').trim();
  const userNameLower = (user.name || '').trim().toLowerCase();
  const userEmailLower = (user.email || '').trim().toLowerCase();

  if (userId) {
    const byId = accounts.find((a) => a.id === userId);
    if (byId) return byId;
  }

  if (userEmailLower) {
    const byEmail = accounts.find(
      (a) => (a.email || '').trim().toLowerCase() === userEmailLower
    );
    if (byEmail) return byEmail;
  }

  if (userNameLower) {
    const byExactName = accounts.find(
      (a) => (a.username || '').trim().toLowerCase() === userNameLower
    );
    if (byExactName) return byExactName;

    const byEquivalentName = accounts.find(
      (a) =>
        a.role !== 'admin' &&
        (areStaffNamesEquivalent(a.username, user.name) ||
          (Boolean(a.fullName) && areStaffNamesEquivalent(a.fullName, user.name)))
    );
    if (byEquivalentName) return byEquivalentName;
  }

  return undefined;
}

export function doesStaffOwnGroupRecord(
  record: Pick<GroupRecord, 'staffName'>,
  staffName?: string
): boolean {
  const recStaff = (record.staffName || '').trim();
  const target = (staffName || '').trim();
  if (!recStaff || !target) return false;
  return (
    recStaff.toLowerCase() === target.toLowerCase() ||
    areStaffNamesEquivalent(recStaff, target)
  );
}

export function isGroupTabAllowedForAccount(
  account?: Partial<UserAccount> | null,
  user?: Pick<AppUser, 'role' | 'allowedTabs'> | null
): boolean {
  if (user?.role === 'admin' || account?.role === 'admin') return true;
  const tabs: readonly TabKey[] | undefined =
    Array.isArray(account?.allowedTabs) && account.allowedTabs.length > 0
      ? account.allowedTabs
      : Array.isArray(user?.allowedTabs) && user.allowedTabs.length > 0
        ? user.allowedTabs
        : undefined;
  return Boolean(tabs?.includes('group'));
}

export function resolveEffectiveGroupAccessScope(params: {
  user: Pick<AppUser, 'role' | 'name' | 'allowedTabs'>;
  account?: Partial<UserAccount> | null;
  records?: readonly Pick<GroupRecord, 'staffName'>[];
}): GroupAccessScope {
  const { user, account, records = [] } = params;
  if (user.role === 'admin' || account?.role === 'admin') {
    return 'all';
  }

  if (!isGroupTabAllowedForAccount(account, user)) {
    return 'assigned_only';
  }

  if (account?.groupAccessScope === 'all') {
    return 'all';
  }
  if (account?.groupAccessScope === 'assigned_only') {
    return 'assigned_only';
  }

  // Default behavior when Admin checked "B2 Group" without picking an explicit scope:
  // If this staff owns 0 group rows (e.g. MS.LY granted B2 access to collaborate),
  // show all B2 groups instead of an empty board.
  const hasOwnRows = records.some((r) => doesStaffOwnGroupRecord(r, user.name));
  return hasOwnRows ? 'assigned_only' : 'all';
}

export function canUserViewAllGroups(params: {
  user: Pick<AppUser, 'role' | 'name' | 'allowedTabs'>;
  account?: Partial<UserAccount> | null;
  records?: readonly Pick<GroupRecord, 'staffName'>[];
}): boolean {
  return resolveEffectiveGroupAccessScope(params) === 'all';
}

export function scopeGroupRecordsForUser<T extends Pick<GroupRecord, 'staffName'>>(params: {
  records: readonly T[];
  user: Pick<AppUser, 'role' | 'name' | 'allowedTabs'>;
  account?: Partial<UserAccount> | null;
}): T[] {
  const { records, user, account } = params;
  if (canUserViewAllGroups({ user, account, records })) {
    return [...records];
  }
  return records.filter((r) => doesStaffOwnGroupRecord(r, user.name));
}

export function resolveDisplayedGroupAccessScope(
  account: Pick<UserAccount, 'role' | 'allowedTabs' | 'groupAccessScope' | 'username'>,
  records: readonly Pick<GroupRecord, 'staffName'>[]
): GroupAccessScope {
  return resolveEffectiveGroupAccessScope({
    user: {
      role: account.role,
      name: account.username,
      allowedTabs: account.allowedTabs,
    },
    account,
    records,
  });
}
