import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatchingAccountForUser,
  doesStaffOwnGroupRecord,
  isGroupTabAllowedForAccount,
  resolveEffectiveGroupAccessScope,
  scopeGroupRecordsForUser,
} from './groupAccessHelper';
import type { GroupRecord, UserAccount } from '../types';

const sampleAccounts: UserAccount[] = [
  {
    id: 'admin',
    username: 'Quản Lý (Admin)',
    email: 'cualokhachsan@gmail.com',
    role: 'admin',
    status: 'approved',
    pin: '123456',
    createdAt: '2026-01-01',
  },
  {
    id: 'staff-ly',
    username: 'MS.LY',
    email: 'ly@gmail.com',
    role: 'staff',
    status: 'approved',
    pin: '123456',
    createdAt: '2026-01-01',
    allowedTabs: ['fanpage', 'group', 'fullvia'],
  },
  {
    id: 'staff-hien',
    username: 'MS.HIEN',
    email: 'hien@gmail.com',
    role: 'staff',
    status: 'approved',
    pin: '123456',
    createdAt: '2026-01-01',
    allowedTabs: ['fanpage', 'fullvia'],
  },
  {
    id: 'staff-hien-group',
    username: 'MS.HIEN -GROUP',
    email: 'ms.nhi@gmail.com',
    role: 'staff',
    status: 'approved',
    pin: '123456',
    createdAt: '2026-01-01',
    allowedTabs: ['group', 'fullvia'],
  },
];

const sampleRecords: Pick<GroupRecord, 'id' | 'staffName'>[] = [
  { id: 'g1', staffName: 'MS.HIEN -GROUP' },
  { id: 'g2', staffName: 'MS.HIEN -GROUP' },
  { id: 'g3', staffName: 'MS.HIEN -GROUP' },
];

test('findMatchingAccountForUser matches by id, email, exact username, and equivalent name without confusing MS.HIEN and MS.HIEN -GROUP', () => {
  assert.equal(
    findMatchingAccountForUser(sampleAccounts, { id: 'staff-ly', name: 'MS.LY', role: 'staff' })?.id,
    'staff-ly'
  );
  assert.equal(
    findMatchingAccountForUser(sampleAccounts, { id: 'unknown', name: 'Ms Ly', email: 'LY@gmail.com', role: 'staff' })?.id,
    'staff-ly'
  );
  assert.equal(
    findMatchingAccountForUser(sampleAccounts, { id: 'x', name: 'MS.HIEN', role: 'staff' })?.id,
    'staff-hien'
  );
  assert.equal(
    findMatchingAccountForUser(sampleAccounts, { id: 'y', name: 'MS.HIEN -GROUP', role: 'staff' })?.id,
    'staff-hien-group'
  );
});

test('doesStaffOwnGroupRecord separates MS.HIEN from MS.HIEN -GROUP strictly', () => {
  assert.equal(doesStaffOwnGroupRecord({ staffName: 'MS.HIEN -GROUP' }, 'MS.HIEN'), false);
  assert.equal(doesStaffOwnGroupRecord({ staffName: 'MS.HIEN -GROUP' }, 'MS.HIEN -GROUP'), true);
  assert.equal(doesStaffOwnGroupRecord({ staffName: 'ms.ly' }, 'MS.LY'), true);
});

test('staff granted B2 Group with 0 owned rows defaults to seeing all B2 groups', () => {
  const msLy = sampleAccounts[1];
  assert.equal(isGroupTabAllowedForAccount(msLy), true);
  assert.equal(
    resolveEffectiveGroupAccessScope({
      user: { role: 'staff', name: 'MS.LY', allowedTabs: msLy.allowedTabs },
      account: msLy,
      records: sampleRecords,
    }),
    'all'
  );
  const scoped = scopeGroupRecordsForUser({
    records: sampleRecords,
    user: { role: 'staff', name: 'MS.LY', allowedTabs: msLy.allowedTabs },
    account: msLy,
  });
  assert.equal(scoped.length, 3);
});

test('explicit groupAccessScope overrides default cleanly', () => {
  const msLyAssignedOnly: UserAccount = { ...sampleAccounts[1], groupAccessScope: 'assigned_only' };
  assert.equal(
    scopeGroupRecordsForUser({
      records: sampleRecords,
      user: { role: 'staff', name: 'MS.LY', allowedTabs: msLyAssignedOnly.allowedTabs },
      account: msLyAssignedOnly,
    }).length,
    0
  );

  const hienGroupAll: UserAccount = { ...sampleAccounts[3], groupAccessScope: 'all' };
  assert.equal(
    resolveEffectiveGroupAccessScope({
      user: { role: 'staff', name: 'MS.HIEN -GROUP', allowedTabs: hienGroupAll.allowedTabs },
      account: hienGroupAll,
      records: sampleRecords,
    }),
    'all'
  );
});

test('staff without B2 Group permission stays restricted to assigned_only', () => {
  const msHien = sampleAccounts[2];
  assert.equal(isGroupTabAllowedForAccount(msHien), false);
  assert.equal(
    scopeGroupRecordsForUser({
      records: sampleRecords,
      user: { role: 'staff', name: 'MS.HIEN', allowedTabs: msHien.allowedTabs },
      account: msHien,
    }).length,
    0
  );
});
