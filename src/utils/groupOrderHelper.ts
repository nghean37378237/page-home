export const MAX_GROUP_DISPLAY_ORDER_ITEMS = 500;
const MAX_GROUP_ORDER_KEY_LENGTH = 128;

export interface GroupOrderIdentity {
  groupId?: string | null;
  groupName?: string | null;
}

/**
 * Stable normalized key for ordering Facebook groups consistently across
 * Grouped View, Flat View, and Cloud Firestore settings.
 */
export function normalizeGroupOrderKey(group: GroupOrderIdentity): string {
  const id = String(group?.groupId || '').trim();
  if (id) return id.toLowerCase().slice(0, MAX_GROUP_ORDER_KEY_LENGTH);
  const name = String(group?.groupName || '').trim();
  if (name) return name.toLowerCase().slice(0, MAX_GROUP_ORDER_KEY_LENGTH);
  return 'unknown-group';
}

/**
 * Deduplicate, trim, lowercase, and bound a custom group display order list
 * to stay strictly within Firestore rules & blueprint limits.
 */
export function sanitizeGroupDisplayOrder(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of raw) {
    const key = String(item || '').trim().toLowerCase().slice(0, MAX_GROUP_ORDER_KEY_LENGTH);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
    if (result.length >= MAX_GROUP_DISPLAY_ORDER_ITEMS) break;
  }

  return result;
}

/**
 * Compare two order arrays for exact equality so callers can skip no-op Firestore writes.
 */
export function areGroupOrdersEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Sort any array of group items according to Admin's saved display order.
 * Groups not yet in displayOrder preserve their original relative order after ordered groups.
 */
export function sortGroupsByDisplayOrder<T extends GroupOrderIdentity>(
  groups: readonly T[],
  displayOrder: readonly string[]
): T[] {
  if (!Array.isArray(groups) || groups.length <= 1) {
    return [...(groups || [])];
  }
  const cleanOrder = sanitizeGroupDisplayOrder(displayOrder);
  if (cleanOrder.length === 0) {
    return [...groups];
  }

  const rankMap = new Map<string, number>();
  cleanOrder.forEach((key, idx) => {
    rankMap.set(key, idx);
  });

  return groups
    .map((group, originalIndex) => {
      const key = normalizeGroupOrderKey(group);
      const rank = rankMap.has(key) ? rankMap.get(key)! : Number.MAX_SAFE_INTEGER;
      return { group, rank, originalIndex };
    })
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.originalIndex - b.originalIndex;
    })
    .map((entry) => entry.group);
}

/**
 * Build a complete deduplicated ordered list of group keys across all known groups,
 * respecting any existing custom displayOrder.
 */
export function buildFullOrderedGroupKeys(
  allGroups: readonly GroupOrderIdentity[],
  currentOrder: readonly string[]
): string[] {
  const uniqueGroups: GroupOrderIdentity[] = [];
  const seen = new Set<string>();
  for (const g of allGroups) {
    const key = normalizeGroupOrderKey(g);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueGroups.push(g);
  }
  return sortGroupsByDisplayOrder(uniqueGroups, currentOrder).map((g) =>
    normalizeGroupOrderKey(g)
  );
}

/**
 * Compute the next complete group display order after dragging `draggedKey`
 * before or after `targetKey`. Works cleanly even when the UI is showing a filtered subset.
 */
export function reorderGroupDisplayOrder(params: {
  allGroups: readonly GroupOrderIdentity[];
  currentOrder: readonly string[];
  draggedKey: string;
  targetKey: string;
  position: 'before' | 'after';
}): string[] {
  const dragged = String(params.draggedKey || '').trim().toLowerCase();
  const target = String(params.targetKey || '').trim().toLowerCase();
  const fullOrder = buildFullOrderedGroupKeys(params.allGroups, params.currentOrder);

  if (!dragged || !target || dragged === target) {
    return sanitizeGroupDisplayOrder(fullOrder);
  }

  const fromIdx = fullOrder.indexOf(dragged);
  if (fromIdx === -1 || fullOrder.indexOf(target) === -1) {
    return sanitizeGroupDisplayOrder(fullOrder);
  }

  const next = fullOrder.filter((k) => k !== dragged);
  const targetIdxAfterRemove = next.indexOf(target);
  if (targetIdxAfterRemove === -1) {
    return sanitizeGroupDisplayOrder(fullOrder);
  }

  const insertIdx =
    params.position === 'after' ? targetIdxAfterRemove + 1 : targetIdxAfterRemove;
  next.splice(insertIdx, 0, dragged);

  return sanitizeGroupDisplayOrder(next);
}

/**
 * Move a visible group up (-1) or down (+1) relative to the currently visible group list,
 * while preserving the relative order of hidden/filtered groups.
 */
export function moveGroupByDirection(params: {
  allGroups: readonly GroupOrderIdentity[];
  visibleGroups: readonly GroupOrderIdentity[];
  currentOrder: readonly string[];
  groupKey: string;
  direction: 'up' | 'down';
}): string[] {
  const key = String(params.groupKey || '').trim().toLowerCase();
  const visibleKeys = params.visibleGroups.map((g) => normalizeGroupOrderKey(g));
  const visibleIdx = visibleKeys.indexOf(key);
  if (visibleIdx === -1) {
    return buildFullOrderedGroupKeys(params.allGroups, params.currentOrder);
  }

  const swapIdx = params.direction === 'up' ? visibleIdx - 1 : visibleIdx + 1;
  if (swapIdx < 0 || swapIdx >= visibleKeys.length) {
    return buildFullOrderedGroupKeys(params.allGroups, params.currentOrder);
  }

  const targetKey = visibleKeys[swapIdx];
  return reorderGroupDisplayOrder({
    allGroups: params.allGroups,
    currentOrder: params.currentOrder,
    draggedKey: key,
    targetKey,
    position: params.direction === 'up' ? 'before' : 'after',
  });
}
