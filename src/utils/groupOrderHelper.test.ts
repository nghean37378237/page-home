import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_GROUP_DISPLAY_ORDER_ITEMS,
  areGroupOrdersEqual,
  moveGroupByDirection,
  normalizeGroupOrderKey,
  reorderGroupDisplayOrder,
  sanitizeGroupDisplayOrder,
  sortGroupsByDisplayOrder,
} from './groupOrderHelper';

test('normalizeGroupOrderKey prefers groupId and falls back cleanly to lowercased groupName', () => {
  assert.equal(
    normalizeGroupOrderKey({ groupId: 'GRP-01', groupName: 'Movies World' }),
    'grp-01'
  );
  assert.equal(
    normalizeGroupOrderKey({ groupId: '   ', groupName: '  Netflix Highlight  ' }),
    'netflix highlight'
  );
  assert.equal(normalizeGroupOrderKey({}), 'unknown-group');
});

test('sanitizeGroupDisplayOrder deduplicates, trims, lowercases, and enforces max bound', () => {
  const raw = [' GRP-1 ', 'grp-1', '', null, 'GRP-2', 'grp-3'];
  assert.deepEqual(sanitizeGroupDisplayOrder(raw), ['grp-1', 'grp-2', 'grp-3']);

  const oversized = Array.from({ length: 650 }, (_, i) => `g-${i}`);
  assert.equal(sanitizeGroupDisplayOrder(oversized).length, MAX_GROUP_DISPLAY_ORDER_ITEMS);
});

test('sortGroupsByDisplayOrder sorts ordered groups first and preserves relative order of new groups', () => {
  const groups = [
    { groupId: 'g1', groupName: 'Movies World' },
    { groupId: 'g2', groupName: 'Netflix Highlight' },
    { groupId: 'g3', groupName: 'Action Hub' },
    { groupId: 'g4', groupName: 'New Drama' },
  ];

  const sorted = sortGroupsByDisplayOrder(groups, ['g3', 'g1']);
  assert.deepEqual(
    sorted.map((g) => g.groupId),
    ['g3', 'g1', 'g2', 'g4']
  );
});

test('reorderGroupDisplayOrder handles dragging before and after target cleanly across full and filtered lists', () => {
  const allGroups = [
    { groupId: 'g1', groupName: 'A' },
    { groupId: 'g2', groupName: 'B' },
    { groupId: 'g3', groupName: 'C' },
    { groupId: 'g4', groupName: 'D' },
  ];

  // Drag g4 before g2 -> [g1, g4, g2, g3]
  const next1 = reorderGroupDisplayOrder({
    allGroups,
    currentOrder: ['g1', 'g2', 'g3', 'g4'],
    draggedKey: 'g4',
    targetKey: 'g2',
    position: 'before',
  });
  assert.deepEqual(next1, ['g1', 'g4', 'g2', 'g3']);

  // Drag g1 after g3 -> [g4, g2, g3, g1]
  const next2 = reorderGroupDisplayOrder({
    allGroups,
    currentOrder: next1,
    draggedKey: 'g1',
    targetKey: 'g3',
    position: 'after',
  });
  assert.deepEqual(next2, ['g4', 'g2', 'g3', 'g1']);

  // Dropping onto self is a no-op
  const noop = reorderGroupDisplayOrder({
    allGroups,
    currentOrder: next2,
    draggedKey: 'g2',
    targetKey: 'g2',
    position: 'before',
  });
  assert.equal(areGroupOrdersEqual(noop, next2), true);
});

test('moveGroupByDirection moves a group up or down within visible groups cleanly', () => {
  const allGroups = [
    { groupId: 'g1', groupName: 'A' },
    { groupId: 'g2', groupName: 'B' },
    { groupId: 'g3', groupName: 'C' },
  ];

  const movedUp = moveGroupByDirection({
    allGroups,
    visibleGroups: allGroups,
    currentOrder: ['g1', 'g2', 'g3'],
    groupKey: 'g3',
    direction: 'up',
  });
  assert.deepEqual(movedUp, ['g1', 'g3', 'g2']);

  const movedDown = moveGroupByDirection({
    allGroups,
    visibleGroups: [allGroups[0], allGroups[2], allGroups[1]],
    currentOrder: movedUp,
    groupKey: 'g1',
    direction: 'down',
  });
  assert.deepEqual(movedDown, ['g3', 'g1', 'g2']);
});
