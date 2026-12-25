import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  Search,
  Copy,
  Check,
  ExternalLink,
  Plus,
  Trash2,
  Edit2,
  Download,
  Upload,
  Sparkles,
  Filter,
  CheckSquare,
  Square,
  AlertTriangle,
  Link as LinkIcon,
  Tag,
  ShieldCheck,
  ShieldAlert,
  LayoutGrid,
  List,
  Eye,
  RefreshCw,
  FolderPlus,
  UserCheck,
  ChevronDown,
  ChevronUp,
  GripVertical,
  CheckCircle2,
  X,
  Clock,
  XCircle,
  KeyRound,
  StickyNote,
} from 'lucide-react';
import {
  GroupRecord,
  AppUser,
  GroupJoinStatus,
  GROUP_JOIN_STATUS_OPTIONS,
  GroupAdminJoinReport,
  GROUP_ADMIN_JOIN_REPORT_OPTIONS,
  GroupInteractionStatus,
  GROUP_INTERACTION_STATUS_OPTIONS,
  FullViaItem,
  UserAccount,
  areStaffNamesEquivalent,
  isAdminWaitingPool,
} from '../types';
import { exportGroupToXLSX } from '../utils/excelTemplates';
import { parseFullVia, parseSupplementalViaInput, buildFullViaString } from '../utils/helpers';
import {
  MAX_GROUP_SHARED_NOTE_LENGTH,
  resolveGroupSharedNote,
  applyGroupSharedNoteToRecords,
  sanitizeGroupSharedNote,
  getGroupMatchKey,
} from '../utils/groupSharedNoteHelper';
import {
  normalizeGroupOrderKey,
  sortGroupsByDisplayOrder,
  reorderGroupDisplayOrder,
  moveGroupByDirection,
  areGroupOrdersEqual,
  buildFullOrderedGroupKeys,
} from '../utils/groupOrderHelper';
import {
  findMatchingAccountForUser,
  canUserViewAllGroups,
  scopeGroupRecordsForUser,
} from '../utils/groupAccessHelper';

interface GroupManagementTableProps {
  records: GroupRecord[];
  accounts?: UserAccount[];
  currentUser: AppUser;
  availableStaffNames: string[];
  activeStaffFilter?: string;
  onSelectStaffFilter?: (staffName: string) => void;
  existingVias?: FullViaItem[];
  onSupplementVia?: (viaUid: string, newFullVia: string, staffName?: string) => Promise<void> | void;
  onAddRecord: (record: GroupRecord) => Promise<void>;
  onAddBatchRecords?: (records: GroupRecord[]) => Promise<void>;
  onUpdateRecord: (id: string, updates: Partial<GroupRecord>) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onDeleteBatchRecords?: (ids: string[]) => Promise<void>;
  onOpenAddModal: (presetGroup?: {
    groupId?: string;
    groupName?: string;
    groupLink?: string;
    staffName?: string;
    initialMode?: 'single' | 'batch';
  }) => void;
  onOpenBulkImportModal: () => void;
  onEditRecord?: (record: GroupRecord) => void;
  onClearAllRecords?: () => Promise<void>;
  onRefreshRecords?: () => Promise<void>;
  groupDisplayOrder?: string[];
  onSaveGroupDisplayOrder?: (nextOrder: string[]) => Promise<void> | void;
}

export const GroupManagementTable: React.FC<GroupManagementTableProps> = ({
  records,
  accounts = [],
  currentUser,
  availableStaffNames,
  activeStaffFilter,
  onSelectStaffFilter,
  existingVias,
  onSupplementVia,
  onAddRecord,
  onAddBatchRecords,
  onUpdateRecord,
  onDeleteRecord,
  onDeleteBatchRecords,
  onOpenAddModal,
  onOpenBulkImportModal,
  onEditRecord,
  onClearAllRecords,
  onRefreshRecords,
  groupDisplayOrder = [],
  onSaveGroupDisplayOrder,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const matchedCurrentAccount = useMemo(
    () => findMatchingAccountForUser(accounts, currentUser),
    [accounts, currentUser]
  );
  const canViewAllGroups = useMemo(
    () =>
      canUserViewAllGroups({
        user: currentUser,
        account: matchedCurrentAccount,
        records,
      }),
    [currentUser, matchedCurrentAccount, records]
  );

  // Scoping: Admin and staff granted full B2 access see all groups; assigned_only staff see only their own groups
  const scopedRecords = useMemo(() => {
    return scopeGroupRecordsForUser({
      records,
      user: currentUser,
      account: matchedCurrentAccount,
    });
  }, [records, currentUser, matchedCurrentAccount]);

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStaffFilter, setSelectedStaffFilter] = useState(() => {
    if (
      activeStaffFilter &&
      activeStaffFilter.trim() &&
      activeStaffFilter.trim().toLowerCase() !== 'all' &&
      !isAdminWaitingPool(activeStaffFilter)
    ) {
      return activeStaffFilter.trim();
    }
    return 'ALL';
  });

  useEffect(() => {
    if (
      activeStaffFilter &&
      activeStaffFilter.trim() &&
      activeStaffFilter.trim().toLowerCase() !== 'all' &&
      !isAdminWaitingPool(activeStaffFilter)
    ) {
      setSelectedStaffFilter(activeStaffFilter.trim());
    } else if (activeStaffFilter === '' || activeStaffFilter === 'all') {
      setSelectedStaffFilter('ALL');
    }
  }, [activeStaffFilter]);

  const [selectedNoteFilter, setSelectedNoteFilter] = useState<'ALL' | 'VHH' | '282' | '956' | '956 Code mail' | '956 SDT' | 'Hạn Chế' | 'Đang lên tương tác' | 'Có tương tác' | 'NONE'>('ALL');
  const [selectedJoinStatusFilter, setSelectedJoinStatusFilter] = useState<'ALL' | 'Đã Jon' | 'Jon chờ duyệt' | 'Chưa'>('ALL');
  const [selectedAdminReportFilter, setSelectedAdminReportFilter] = useState<'ALL' | 'Đã Duyệt' | 'Chưa Jont' | 'Không tìm thấy' | 'NONE'>('ALL');
  const [selectedInteractionFilter, setSelectedInteractionFilter] = useState<'ALL' | 'Đang lên tương tác' | 'Có tương tác' | 'Tương tác ổn' | 'Tương tác vừa' | 'Không có tương tác' | 'NONE'>('ALL');
  const [highlightedOnly, setHighlightedOnly] = useState(false);
  const [hasNoteOnly, setHasNoteOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');

  const getTodayShortDate = () => {
    const now = new Date();
    return `${now.getDate()}/${now.getMonth() + 1}`;
  };

  // Multi-selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Copy feedback state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // Staff change modal state
  const [staffChangeTarget, setStaffChangeTarget] = useState<{
    type: 'single' | 'group' | 'bulk';
    title: string;
    groupName?: string;
    count: number;
    recordIds: string[];
    currentStaff: string;
  } | null>(null);
  const [targetStaffInput, setTargetStaffInput] = useState('');
  const [applyToWholeGroupInModal, setApplyToWholeGroupInModal] = useState(false);
  const [staffActionToast, setStaffActionToast] = useState<string | null>(null);

  // Via update modal state
  const [viaUpdateTarget, setViaUpdateTarget] = useState<{
    type: 'single' | 'group' | 'bulk';
    title: string;
    groupName?: string;
    groupId?: string;
    count: number;
    recordIds: string[];
    currentUid: string;
    currentViaName: string;
  } | null>(null);
  const [newViaUidInput, setNewViaUidInput] = useState('');
  const [newViaNameInput, setNewViaNameInput] = useState('');
  const [newViaJoinStatusInput, setNewViaJoinStatusInput] = useState<GroupJoinStatus | 'keep'>('keep');
  const [newViaStaffInput, setNewViaStaffInput] = useState<string>('keep');
  const [applyToWholeGroupInViaModal, setApplyToWholeGroupInViaModal] = useState(false);
  const [viaSearchQuery, setViaSearchQuery] = useState('');

  // Các trường bổ sung 2FA | Mail | Pass khi Update Via trong bảng Group
  const [suppPass, setSuppPass] = useState('');
  const [suppTwoFa, setSuppTwoFa] = useState('');
  const [suppEmail, setSuppEmail] = useState('');
  const [suppEmailPass, setSuppEmailPass] = useState('');
  const [quickPasteSupp, setQuickPasteSupp] = useState('');

  const loadExistingViaCredsForUpdate = (targetUid: string) => {
    const clean = (targetUid || '').split('|')[0].trim().toLowerCase();
    const matched = (existingVias || []).find((v) => v.uid.trim().toLowerCase() === clean);
    const parsed = parseFullVia(matched?.rawFullVia);
    setSuppPass(matched?.pass || parsed?.pass || '');
    setSuppTwoFa(matched?.twoFa || parsed?.twoFa || '');
    setSuppEmail(matched?.email || parsed?.email || '');
    setSuppEmailPass(matched?.emailPass || parsed?.emailPass || '');
    setQuickPasteSupp('');
  };

  // Delete confirm modal state (in-app modal replacing blocked window.confirm)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    type: 'single' | 'group' | 'batch' | 'clear-all';
    title: string;
    description: string;
    record?: GroupRecord;
    groupName?: string;
    recordIds?: string[];
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Admin: Đổi Tên & Link Nhóm modal state
  const [groupInfoEditTarget, setGroupInfoEditTarget] = useState<{
    groupId: string;
    oldGroupName: string;
    oldGroupLink: string;
    recordIds: string[];
    count: number;
    singleRowId?: string;
  } | null>(null);
  const [editGroupNameInput, setEditGroupNameInput] = useState('');
  const [editGroupLinkInput, setEditGroupLinkInput] = useState('');
  const [applyGroupInfoToAllRows, setApplyGroupInfoToAllRows] = useState(true);
  const [isSavingGroupInfo, setIsSavingGroupInfo] = useState(false);

  // Admin: Ghi chú chung cho cả nhóm (lưu draft cục bộ, chỉ ghi Cloud khi blur/Enter/bấm Lưu)
  const [groupSharedNoteDrafts, setGroupSharedNoteDrafts] = useState<Record<string, string>>({});
  const [savingSharedNoteKey, setSavingSharedNoteKey] = useState<string | null>(null);
  const [bulkGroupNoteModalOpen, setBulkGroupNoteModalOpen] = useState(false);
  const [bulkGroupNoteInput, setBulkGroupNoteInput] = useState('');
  const [isSavingBulkGroupNote, setIsSavingBulkGroupNote] = useState(false);

  // All unique groups across records for quick group selection
  const allUniqueGroups = useMemo(() => {
    const map = new Map<string, { groupId: string; groupName: string; groupLink: string }>();
    records.forEach((r) => {
      const nameKey = (r.groupName || '').trim().toLowerCase();
      if (nameKey && !map.has(nameKey)) {
        map.set(nameKey, {
          groupId: r.groupId || `group-${nameKey}`,
          groupName: r.groupName.trim(),
          groupLink: (r.groupLink || '').trim(),
        });
      }
    });
    return Array.from(map.values());
  }, [records]);

  const openGroupInfoEditModal = (
    target: { groupId: string; groupName: string; groupLink: string; rows?: GroupRecord[] },
    singleRowId?: string
  ) => {
    const gid = (target.groupId || '').trim();
    const gname = (target.groupName || '').trim().toLowerCase();
    const matchedRows = records.filter((r) => {
      if (gid && r.groupId === gid) return true;
      if (gname && (r.groupName || '').trim().toLowerCase() === gname) return true;
      return false;
    });
    const rowIds = matchedRows.length > 0
      ? matchedRows.map((r) => r.id)
      : (target.rows || []).map((r) => r.id);

    setGroupInfoEditTarget({
      groupId: target.groupId || `group-${Date.now()}`,
      oldGroupName: target.groupName || '',
      oldGroupLink: target.groupLink || '',
      recordIds: rowIds,
      count: rowIds.length,
      singleRowId,
    });
    setEditGroupNameInput(target.groupName || '');
    setEditGroupLinkInput(target.groupLink || '');
    setApplyGroupInfoToAllRows(true);
  };

  const handleSaveGroupInfoEdit = async () => {
    if (!groupInfoEditTarget) return;
    const cleanName = editGroupNameInput.trim();
    const cleanLink = editGroupLinkInput.trim();
    if (!cleanName) return;

    setIsSavingGroupInfo(true);
    try {
      const targetRowIds =
        !applyGroupInfoToAllRows && groupInfoEditTarget.singleRowId
          ? new Set([groupInfoEditTarget.singleRowId])
          : new Set(groupInfoEditTarget.recordIds);

      const matchedExisting = allUniqueGroups.find(
        (g) => g.groupName.toLowerCase() === cleanName.toLowerCase()
      );
      const nextGroupId =
        !applyGroupInfoToAllRows && groupInfoEditTarget.singleRowId
          ? matchedExisting?.groupId || `group-${Date.now()}`
          : matchedExisting?.groupId || groupInfoEditTarget.groupId || `group-${Date.now()}`;

      const updatedAt = new Date().toLocaleDateString('vi-VN');
      const updatedList = records
        .filter((r) => targetRowIds.has(r.id))
        .map((r) => ({
          ...r,
          groupId: nextGroupId,
          groupName: cleanName,
          groupLink: cleanLink,
          updatedAt,
        }));

      if (onAddBatchRecords && updatedList.length > 0) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const item of updatedList) {
          await onUpdateRecord(item.id, {
            groupId: nextGroupId,
            groupName: cleanName,
            groupLink: cleanLink,
            updatedAt,
          });
        }
      }

      setGroupInfoEditTarget(null);
      triggerCopyFeedback(
        `edit-grp-${nextGroupId}`,
        `✅ Đã đổi tên & link nhóm thành "${cleanName}" (${updatedList.length} dòng)!`
      );
    } catch (err) {
      console.error('Lỗi cập nhật tên và link nhóm:', err);
    } finally {
      setIsSavingGroupInfo(false);
    }
  };

  // Collect all known staff across the application and existing groups
  const allKnownStaff = useMemo(() => {
    const set = new Set<string>();
    if (currentUser.name) set.add(currentUser.name.trim());
    availableStaffNames.forEach((n) => n && set.add(n.trim()));
    records.forEach((r) => r.staffName && set.add(r.staffName.trim()));
    return Array.from(set).filter(Boolean);
  }, [availableStaffNames, records, currentUser.name]);

  // Scoped to staff when selectedStaffFilter is active for accurate counts
  const staffScopedRecords = useMemo(() => {
    if (canViewAllGroups && selectedStaffFilter && selectedStaffFilter !== 'ALL') {
      const target = selectedStaffFilter.trim().toLowerCase();
      return scopedRecords.filter(
        (r) =>
          (r.staffName || '').trim().toLowerCase() === target ||
          areStaffNamesEquivalent(r.staffName, selectedStaffFilter)
      );
    }
    return scopedRecords;
  }, [scopedRecords, canViewAllGroups, selectedStaffFilter]);

  // Map UID -> FullViaItem to cross-check live/dead/VHH status from B4 Full Via
  const viaMapByUid = useMemo(() => {
    const map = new Map<string, FullViaItem>();
    if (!existingVias) return map;
    existingVias.forEach((v) => {
      if (v.uid) {
        map.set(v.uid.trim(), v);
        map.set(v.uid.trim().toLowerCase(), v);
      }
    });
    return map;
  }, [existingVias]);

  const getEffectiveNote = (r: GroupRecord): string => {
    if (r.note && r.note.trim()) return r.note;
    const uid = (r.uid || '').trim();
    const linked = uid ? viaMapByUid.get(uid) || viaMapByUid.get(uid.toLowerCase()) : undefined;
    if (linked?.adminReportStatus === 'VHH' || linked?.status === 'dead') {
      return 'VHH';
    }
    if (linked?.adminReportStatus === '282') return '282';
    if (linked?.adminReportStatus === 'Email code') return '956 Code mail';
    if (linked?.adminReportStatus === 'SDT') return '956 SDT';
    if (linked?.adminReportStatus === '956') return '956';
    if (linked?.adminReportStatus === 'Hạn Chế') return 'Hạn Chế';
    return '';
  };

  // Unique UIDs in staffScopedRecords
  const uniqueUidsCount = useMemo(() => {
    const set = new Set(staffScopedRecords.map((r) => r.uid?.trim()).filter(Boolean));
    return set.size;
  }, [staffScopedRecords]);

  // Note counts & Via status counts (phân phạm vi theo nhân viên đang chọn)
  const noteCounts = useMemo(() => {
    let vhh = 0;
    let c282 = 0;
    let c956 = 0;
    let c956Mail = 0;
    let c956Sdt = 0;
    let hanChe = 0;
    let none = 0;

    const vhhUids = new Set<string>();
    const hanCheUids = new Set<string>();
    const c282Uids = new Set<string>();
    const c956Uids = new Set<string>();

    staffScopedRecords.forEach((r) => {
      const n = (r.note || '').trim().toLowerCase();
      const uid = (r.uid || '').trim();
      const linked = uid ? viaMapByUid.get(uid) : undefined;
      const lReport = (linked?.adminReportStatus || '').toLowerCase();
      const lStatus = linked?.status || '';
      const lNote = (linked?.note || '').toLowerCase();
      const lShared = (linked?.sharedNote || '').toLowerCase();

      const isVhh =
        n === 'vhh' ||
        n.includes('vhh') ||
        n.includes('vô hiệu') ||
        lReport === 'vhh' ||
        lStatus === 'dead';

      const isHanChe =
        n.includes('hạn chế') ||
        n.includes('han che') ||
        lNote.includes('hạn chế') ||
        lNote.includes('han che') ||
        lShared.includes('hạn chế') ||
        lShared.includes('han che');

      const is282 = n.includes('282') || lNote.includes('282');
      const isCodeMail =
        n.includes('code mail') ||
        n.includes('email code') ||
        lReport === 'email code' ||
        lNote.includes('code mail');
      const isSdt =
        n.includes('sdt') ||
        n.includes('sđt') ||
        lReport === 'sdt' ||
        lNote.includes('sdt');
      const is956 =
        n.includes('956') || lNote.includes('956') || isCodeMail || isSdt;

      if (isCodeMail) c956Mail++;
      if (isSdt) c956Sdt++;

      if (isVhh) {
        vhh++;
        if (uid) vhhUids.add(uid);
      } else if (isHanChe) {
        hanChe++;
        if (uid) hanCheUids.add(uid);
      } else if (is282) {
        c282++;
        if (uid) c282Uids.add(uid);
      } else if (is956) {
        c956++;
        if (uid) c956Uids.add(uid);
      } else if (!n) {
        none++;
      }
    });

    return {
      vhh,
      vhhUids: vhhUids.size,
      hanChe,
      hanCheUids: hanCheUids.size,
      c282,
      c282Uids: c282Uids.size,
      c956,
      c956Mail,
      c956Sdt,
      c956Uids: c956Uids.size,
      none,
    };
  }, [staffScopedRecords, viaMapByUid]);

  // Join status counts (phân phạm vi theo nhân viên đang chọn)
  const joinStatusCounts = useMemo(() => {
    let daJon = 0;
    let choDuyet = 0;
    let chua = 0;

    staffScopedRecords.forEach((r) => {
      const s = r.joinStatus || 'Chưa';
      if (s === 'Đã Jon') daJon++;
      else if (s === 'Jon chờ duyệt') choDuyet++;
      else chua++;
    });

    return { daJon, choDuyet, chua };
  }, [staffScopedRecords]);

  // Admin Join Report counts (Đã Duyệt, Chưa Jont, Không tìm thấy)
  const adminReportCounts = useMemo(() => {
    let daDuyet = 0;
    let chuaJont = 0;
    let khongTimThay = 0;
    let none = 0;

    staffScopedRecords.forEach((r) => {
      const rep = (r.adminJoinReport || '').trim();
      if (rep === 'Đã Duyệt') daDuyet++;
      else if (rep === 'Chưa Jont') chuaJont++;
      else if (rep === 'Không tìm thấy') khongTimThay++;
      else none++;
    });

    return { daDuyet, chuaJont, khongTimThay, none };
  }, [staffScopedRecords]);

  // Interaction status counts (phân phạm vi theo nhân viên đang chọn)
  const interactionCounts = useMemo(() => {
    let dangLen = 0;
    let coTuongTac = 0;
    let on = 0;
    let vua = 0;
    let khong = 0;
    let none = 0;

    staffScopedRecords.forEach((r) => {
      const s = r.interactionStatus;
      const n = (r.note || '').trim();
      if (s === 'Đang lên tương tác' || n === 'Đang lên tương tác') dangLen++;
      else if (s === 'Có tương tác' || n === 'Có tương tác') coTuongTac++;
      else if (s === 'Tương tác ổn') on++;
      else if (s === 'Tương tác vừa') vua++;
      else if (s === 'Không có tương tác') khong++;
      else none++;
    });

    return { dangLen, coTuongTac, on, vua, khong, none };
  }, [staffScopedRecords]);

  // Filtered list
  const filteredRecords = useMemo(() => {
    return scopedRecords.filter((r) => {
      // Search filter (supports single search or bulk multi-line UID search - 1 UID per line)
      if (searchQuery.trim()) {
        const rawLines = searchQuery
          .split(/\r?\n|,|;/)
          .map((l) => l.trim())
          .filter(Boolean);

        const searchTokens = rawLines
          .map((line) => {
            const firstPart = line.split(/[|\t]/)[0]?.trim().toLowerCase() || '';
            return {
              fullLine: line.toLowerCase(),
              uidToken: firstPart,
            };
          })
          .filter((t) => Boolean(t.fullLine));

        if (searchTokens.length > 0) {
          const rGroup = (r.groupName || '').toLowerCase();
          const rLink = (r.groupLink || '').toLowerCase();
          const rUid = (r.uid || '').toLowerCase();
          const rVia = (r.viaName || '').toLowerCase();
          const rNote = (r.note || '').toLowerCase();
          const rSharedNote = (r.groupSharedNote || '').toLowerCase();
          const rStaff = (r.staffName || '').toLowerCase();
          const rJoin = (r.joinStatus || 'Chưa').toLowerCase();
          const rAdminRep = (r.adminJoinReport || '').toLowerCase();
          const rInter = (r.interactionStatus || '').toLowerCase();
          const rInterDate = (r.interactionDate || '').toLowerCase();

          const matchedAny = searchTokens.some(({ fullLine, uidToken }) => {
            if (uidToken && rUid.includes(uidToken)) return true;
            return (
              rGroup.includes(fullLine) ||
              rLink.includes(fullLine) ||
              rUid.includes(fullLine) ||
              rVia.includes(fullLine) ||
              rNote.includes(fullLine) ||
              rSharedNote.includes(fullLine) ||
              rStaff.includes(fullLine) ||
              rJoin.includes(fullLine) ||
              rAdminRep.includes(fullLine) ||
              rInter.includes(fullLine) ||
              rInterDate.includes(fullLine)
            );
          });

          if (!matchedAny) {
            return false;
          }
        }
      }

      // Join status filter: 'ALL' | 'Đã Jon' | 'Jon chờ duyệt' | 'Chưa'
      if (selectedJoinStatusFilter !== 'ALL') {
        const st = r.joinStatus || 'Chưa';
        if (st !== selectedJoinStatusFilter) {
          return false;
        }
      }

      // Admin Join Report filter: 'ALL' | 'Đã Duyệt' | 'Chưa Jont' | 'Không tìm thấy' | 'NONE'
      if (selectedAdminReportFilter !== 'ALL') {
        const rep = (r.adminJoinReport || '').trim();
        if (selectedAdminReportFilter === 'NONE') {
          if (rep) return false;
        } else if (rep !== selectedAdminReportFilter) {
          return false;
        }
      }

      // Interaction status filter
      if (selectedInteractionFilter !== 'ALL') {
        if (selectedInteractionFilter === 'NONE') {
          if (r.interactionStatus || r.note === 'Đang lên tương tác' || r.note === 'Có tương tác') return false;
        } else if (
          r.interactionStatus !== selectedInteractionFilter &&
          r.note !== selectedInteractionFilter
        ) {
          return false;
        }
      }

      // Staff filter for admin or staff granted full B2 view access
      if (canViewAllGroups && selectedStaffFilter !== 'ALL') {
        if (
          (r.staffName || '').trim().toLowerCase() !== selectedStaffFilter.toLowerCase() &&
          !areStaffNamesEquivalent(r.staffName, selectedStaffFilter)
        ) {
          return false;
        }
      }

      // Note filter: VHH, 282, 956, Hạn Chế, Đang lên tương tác, Có tương tác, NONE
      if (selectedNoteFilter !== 'ALL') {
        const n = (r.note || '').trim().toLowerCase();
        const uid = (r.uid || '').trim();
        const linked = uid ? viaMapByUid.get(uid) : undefined;
        const lReport = (linked?.adminReportStatus || '').toLowerCase();
        const lStatus = linked?.status || '';
        const lNote = (linked?.note || '').toLowerCase();
        const lShared = (linked?.sharedNote || '').toLowerCase();

        if (selectedNoteFilter === 'NONE') {
          if (n) return false;
        } else if (selectedNoteFilter === 'Đang lên tương tác') {
          if (r.note !== 'Đang lên tương tác' && r.interactionStatus !== 'Đang lên tương tác') return false;
        } else if (selectedNoteFilter === 'Có tương tác') {
          if (r.note !== 'Có tương tác' && r.interactionStatus !== 'Có tương tác') return false;
        } else if (selectedNoteFilter === 'VHH') {
          const isVhh =
            n === 'vhh' ||
            n.includes('vhh') ||
            n.includes('vô hiệu') ||
            lReport === 'vhh' ||
            lStatus === 'dead';
          if (!isVhh) return false;
        } else if (selectedNoteFilter === '282') {
          const is282 = n.includes('282') || lStatus === 'checkpoint' || lNote.includes('282');
          if (!is282) return false;
        } else if (selectedNoteFilter === '956') {
          const is956 =
            n.includes('956') ||
            lNote.includes('956') ||
            n.includes('code mail') ||
            n.includes('sdt') ||
            lReport === 'email code' ||
            lReport === 'sdt';
          if (!is956) return false;
        } else if (selectedNoteFilter === '956 Code mail') {
          const isCodeMail =
            n.includes('code mail') ||
            n.includes('email code') ||
            lReport === 'email code' ||
            lNote.includes('code mail');
          if (!isCodeMail) return false;
        } else if (selectedNoteFilter === '956 SDT') {
          const isSdt =
            n.includes('sdt') ||
            n.includes('sđt') ||
            lReport === 'sdt' ||
            lNote.includes('sdt');
          if (!isSdt) return false;
        } else if (selectedNoteFilter === 'Hạn Chế') {
          const isHanChe =
            n.includes('hạn chế') ||
            n.includes('han che') ||
            lNote.includes('hạn chế') ||
            lNote.includes('han che') ||
            lShared.includes('hạn chế') ||
            lShared.includes('han che');
          if (!isHanChe) return false;
        }
      }

      // Highlighted only
      if (highlightedOnly && !r.isHighlighted) {
        return false;
      }

      // Has note only
      if (hasNoteOnly && !(r.note || '').trim() && !(r.groupSharedNote || '').trim()) {
        return false;
      }

      return true;
    });
  }, [scopedRecords, searchQuery, selectedStaffFilter, selectedNoteFilter, selectedJoinStatusFilter, selectedAdminReportFilter, selectedInteractionFilter, highlightedOnly, hasNoteOnly, isAdmin, viaMapByUid]);

  // Admin Drag-and-Drop Group Reordering State
  const [draggingGroupKey, setDraggingGroupKey] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    groupKey: string;
    position: 'before' | 'after';
  } | null>(null);
  const [isSavingGroupOrder, setIsSavingGroupOrder] = useState<boolean>(false);

  const canAdminReorderGroups = isAdmin && Boolean(onSaveGroupDisplayOrder);

  // All distinct groups across full records (so reordering while filtered preserves hidden groups)
  const allKnownGroups = useMemo(() => {
    const map = new Map<string, { groupId: string; groupName: string }>();
    records.forEach((r) => {
      const key = normalizeGroupOrderKey({ groupId: r.groupId, groupName: r.groupName });
      if (!map.has(key)) {
        map.set(key, {
          groupId: r.groupId || r.groupName || key,
          groupName: r.groupName || 'Nhóm Chưa Đặt Tên',
        });
      }
    });
    return Array.from(map.values());
  }, [records]);

  // Flat records ordered consistently with Admin's saved group order
  const orderedFilteredRecords = useMemo(() => {
    return sortGroupsByDisplayOrder(filteredRecords, groupDisplayOrder);
  }, [filteredRecords, groupDisplayOrder]);

  // Grouped structure by groupId or groupName, sorted by Admin's custom display order
  const groupedData = useMemo(() => {
    const map = new Map<
      string,
      {
        orderKey: string;
        groupId: string;
        groupName: string;
        groupLink: string;
        staffName: string;
        rows: GroupRecord[];
      }
    >();

    filteredRecords.forEach((r) => {
      const orderKey = normalizeGroupOrderKey({ groupId: r.groupId, groupName: r.groupName });
      if (!map.has(orderKey)) {
        map.set(orderKey, {
          orderKey,
          groupId: r.groupId || r.groupName || orderKey,
          groupName: r.groupName || 'Nhóm Chưa Đặt Tên',
          groupLink: r.groupLink || '',
          staffName: r.staffName || '',
          rows: [],
        });
      }
      map.get(orderKey)!.rows.push(r);
    });

    return sortGroupsByDisplayOrder(Array.from(map.values()), groupDisplayOrder);
  }, [filteredRecords, groupDisplayOrder]);

  const handleCommitGroupOrder = async (nextOrder: string[], toastLabel?: string) => {
    if (!canAdminReorderGroups || !onSaveGroupDisplayOrder) return;
    const currentFullOrder = buildFullOrderedGroupKeys(allKnownGroups, groupDisplayOrder);
    if (areGroupOrdersEqual(nextOrder, currentFullOrder)) return;

    setIsSavingGroupOrder(true);
    try {
      await onSaveGroupDisplayOrder(nextOrder);
      setStaffActionToast(toastLabel || '✅ Đã lưu thứ tự nhóm mới lên Cloud!');
      setTimeout(() => setStaffActionToast(null), 2600);
    } catch (err) {
      console.error('[GroupManagementTable] Lỗi lưu thứ tự nhóm:', err);
      setStaffActionToast('⚠️ Không thể lưu thứ tự nhóm. Vui lòng thử lại.');
      setTimeout(() => setStaffActionToast(null), 3000);
    } finally {
      setIsSavingGroupOrder(false);
    }
  };

  const handleMoveGroupStep = (groupOrderKey: string, groupName: string, direction: 'up' | 'down') => {
    if (!canAdminReorderGroups) return;
    const nextOrder = moveGroupByDirection({
      allGroups: allKnownGroups,
      visibleGroups: groupedData,
      currentOrder: groupDisplayOrder,
      groupKey: groupOrderKey,
      direction,
    });
    void handleCommitGroupOrder(
      nextOrder,
      direction === 'up'
        ? `⬆️ Đã đẩy nhóm "${groupName}" lên trên và lưu thứ tự!`
        : `⬇️ Đã đẩy nhóm "${groupName}" xuống dưới và lưu thứ tự!`
    );
  };

  // Computed selection values
  const isAllSelected = useMemo(() => {
    return (
      filteredRecords.length > 0 &&
      filteredRecords.every((r) => selectedIds.has(r.id))
    );
  }, [filteredRecords, selectedIds]);

  const isSomeSelected = useMemo(() => {
    return selectedIds.size > 0 && !isAllSelected;
  }, [selectedIds, isAllSelected]);

  // Selection handlers
  const handleToggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRecords.map((r) => r.id)));
    }
  };

  const handleSelectGroupRows = (rows: GroupRecord[]) => {
    const allSelectedInGroup = rows.every((r) => selectedIds.has(r.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelectedInGroup) {
        rows.forEach((r) => next.delete(r.id));
      } else {
        rows.forEach((r) => next.add(r.id));
      }
      return next;
    });
  };

  // Copy helpers with toast
  const triggerCopyFeedback = (key: string, message: string) => {
    setCopiedKey(key);
    setCopyToast(message);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
    setTimeout(() => {
      setCopyToast(null);
    }, 3000);
  };

  const handleCopyText = (text: string, key: string, label?: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    triggerCopyFeedback(key, `Đã copy: ${label || text}`);
  };

  const handleCopySelectedUids = () => {
    const uids = filteredRecords
      .filter((r) => selectedIds.has(r.id) && r.uid?.trim())
      .map((r) => r.uid.trim());

    if (uids.length === 0) {
      alert('Vui lòng chọn ít nhất 1 dòng có UID để copy.');
      return;
    }

    navigator.clipboard.writeText(uids.join('\n'));
    triggerCopyFeedback('btn-copy-selected', `Đã copy ${uids.length} UID đã chọn vào clipboard!`);
  };

  const handleCopyAllUids = () => {
    const uids = filteredRecords
      .filter((r) => r.uid?.trim())
      .map((r) => r.uid.trim());

    if (uids.length === 0) {
      alert('Không có UID nào trong danh sách đang hiển thị.');
      return;
    }

    navigator.clipboard.writeText(uids.join('\n'));
    triggerCopyFeedback('btn-copy-all', `Đã copy toàn bộ ${uids.length} UID vào clipboard!`);
  };

  const handleCopyVhhUids = () => {
    const uids = staffScopedRecords
      .filter((r) => {
        const n = (r.note || '').trim().toLowerCase();
        const uid = (r.uid || '').trim();
        const linked = uid ? viaMapByUid.get(uid) : undefined;
        const lReport = (linked?.adminReportStatus || '').toLowerCase();
        const lStatus = linked?.status || '';
        return (
          n === 'vhh' ||
          n.includes('vhh') ||
          n.includes('vô hiệu') ||
          lReport === 'vhh' ||
          lStatus === 'dead'
        );
      })
      .map((r) => r.uid?.trim())
      .filter(Boolean);

    const uniqueUids = Array.from(new Set(uids));
    if (uniqueUids.length === 0) {
      alert('Không có UID Via VHH nào trong danh sách hiện tại.');
      return;
    }
    navigator.clipboard.writeText(uniqueUids.join('\n'));
    triggerCopyFeedback('copy-vhh', `📋 Đã copy ${uniqueUids.length} UID Via VHH vào clipboard!`);
  };

  const handleCopyHanCheUids = () => {
    const uids = staffScopedRecords
      .filter((r) => {
        const n = (r.note || '').trim().toLowerCase();
        const uid = (r.uid || '').trim();
        const linked = uid ? viaMapByUid.get(uid) : undefined;
        const lNote = (linked?.note || '').toLowerCase();
        const lShared = (linked?.sharedNote || '').toLowerCase();
        return (
          n.includes('hạn chế') ||
          n.includes('han che') ||
          lNote.includes('hạn chế') ||
          lNote.includes('han che') ||
          lShared.includes('hạn chế') ||
          lShared.includes('han che')
        );
      })
      .map((r) => r.uid?.trim())
      .filter(Boolean);

    const uniqueUids = Array.from(new Set(uids));
    if (uniqueUids.length === 0) {
      alert('Không có UID Via Hạn Chế nào trong danh sách hiện tại.');
      return;
    }
    navigator.clipboard.writeText(uniqueUids.join('\n'));
    triggerCopyFeedback('copy-hanche', `📋 Đã copy ${uniqueUids.length} UID Via Hạn Chế vào clipboard!`);
  };

  const handleCopyGroupUids = (rows: GroupRecord[], groupName: string) => {
    const uids = rows
      .filter((r) => r.uid?.trim())
      .map((r) => r.uid.trim());

    if (uids.length === 0) {
      alert('Không có UID nào trong nhóm này.');
      return;
    }

    navigator.clipboard.writeText(uids.join('\n'));
    triggerCopyFeedback(`copy-grp-${groupName}`, `Đã copy ${uids.length} UID của nhóm "${groupName}"!`);
  };

  // Quick update note for single row
  const handleQuickUpdateNote = async (rowId: string, newNote: string) => {
    try {
      const isInteractionNote =
        newNote === 'Đang lên tương tác' || newNote === 'Có tương tác';
      const todayStr = getTodayShortDate();
      const updates: Partial<GroupRecord> = {
        note: newNote,
        ...(isInteractionNote
          ? {
              interactionStatus: newNote as GroupInteractionStatus,
              interactionDate: todayStr,
            }
          : {}),
      };
      await onUpdateRecord(rowId, updates);
      if (newNote.toUpperCase() === 'VHH') {
        triggerCopyFeedback(
          `note-${rowId}`,
          `🔴 Đã chuyển sang VHH & tự động cập nhật sang Quản Trị Via!`
        );
      } else if (isInteractionNote) {
        triggerCopyFeedback(
          `note-${rowId}`,
          `🔥 Đã chọn "${newNote}" & nhảy ngày TT: ${todayStr}!`
        );
      } else {
        triggerCopyFeedback(
          `note-${rowId}`,
          `Đã đổi ghi chú thành "${newNote || 'Trống'}" & đồng bộ Quản Trị Via`
        );
      }
    } catch (err) {
      console.error('Lỗi cập nhật ghi chú:', err);
    }
  };

  // Batch update note for selected rows
  const handleBatchUpdateNote = async (newNote: string) => {
    if (selectedIds.size === 0) return;
    try {
      const isInteractionNote =
        newNote === 'Đang lên tương tác' || newNote === 'Có tương tác';
      const todayStr = getTodayShortDate();
      const updatedList = scopedRecords
        .filter((r) => selectedIds.has(r.id))
        .map((r) => ({
          ...r,
          note: newNote,
          ...(isInteractionNote
            ? {
                interactionStatus: newNote as GroupInteractionStatus,
                interactionDate: todayStr,
              }
            : {}),
        }));

      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const item of updatedList) {
          await onUpdateRecord(item.id, {
            note: newNote,
            ...(isInteractionNote
              ? {
                  interactionStatus: newNote as GroupInteractionStatus,
                  interactionDate: todayStr,
                }
              : {}),
          });
        }
      }

      triggerCopyFeedback(
        'batch-note',
        newNote.toUpperCase() === 'VHH'
          ? `🔴 Đã gán VHH cho ${selectedIds.size} UID & đồng bộ sang Quản Trị Via!`
          : isInteractionNote
          ? `🔥 Đã gán "${newNote}" & nhảy ngày TT (${todayStr}) cho ${selectedIds.size} UID!`
          : `Đã gán ghi chú "${newNote || 'Trống'}" cho ${selectedIds.size} UID!`
      );
    } catch (err) {
      console.error('Lỗi gán ghi chú hàng loạt:', err);
    }
  };

  // Update Join Status for a single row
  const handleUpdateJoinStatus = async (id: string, newStatus: GroupJoinStatus) => {
    await onUpdateRecord(id, { joinStatus: newStatus });
    triggerCopyFeedback(`status-${id}`, `Đã chuyển: ${newStatus}`);
  };

  // Batch update Join Status
  const handleBatchUpdateJoinStatus = async (newStatus: GroupJoinStatus) => {
    if (selectedIds.size === 0) return;
    try {
      const ids = Array.from(selectedIds);
      const updatedList = records
        .filter((r) => selectedIds.has(r.id))
        .map((r) => ({ ...r, joinStatus: newStatus }));

      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const id of ids) {
          await onUpdateRecord(id, { joinStatus: newStatus });
        }
      }

      triggerCopyFeedback('batch-status', `Đã gán trạng thái "${newStatus}" cho ${selectedIds.size} UID!`);
    } catch (err) {
      console.error('Lỗi cập nhật trạng thái hàng loạt:', err);
    }
  };

  // Update Admin Join Report (Đã Duyệt, Chưa Jont, Không tìm thấy) for a single row (cho phép cả Admin và Nhân viên chọn)
  const handleUpdateAdminJoinReport = async (id: string, newReport: GroupAdminJoinReport) => {
    await onUpdateRecord(id, { adminJoinReport: newReport });
    triggerCopyFeedback(
      `admin-rep-${id}`,
      newReport
        ? `📢 Đã cập nhật mục Admin Báo: "${newReport}"!`
        : `Đã xóa trạng thái mục Admin Báo`
    );
  };

  // Batch update Admin Join Report for selected rows (cho phép cả Admin và Nhân viên chọn)
  const handleBatchUpdateAdminJoinReport = async (newReport: GroupAdminJoinReport) => {
    if (selectedIds.size === 0) return;
    try {
      const ids = Array.from(selectedIds);
      const updatedList = records
        .filter((r) => selectedIds.has(r.id))
        .map((r) => ({ ...r, adminJoinReport: newReport }));

      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const id of ids) {
          await onUpdateRecord(id, { adminJoinReport: newReport });
        }
      }

      triggerCopyFeedback(
        'batch-admin-rep',
        newReport
          ? `📢 Đã cập nhật mục Admin Báo "${newReport}" cho ${selectedIds.size} UID!`
          : `Đã xóa trạng thái Admin Báo cho ${selectedIds.size} UID!`
      );
    } catch (err) {
      console.error('Lỗi cập nhật báo cáo hàng loạt:', err);
    }
  };

  // Update interaction status for single row (auto jumps interactionDate to today DD/MM)
  const handleUpdateInteractionStatus = async (id: string, newStatus: GroupInteractionStatus | '') => {
    try {
      const todayStr = newStatus ? getTodayShortDate() : '';
      await onUpdateRecord(id, {
        interactionStatus: (newStatus || undefined) as any,
        interactionDate: todayStr,
      });
      triggerCopyFeedback(
        `interaction-${id}`,
        newStatus
          ? `Đã chọn "${newStatus}" • Ngày TT nhảy: ${todayStr}`
          : `Đã xóa trạng thái tương tác`
      );
    } catch (err) {
      console.error('Lỗi cập nhật tương tác:', err);
    }
  };

  // Update interaction date for a single row manually
  const handleUpdateInteractionDate = async (id: string, newDate: string) => {
    try {
      await onUpdateRecord(id, { interactionDate: newDate });
    } catch (err) {
      console.error('Lỗi cập nhật ngày tương tác:', err);
    }
  };

  // Update interaction status for whole group (auto jumps interactionDate to today DD/MM)
  const handleUpdateGroupInteractionStatus = async (
    groupId: string,
    rows: GroupRecord[],
    newStatus: GroupInteractionStatus | ''
  ) => {
    try {
      const todayStr = newStatus ? getTodayShortDate() : '';
      const updatedList = rows.map((r) => ({
        ...r,
        interactionStatus: (newStatus || undefined) as any,
        interactionDate: todayStr,
      }));
      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const r of rows) {
          await onUpdateRecord(r.id, {
            interactionStatus: (newStatus || undefined) as any,
            interactionDate: todayStr,
          });
        }
      }
      triggerCopyFeedback(
        `grp-interaction-${groupId}`,
        newStatus
          ? `Đã chọn "${newStatus}" cho cả nhóm • Ngày TT nhảy: ${todayStr}!`
          : `Đã xóa trạng thái tương tác của nhóm!`
      );
    } catch (err) {
      console.error('Lỗi cập nhật tương tác nhóm:', err);
    }
  };

  // Update interaction date for whole group
  const handleUpdateGroupInteractionDate = async (
    groupId: string,
    rows: GroupRecord[],
    newDate: string
  ) => {
    try {
      const updatedList = rows.map((r) => ({
        ...r,
        interactionDate: newDate,
      }));
      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const r of rows) {
          await onUpdateRecord(r.id, { interactionDate: newDate });
        }
      }
      triggerCopyFeedback(`grp-date-${groupId}`, `Đã cập nhật Ngày TT nhóm: ${newDate || 'Trống'}`);
    } catch (err) {
      console.error('Lỗi cập nhật ngày tương tác nhóm:', err);
    }
  };

  // Batch update interaction status for selected rows (auto jumps interactionDate to today DD/MM)
  const handleBatchUpdateInteractionStatus = async (newStatus: GroupInteractionStatus | '') => {
    if (selectedIds.size === 0) return;
    try {
      const todayStr = newStatus ? getTodayShortDate() : '';
      const updatedList = scopedRecords
        .filter((r) => selectedIds.has(r.id))
        .map((r) => ({
          ...r,
          interactionStatus: (newStatus || undefined) as any,
          interactionDate: todayStr,
        }));
      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedList);
      } else {
        for (const item of updatedList) {
          await onUpdateRecord(item.id, {
            interactionStatus: (newStatus || undefined) as any,
            interactionDate: todayStr,
          });
        }
      }
      triggerCopyFeedback(
        'batch-interaction',
        newStatus
          ? `Đã gán "${newStatus}" & nhảy Ngày TT (${todayStr}) cho ${selectedIds.size} dòng!`
          : `Đã xóa tương tác cho ${selectedIds.size} dòng!`
      );
    } catch (err) {
      console.error('Lỗi gán tương tác hàng loạt:', err);
    }
  };

  // Toggle Highlight (Via chính / Bôi xanh)
  const handleToggleHighlight = async (r: GroupRecord) => {
    const nextVal = !r.isHighlighted;
    await onUpdateRecord(r.id, { isHighlighted: nextVal });
  };

  // Admin: Lưu Ghi Chú Chung cho toàn bộ nhóm (chỉ ghi Firestore khi có thay đổi thực tế)
  const handleSaveGroupSharedNote = async (
    target: { groupId?: string; groupName?: string; rowIds?: string[] },
    rawNote: string,
    draftKey?: string
  ) => {
    if (!isAdmin) return;
    const { updatedRecords, changed, sanitizedNote } = applyGroupSharedNoteToRecords(
      records,
      target,
      rawNote
    );

    if (!changed) {
      if (draftKey) {
        setGroupSharedNoteDrafts((prev) => {
          if (!(draftKey in prev)) return prev;
          const next = { ...prev };
          delete next[draftKey];
          return next;
        });
      }
      return;
    }

    const opKey = draftKey || target.groupId || target.groupName || 'bulk-group-note';
    setSavingSharedNoteKey(opKey);
    try {
      if (onAddBatchRecords) {
        await onAddBatchRecords(updatedRecords);
      } else {
        for (const item of updatedRecords) {
          await onUpdateRecord(item.id, {
            groupSharedNote: sanitizedNote,
            updatedAt: item.updatedAt,
          });
        }
      }
      if (draftKey) {
        setGroupSharedNoteDrafts((prev) => {
          const next = { ...prev };
          delete next[draftKey];
          return next;
        });
      }
      triggerCopyFeedback(
        `grp-shared-note-${opKey}`,
        sanitizedNote
          ? `📝 Admin đã lưu ghi chú chung cho nhóm${target.groupName ? ` "${target.groupName}"` : ''} (${updatedRecords.length} dòng)!`
          : `🧹 Đã xóa ghi chú chung của nhóm${target.groupName ? ` "${target.groupName}"` : ''}!`
      );
    } catch (err) {
      console.error('Lỗi lưu ghi chú chung nhóm:', err);
      setStaffActionToast('⚠️ Không thể lưu ghi chú chung nhóm lên Cloud. Vui lòng thử lại.');
    } finally {
      setSavingSharedNoteKey(null);
    }
  };

  const handleSaveBulkGroupSharedNote = async () => {
    if (!isAdmin || selectedIds.size === 0) return;
    setIsSavingBulkGroupNote(true);
    try {
      await handleSaveGroupSharedNote(
        { rowIds: Array.from(selectedIds) },
        bulkGroupNoteInput
      );
      setBulkGroupNoteModalOpen(false);
    } finally {
      setIsSavingBulkGroupNote(false);
    }
  };

  // Delete request handlers (open safe in-app confirmation modal)
  const handleRequestDeleteRow = (r: GroupRecord) => {
    setDeleteConfirmTarget({
      type: 'single',
      title: 'Xác Nhận Xóa Dòng Nick Group',
      description: `Bạn có chắc muốn xóa dòng nick "${r.viaName || r.uid}" (UID: ${r.uid}) khỏi nhóm "${r.groupName}" không? Dữ liệu sẽ được xóa khỏi hệ thống.`,
      record: r,
      recordIds: [r.id],
    });
  };

  const handleRequestDeleteGroup = (groupName: string, rows: GroupRecord[]) => {
    setDeleteConfirmTarget({
      type: 'group',
      title: `Xác Nhận Xóa Cả Nhóm "${groupName}"`,
      description: `Bạn có chắc muốn xóa toàn bộ nhóm "${groupName}" gồm ${rows.length} nick Via không? Toàn bộ các dòng trong nhóm này sẽ bị xóa khỏi hệ thống.`,
      groupName,
      recordIds: rows.map((r) => r.id),
    });
  };

  const handleRequestDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    setDeleteConfirmTarget({
      type: 'batch',
      title: `Xác Nhận Xóa ${ids.length} Dòng Group Đã Chọn`,
      description: `Bạn có chắc muốn xóa ${ids.length} dòng Group đang chọn khỏi hệ thống không? Dữ liệu sẽ được xóa vĩnh viễn khỏi Cloud Firestore.`,
      recordIds: ids,
    });
  };

  const handleRequestClearAll = () => {
    if (!isAdmin || records.length === 0) return;
    setDeleteConfirmTarget({
      type: 'clear-all',
      title: '⚠️ QUYỀN ADMIN: XÓA TRẮNG TOÀN BỘ BẢNG GROUP',
      description: `Bạn có chắc chắn muốn XÓA TRẮNG toàn bộ ${records.length} dòng dữ liệu trong bảng Group không? Thao tác này sẽ xóa sạch dữ liệu nhóm để bạn tự nhập lại từ đầu.`,
      recordIds: records.map((r) => r.id),
    });
  };

  const handleExecuteDeleteConfirm = async () => {
    if (!deleteConfirmTarget) return;
    setIsDeleting(true);
    try {
      if (deleteConfirmTarget.type === 'clear-all') {
        if (onClearAllRecords) {
          await onClearAllRecords();
        } else if (onDeleteBatchRecords) {
          await onDeleteBatchRecords(records.map((r) => r.id));
        }
        setSelectedIds(new Set());
        setStaffActionToast('🗑️ Admin đã xóa trắng toàn bộ bảng Group thành công!');
      } else if (deleteConfirmTarget.type === 'single') {
        if (deleteConfirmTarget.record) {
          await onDeleteRecord(deleteConfirmTarget.record.id);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(deleteConfirmTarget.record!.id);
            return next;
          });
          setStaffActionToast(`🗑️ Đã xóa nick "${deleteConfirmTarget.record.viaName || deleteConfirmTarget.record.uid}" thành công!`);
        }
      } else if (deleteConfirmTarget.type === 'group' || deleteConfirmTarget.type === 'batch') {
        const ids = deleteConfirmTarget.recordIds || [];
        if (ids.length > 0) {
          if (onDeleteBatchRecords) {
            await onDeleteBatchRecords(ids);
          } else {
            for (const id of ids) {
              await onDeleteRecord(id);
            }
          }
          setSelectedIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
          });
          setStaffActionToast(`🗑️ Đã xóa ${ids.length} dòng Group thành công!`);
        }
      }
    } catch (err) {
      console.error('Lỗi khi xóa dữ liệu group:', err);
      setStaffActionToast('❌ Có lỗi xảy ra khi xóa dữ liệu');
    } finally {
      setIsDeleting(false);
      setDeleteConfirmTarget(null);
      setTimeout(() => setStaffActionToast(null), 3500);
    }
  };

  // Aliases for compatibility
  const handleDeleteRow = handleRequestDeleteRow;
  const handleDeleteSelected = handleRequestDeleteSelected;

  // Apply staff change for single, group, or bulk selection
  const handleApplyStaffChange = async (newStaff: string) => {
    if (!staffChangeTarget || !newStaff.trim()) return;
    const staff = newStaff.trim();
    let idsToUpdate = [...staffChangeTarget.recordIds];

    // If single row but user checked "apply to whole group"
    if (applyToWholeGroupInModal && staffChangeTarget.groupName) {
      const gNameLower = staffChangeTarget.groupName.trim().toLowerCase();
      const groupRowIds = records
        .filter((r) => (r.groupName || '').trim().toLowerCase() === gNameLower)
        .map((r) => r.id);
      idsToUpdate = Array.from(new Set([...idsToUpdate, ...groupRowIds]));
    }

    const idSet = new Set(idsToUpdate);
    if (idsToUpdate.length === 1) {
      await onUpdateRecord(idsToUpdate[0], { staffName: staff });
    } else if (onAddBatchRecords) {
      const updated = records
        .filter((r) => idSet.has(r.id))
        .map((r) => ({ ...r, staffName: staff }));
      await onAddBatchRecords(updated);
    } else {
      for (const id of idsToUpdate) {
        await onUpdateRecord(id, { staffName: staff });
      }
    }

    setStaffActionToast(`Đã chuyển ${idsToUpdate.length} UID cho nhân viên: "${staff}"`);
    setTimeout(() => setStaffActionToast(null), 3500);
    setStaffChangeTarget(null);
    setTargetStaffInput('');
    setApplyToWholeGroupInModal(false);
  };

  // Apply Via update for single row, group, or bulk selection
  const handleApplyViaUpdate = async () => {
    if (!viaUpdateTarget || !newViaUidInput.trim()) return;

    const trimmedUid = newViaUidInput.split('|')[0].trim();
    const trimmedViaName = newViaNameInput.trim();

    if (
      onSupplementVia &&
      (suppPass.trim() || suppTwoFa.trim() || suppEmail.trim() || suppEmailPass.trim())
    ) {
      const builtVia = buildFullViaString({
        uid: trimmedUid,
        pass: suppPass,
        twoFa: suppTwoFa,
        email: suppEmail,
        emailPass: suppEmailPass,
      });
      await onSupplementVia(
        trimmedUid,
        builtVia,
        newViaStaffInput !== 'keep' && newViaStaffInput ? newViaStaffInput : currentUser.name
      );
    }

    let idsToUpdate = [...viaUpdateTarget.recordIds];

    if (applyToWholeGroupInViaModal && viaUpdateTarget.groupName) {
      const gNameLower = viaUpdateTarget.groupName.trim().toLowerCase();
      const groupRowIds = records
        .filter((r) => (r.groupName || '').trim().toLowerCase() === gNameLower)
        .map((r) => r.id);
      idsToUpdate = Array.from(new Set([...idsToUpdate, ...groupRowIds]));
    }

    const updates: Partial<GroupRecord> = {
      uid: trimmedUid,
      ...(trimmedViaName ? { viaName: trimmedViaName } : {}),
      ...(newViaJoinStatusInput !== 'keep' ? { joinStatus: newViaJoinStatusInput as GroupJoinStatus } : {}),
      ...(newViaStaffInput !== 'keep' && newViaStaffInput ? { staffName: newViaStaffInput } : {}),
      updatedAt: new Date().toISOString(),
    };

    const idSet = new Set(idsToUpdate);

    if (idsToUpdate.length === 1) {
      await onUpdateRecord(idsToUpdate[0], updates);
    } else if (onAddBatchRecords) {
      const updated = records
        .filter((r) => idSet.has(r.id))
        .map((r) => ({ ...r, ...updates }));
      await onAddBatchRecords(updated);
    } else {
      for (const id of idsToUpdate) {
        await onUpdateRecord(id, updates);
      }
    }

    setStaffActionToast(`🎉 Đã update Via "${trimmedUid}" thành công cho ${idsToUpdate.length} dòng Group!`);
    setTimeout(() => setStaffActionToast(null), 3500);
    setViaUpdateTarget(null);
    setNewViaUidInput('');
    setNewViaNameInput('');
    setApplyToWholeGroupInViaModal(false);
  };

  // Quick stats (phân phạm vi theo nhân viên đang chọn)
  const totalGroupsCount = useMemo(() => {
    const set = new Set(staffScopedRecords.map((r) => r.groupName?.trim().toLowerCase()).filter(Boolean));
    return set.size;
  }, [staffScopedRecords]);

  const totalHighlightedCount = useMemo(() => {
    return staffScopedRecords.filter((r) => r.isHighlighted).length;
  }, [staffScopedRecords]);

  const totalWithNotesCount = useMemo(() => {
    return staffScopedRecords.filter((r) => r.note?.trim()).length;
  }, [staffScopedRecords]);

  return (
    <div className="space-y-4">
      {/* Toast notification */}
      {(copyToast || staffActionToast) && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-xl border border-blue-500 flex items-center space-x-2 text-xs font-bold animate-bounce">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{staffActionToast || copyToast}</span>
        </div>
      )}

      {/* 🌟 HÀNG TRÊN CÙNG HIỂN THỊ TÊN NHÂN VIÊN TO RÕ ĐẸP MẮT KHI CHỌN NHÂN VIÊN GROUP */}
      {(selectedStaffFilter !== 'ALL' || !isAdmin) && (
        <div className="bg-gradient-to-r from-red-900 via-rose-700 to-red-900 text-white px-4 py-3 rounded-2xl border-2 border-red-950/30 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center flex-wrap gap-3">
            <div className="w-10 h-10 rounded-xl bg-white text-red-800 font-black flex items-center justify-center text-sm shadow-sm border-2 border-red-200 shrink-0">
              {(canViewAllGroups && selectedStaffFilter !== 'ALL' ? selectedStaffFilter : currentUser.name).trim().slice(0, 2).toUpperCase() || 'NV'}
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-widest text-rose-200 font-bold leading-none mb-0.5">
                {!isAdmin && canViewAllGroups && selectedStaffFilter === 'ALL'
                  ? 'CHẾ ĐỘ XEM TOÀN BỘ BẢNG B2 GROUP'
                  : 'BẢNG QUẢN LÝ GROUP CỦA NHÂN VIÊN'}
              </span>
              <span className="text-lg sm:text-xl font-black text-white tracking-wide leading-tight">
                {canViewAllGroups && selectedStaffFilter !== 'ALL'
                  ? selectedStaffFilter
                  : !isAdmin && canViewAllGroups
                    ? `${currentUser.name} • Tất cả nhóm B2`
                    : currentUser.name}
              </span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-1.5 text-xs font-bold">
            <span className="px-3 py-1 rounded-lg bg-white text-red-800 font-black shadow-2xs border border-red-200">
              👥 {totalGroupsCount} Nhóm ({staffScopedRecords.length} Dòng • {uniqueUidsCount} Via)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-600/90 text-white border border-emerald-400">
              ✅ Đã Jon: {joinStatusCounts.daJon}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-600/90 text-white border border-amber-400">
              ⏳ Chờ duyệt: {joinStatusCounts.choDuyet}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-indigo-700/90 text-white border border-indigo-400">
              🛡️ Admin Đã Duyệt: {adminReportCounts.daDuyet}
            </span>
            {noteCounts.vhh > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white border border-rose-300 animate-pulse">
                🔴 VHH: {noteCounts.vhh}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Top Header Card */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-2xs space-y-3">
        {/* ROW 1: Title (Left) + Action Buttons (Right) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Left Title */}
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center font-bold shadow-2xs shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  BẢNG QUẢN LÝ GROUP FACEBOOK
                </h1>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                  {staffScopedRecords.length} Dòng Group
                </span>
                {selectedStaffFilter !== 'ALL' && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                    NV: {selectedStaffFilter}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAdmin
                  ? 'Quản lý tập trung các Group Facebook, phân quyền nhân viên và theo dõi tương tác nick via.'
                  : canViewAllGroups
                    ? 'Chế độ Nhân Viên (Xem toàn bộ B2): Hiển thị tất cả Group Facebook theo quyền Admin cấp.'
                    : `Chế độ Nhân Viên: Chỉ hiển thị các Group Facebook do ${currentUser.name} phụ trách chăm sóc`}
              </p>
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center flex-wrap gap-2 shrink-0">
            {/* Primary Action 1: Add row */}
            <button
              type="button"
              id="btn-add-group-row"
              onClick={() => onOpenAddModal({ initialMode: 'single' })}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title="Thêm 1 dòng nick via vào nhóm Facebook"
            >
              <Plus className="w-4 h-4" />
              <span>+ Thêm Dòng Group</span>
            </button>

            {/* Primary Action 2: Batch UIDs to group */}
            <button
              type="button"
              id="btn-batch-uids-group"
              onClick={() => onOpenAddModal({ initialMode: 'batch' })}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title="Nhập hàng loạt danh sách UID vào 1 group bất kỳ"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>+ Nhập Hàng Loạt UID</span>
            </button>

            {/* Import Excel */}
            <button
              type="button"
              onClick={onOpenBulkImportModal}
              className="inline-flex items-center space-x-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold border border-slate-300 transition-colors shadow-2xs cursor-pointer"
              title="Nhập dữ liệu Group từ file Excel"
            >
              <Upload className="w-3.5 h-3.5 text-slate-600" />
              <span>Import Excel</span>
            </button>

            {/* Export Excel */}
            <button
              type="button"
              onClick={() => exportGroupToXLSX(orderedFilteredRecords)}
              className="inline-flex items-center space-x-1 px-3 py-2 bg-white hover:bg-slate-50 text-emerald-700 rounded-xl text-xs font-semibold border border-slate-300 transition-colors shadow-2xs cursor-pointer"
              title="Xuất bảng Group hiện tại ra Excel (.xlsx)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>

            {/* Copy All UIDs */}
            <button
              type="button"
              onClick={handleCopyAllUids}
              className={`inline-flex items-center space-x-1 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors shadow-2xs cursor-pointer ${
                copiedKey === 'btn-copy-all'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-white hover:bg-slate-50 text-indigo-700 border-slate-300'
              }`}
              title="Sao chép toàn bộ UID đang hiển thị"
            >
              {copiedKey === 'btn-copy-all' ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5 text-indigo-600" />}
              <span>Copy UID ({filteredRecords.length})</span>
            </button>

            {/* Select All */}
            <button
              type="button"
              onClick={handleToggleSelectAll}
              className={`inline-flex items-center space-x-1 px-2.5 py-2 text-xs font-semibold rounded-xl border transition-colors shadow-2xs cursor-pointer ${
                isAllSelected
                  ? 'bg-slate-800 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              title={isAllSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả dòng'}
            >
              {isAllSelected ? <CheckSquare className="w-3.5 h-3.5 text-emerald-400" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
              <span>{isAllSelected ? 'Bỏ chọn' : 'Soát tất cả'}</span>
            </button>

            {/* Sync DB */}
            {onRefreshRecords && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await onRefreshRecords();
                    setStaffActionToast('🔄 Đã làm mới & đồng bộ trực tiếp với CSDL Google Cloud Firestore!');
                    setTimeout(() => setStaffActionToast(null), 3000);
                  } catch (e) {
                    console.error(e);
                  }
                }}
                className="p-2 bg-white hover:bg-slate-50 text-sky-700 rounded-xl text-xs font-semibold border border-slate-300 shadow-2xs transition-colors cursor-pointer"
                title="Làm mới CSDL từ Cloud Firestore"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-600" />
              </button>
            )}

            {/* Clear All - Admin */}
            {records.length > 0 && isAdmin && (
              <button
                type="button"
                onClick={handleRequestClearAll}
                className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold border border-rose-300 shadow-2xs transition-colors cursor-pointer"
                title="Xóa trắng bảng Group (Quyền Admin)"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              </button>
            )}
          </div>
        </div>

        {/* ROW 2: KPI Statistics Cards for Group Management */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-1">
          {/* Card 1: Tổng Số Nhóm & Via */}
          <div className="bg-slate-50 hover:bg-slate-100/80 transition-colors rounded-xl p-3 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Tổng Nhóm
              </span>
              <div className="w-7 h-7 rounded-lg bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-1.5">
              <div className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {totalGroupsCount} <span className="text-xs font-semibold text-slate-500">Nhóm</span>
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">
                <b className="text-slate-700">{uniqueUidsCount}</b> Nick Via • <b className="text-slate-700">{staffScopedRecords.length}</b> Dòng
              </div>
            </div>
          </div>

          {/* Card 2: Trạng Thái Tham Gia */}
          <div className="bg-emerald-50/60 hover:bg-emerald-50 transition-colors rounded-xl p-3 border border-emerald-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
                Đã Tham Gia
              </span>
              <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-1.5">
              <div className="text-xl sm:text-2xl font-black text-emerald-900 tracking-tight">
                {joinStatusCounts.daJon} <span className="text-xs font-semibold text-emerald-700">Đã Jon</span>
              </div>
              <div className="text-[11px] text-emerald-700 font-medium mt-0.5 truncate">
                Chờ duyệt: <b>{joinStatusCounts.choDuyet}</b> • Chưa: <b>{joinStatusCounts.chua}</b>
              </div>
            </div>
          </div>

          {/* Card 3: THỐNG KÊ VIA VHH (VÔ HIỆU HÓA) */}
          <div className={`transition-all rounded-xl p-3 border shadow-2xs flex flex-col justify-between ${
            selectedNoteFilter === 'VHH'
              ? 'bg-rose-100/90 border-rose-400 ring-2 ring-rose-400'
              : noteCounts.vhh > 0
              ? 'bg-rose-50/70 hover:bg-rose-50 border-rose-200/90'
              : 'bg-slate-50 border-slate-200/90'
          }`}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Via VHH</span>
              </span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                noteCounts.vhh > 0 ? 'bg-rose-600 text-white animate-pulse' : 'bg-slate-200 text-slate-600'
              }`}>
                {noteCounts.vhh} dòng
              </span>
            </div>
            <div className="mt-1.5">
              <div className="text-xl sm:text-2xl font-black text-rose-900 tracking-tight">
                {noteCounts.vhhUids} <span className="text-xs font-semibold text-rose-700">Nick VHH</span>
              </div>
              <div className="flex items-center justify-between gap-1 mt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedNoteFilter(selectedNoteFilter === 'VHH' ? 'ALL' : 'VHH')}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                    selectedNoteFilter === 'VHH'
                      ? 'bg-rose-700 text-white'
                      : 'bg-white hover:bg-rose-100 text-rose-800 border border-rose-300'
                  }`}
                  title="Lọc danh sách các dòng có Nick Via VHH"
                >
                  {selectedNoteFilter === 'VHH' ? 'Đang lọc VHH' : 'Lọc VHH'}
                </button>
                {noteCounts.vhh > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyVhhUids}
                    className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shadow-2xs transition-colors flex items-center gap-0.5"
                    title="Sao chép toàn bộ UID nick Via VHH"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Copy UID</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Card 4: THỐNG KÊ VIA HẠN CHẾ */}
          <div className={`transition-all rounded-xl p-3 border shadow-2xs flex flex-col justify-between ${
            selectedNoteFilter === 'Hạn Chế'
              ? 'bg-amber-100/90 border-amber-400 ring-2 ring-amber-400'
              : noteCounts.hanChe > 0
              ? 'bg-amber-50/70 hover:bg-amber-50 border-amber-200/90'
              : 'bg-slate-50 border-slate-200/90'
          }`}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                <span>Via Hạn Chế</span>
              </span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                noteCounts.hanChe > 0 ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-600'
              }`}>
                {noteCounts.hanChe} dòng
              </span>
            </div>
            <div className="mt-1.5">
              <div className="text-xl sm:text-2xl font-black text-amber-950 tracking-tight">
                {noteCounts.hanCheUids} <span className="text-xs font-semibold text-amber-800">Nick Hạn Chế</span>
              </div>
              <div className="flex items-center justify-between gap-1 mt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedNoteFilter(selectedNoteFilter === 'Hạn Chế' ? 'ALL' : 'Hạn Chế')}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                    selectedNoteFilter === 'Hạn Chế'
                      ? 'bg-amber-700 text-white'
                      : 'bg-white hover:bg-amber-100 text-amber-900 border border-amber-300'
                  }`}
                  title="Lọc danh sách các dòng có Nick Via bị Hạn Chế"
                >
                  {selectedNoteFilter === 'Hạn Chế' ? 'Đang lọc Hạn Chế' : 'Lọc Hạn Chế'}
                </button>
                {noteCounts.hanChe > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyHanCheUids}
                    className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-2xs transition-colors flex items-center gap-0.5"
                    title="Sao chép toàn bộ UID nick Via bị Hạn Chế"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Copy UID</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Card 5: Via Chính & Checkpoint */}
          <div className="bg-indigo-50/50 hover:bg-indigo-50 transition-colors rounded-xl p-3 border border-indigo-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-800 uppercase tracking-wider flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>Via Chính & CP</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">
                {totalHighlightedCount} chính
              </span>
            </div>
            <div className="mt-1.5">
              <div className="text-xl sm:text-2xl font-black text-indigo-950 tracking-tight">
                {totalHighlightedCount} <span className="text-xs font-semibold text-indigo-700">Via Chính</span>
              </div>
              <div className="text-[11px] text-indigo-700 font-medium mt-0.5 truncate">
                CP 282: <b>{noteCounts.c282}</b> • CP 956: <b>{noteCounts.c956}</b>
              </div>
            </div>
          </div>
        </div>

        {/* ROW 3: Horizontal Stats Ribbon & Quick Filter Buttons */}
        <div className="bg-slate-50/90 rounded-xl p-2 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
              Thống kê & Lọc:
            </span>

            {/* Total groups */}
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white text-slate-700 border border-slate-200 font-semibold shadow-2xs">
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <span>Tổng: <b className="text-slate-900">{totalGroupsCount}</b> Nhóm ({uniqueUidsCount} Via)</span>
            </span>

            {/* Đã Jon */}
            <button
              type="button"
              onClick={() => setSelectedJoinStatusFilter(selectedJoinStatusFilter === 'Đã Jon' ? 'ALL' : 'Đã Jon')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedJoinStatusFilter === 'Đã Jon'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
              title="Nhấn để lọc các nick Đã Jon"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Đã Jon: <b>{joinStatusCounts.daJon}</b></span>
            </button>

            {/* Jon chờ duyệt */}
            <button
              type="button"
              onClick={() => setSelectedJoinStatusFilter(selectedJoinStatusFilter === 'Jon chờ duyệt' ? 'ALL' : 'Jon chờ duyệt')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedJoinStatusFilter === 'Jon chờ duyệt'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
              title="Nhấn để lọc các nick Jon chờ duyệt"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Chờ duyệt: <b>{joinStatusCounts.choDuyet}</b></span>
            </button>

            {/* Chưa */}
            <button
              type="button"
              onClick={() => setSelectedJoinStatusFilter(selectedJoinStatusFilter === 'Chưa' ? 'ALL' : 'Chưa')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedJoinStatusFilter === 'Chưa'
                  ? 'bg-slate-700 text-white border-slate-700 shadow-2xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              title="Nhấn để lọc các nick Chưa Jon"
            >
              <XCircle className="w-3.5 h-3.5 text-slate-400" />
              <span>Chưa: <b>{joinStatusCounts.chua}</b></span>
            </button>

            {/* Admin Báo: Đã Duyệt */}
            <button
              type="button"
              onClick={() => setSelectedAdminReportFilter(selectedAdminReportFilter === 'Đã Duyệt' ? 'ALL' : 'Đã Duyệt')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedAdminReportFilter === 'Đã Duyệt'
                  ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                  : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
              }`}
              title="Lọc các nick Admin báo: Đã Duyệt"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Đã Duyệt: <b>{adminReportCounts.daDuyet}</b></span>
            </button>

            {/* Admin Báo: Chưa Jont */}
            <button
              type="button"
              onClick={() => setSelectedAdminReportFilter(selectedAdminReportFilter === 'Chưa Jont' ? 'ALL' : 'Chưa Jont')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedAdminReportFilter === 'Chưa Jont'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                  : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
              title="Lọc các nick Admin báo: Chưa Jont"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Chưa Jont: <b>{adminReportCounts.chuaJont}</b></span>
            </button>

            {/* Admin Báo: Không tìm thấy */}
            <button
              type="button"
              onClick={() => setSelectedAdminReportFilter(selectedAdminReportFilter === 'Không tìm thấy' ? 'ALL' : 'Không tìm thấy')}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                selectedAdminReportFilter === 'Không tìm thấy'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                  : 'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100'
              }`}
              title="Lọc các nick Admin báo: Không tìm thấy"
            >
              <XCircle className="w-3.5 h-3.5 text-rose-600" />
              <span>Không tìm thấy: <b>{adminReportCounts.khongTimThay}</b></span>
            </button>

            {/* Via Chính */}
            <button
              type="button"
              onClick={() => setHighlightedOnly(!highlightedOnly)}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                highlightedOnly
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
              }`}
              title="Nhấn để bật/tắt chỉ lọc Via Chính"
            >
              <Check className="w-3.5 h-3.5 text-indigo-600" />
              <span>Via Chính: <b>{totalHighlightedCount}</b></span>
            </button>

            {/* THỐNG KÊ VIA VHH */}
            <button
              type="button"
              id="stat-btn-via-vhh"
              onClick={() => setSelectedNoteFilter(selectedNoteFilter === 'VHH' ? 'ALL' : 'VHH')}
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border shadow-2xs ${
                selectedNoteFilter === 'VHH'
                  ? 'bg-rose-600 text-white border-rose-600 ring-2 ring-rose-300'
                  : noteCounts.vhh > 0
                  ? 'bg-rose-100/90 text-rose-900 border-rose-300 hover:bg-rose-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
              title="Nhấn để lọc danh sách Via VHH (Vô Hiệu Hóa)"
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${selectedNoteFilter === 'VHH' ? 'text-white' : 'text-rose-600'}`} />
              <span>Via VHH:</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                selectedNoteFilter === 'VHH'
                  ? 'bg-white text-rose-700'
                  : noteCounts.vhh > 0
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}>
                {noteCounts.vhh}
              </span>
            </button>

            {/* THỐNG KÊ VIA HẠN CHẾ */}
            <button
              type="button"
              id="stat-btn-via-han-che"
              onClick={() => setSelectedNoteFilter(selectedNoteFilter === 'Hạn Chế' ? 'ALL' : 'Hạn Chế')}
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border shadow-2xs ${
                selectedNoteFilter === 'Hạn Chế'
                  ? 'bg-amber-600 text-white border-amber-600 ring-2 ring-amber-300'
                  : noteCounts.hanChe > 0
                  ? 'bg-amber-100/90 text-amber-950 border-amber-300 hover:bg-amber-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
              title="Nhấn để lọc danh sách Nick Via bị Hạn Chế"
            >
              <ShieldAlert className={`w-3.5 h-3.5 ${selectedNoteFilter === 'Hạn Chế' ? 'text-white' : 'text-amber-600'}`} />
              <span>Hạn Chế:</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                selectedNoteFilter === 'Hạn Chế'
                  ? 'bg-white text-amber-800'
                  : noteCounts.hanChe > 0
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}>
                {noteCounts.hanChe}
              </span>
            </button>

            {/* Checkpoint 282 nếu có */}
            {noteCounts.c282 > 0 && (
              <button
                type="button"
                onClick={() => setSelectedNoteFilter(selectedNoteFilter === '282' ? 'ALL' : '282')}
                className={`inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                  selectedNoteFilter === '282'
                    ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                    : 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100'
                }`}
                title="Lọc các nick bị Checkpoint 282"
              >
                <span>CP 282: <b>{noteCounts.c282}</b></span>
              </button>
            )}

            {/* Checkpoint 956 nếu có */}
            {noteCounts.c956 > 0 && (
              <button
                type="button"
                onClick={() => setSelectedNoteFilter(selectedNoteFilter === '956' ? 'ALL' : '956')}
                className={`inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                  selectedNoteFilter === '956'
                    ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                    : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                }`}
                title="Lọc các nick bị Checkpoint 956"
              >
                <span>CP 956: <b>{noteCounts.c956}</b></span>
              </button>
            )}
          </div>

          <div className="text-[11px] text-slate-500 font-medium shrink-0">
            Hiển thị: <strong className="text-slate-800">{filteredRecords.length}</strong> / {scopedRecords.length} dòng
          </div>
        </div>

        {/* ROW 3: Staff Tabs for Admin & B2 Full-View Staff */}
        {canViewAllGroups && allKnownStaff.length > 0 && (
          <div className="flex items-center space-x-1.5 overflow-x-auto py-1 scrollbar-thin border-b border-slate-100 text-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-red-600" />
              <span>Nhân viên:</span>
            </span>

            <button
              type="button"
              onClick={() => {
                setSelectedStaffFilter('ALL');
                onSelectStaffFilter?.('ALL');
              }}
              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer shrink-0 ${
                selectedStaffFilter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span>Tất Cả</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                selectedStaffFilter === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
              }`}>
                {scopedRecords.length}
              </span>
            </button>

            {allKnownStaff.map((staffName) => {
              const isSelected =
                selectedStaffFilter.trim().toLowerCase() === staffName.trim().toLowerCase() ||
                (selectedStaffFilter !== 'ALL' && areStaffNamesEquivalent(selectedStaffFilter, staffName));
              const staffCount = scopedRecords.filter(
                (r) =>
                  (r.staffName || '').trim().toLowerCase() === staffName.trim().toLowerCase() ||
                  areStaffNamesEquivalent(r.staffName, staffName)
              ).length;

              return (
                <button
                  key={staffName}
                  type="button"
                  onClick={() => {
                    const nextStaff = isSelected ? 'ALL' : staffName;
                    setSelectedStaffFilter(nextStaff);
                    onSelectStaffFilter?.(nextStaff);
                  }}
                  className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer shrink-0 ${
                    isSelected
                      ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white' : 'bg-red-500'}`} />
                  <span>{staffName}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                    isSelected ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {staffCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* ROW 4: Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
            {/* Search (Supports multi-line bulk UID paste - 1 UID per line) */}
            <div className="relative min-w-[220px] max-w-md flex-1">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
              <textarea
                rows={
                  searchQuery.includes('\n')
                    ? Math.min(searchQuery.split(/\r?\n/).filter((l) => l.trim()).length, 5)
                    : 1
                }
                placeholder="Tìm nhóm, hoặc dán hàng loạt UID (mỗi UID 1 dòng)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-16 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-1 focus:ring-red-500 focus:border-red-500 transition-all placeholder:text-slate-400 font-mono resize-y leading-snug"
                title="Có thể dán nhiều UID cùng lúc (mỗi UID 1 dòng) để tìm kiếm hàng loạt"
              />
              {searchQuery && (
                <div className="absolute right-2 top-1.5 flex items-center space-x-1">
                  {searchQuery.split(/\r?\n/).filter((l) => l.trim()).length > 1 && (
                    <span className="px-1.5 py-0.5 bg-red-100 text-red-800 rounded text-[10px] font-extrabold font-sans">
                      {searchQuery.split(/\r?\n/).filter((l) => l.trim()).length} UID
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer bg-white/80 rounded px-1"
                    title="Xóa tìm kiếm"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            {/* Nhân Viên báo Dropdown */}
            <select
              value={selectedJoinStatusFilter}
              onChange={(e) => setSelectedJoinStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer focus:ring-1 focus:ring-red-500"
              title="Lọc theo cột Nhân Viên báo (Đã Jon / Jon chờ duyệt / Chưa)"
            >
              <option value="ALL">Nhân Viên báo: Tất Cả ({staffScopedRecords.length})</option>
              <option value="Đã Jon">✅ Đã Jon ({joinStatusCounts.daJon})</option>
              <option value="Jon chờ duyệt">⏳ Jon chờ duyệt ({joinStatusCounts.choDuyet})</option>
              <option value="Chưa">✕ Chưa ({joinStatusCounts.chua})</option>
            </select>

            {/* Admin Báo Dropdown */}
            <select
              value={selectedAdminReportFilter}
              onChange={(e) => setSelectedAdminReportFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer focus:ring-1 focus:ring-red-500"
              title="Lọc theo cột Admin Báo (Đã Duyệt / Chưa Jont / Không tìm thấy)"
            >
              <option value="ALL">Admin báo: Tất Cả ({staffScopedRecords.length})</option>
              <option value="Đã Duyệt">✅ Đã Duyệt ({adminReportCounts.daDuyet})</option>
              <option value="Chưa Jont">⚠️ Chưa Jont ({adminReportCounts.chuaJont})</option>
              <option value="Không tìm thấy">❌ Không tìm thấy ({adminReportCounts.khongTimThay})</option>
              <option value="NONE">Chưa báo ({adminReportCounts.none})</option>
            </select>

            {/* Tình trạng / Note Dropdown */}
            <select
              value={selectedNoteFilter}
              onChange={(e) => setSelectedNoteFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer focus:ring-1 focus:ring-red-500"
              title="Lọc tình trạng via / ghi chú"
            >
              <option value="ALL">Tình trạng: Tất Cả ({staffScopedRecords.length})</option>
              <option value="Đang lên tương tác">🔥 Đang lên tương tác ({interactionCounts.dangLen})</option>
              <option value="Có tương tác">🟢 Có tương tác ({interactionCounts.coTuongTac})</option>
              <option value="VHH">🔴 VHH ({noteCounts.vhh})</option>
              <option value="282">🟠 282 ({noteCounts.c282})</option>
              <option value="956">🟣 956 ({noteCounts.c956})</option>
              <option value="956 Code mail">✉️ 956 Code mail ({noteCounts.c956Mail})</option>
              <option value="956 SDT">📱 956 SDT ({noteCounts.c956Sdt})</option>
              <option value="Hạn Chế">🟡 Hạn Chế ({noteCounts.hanChe})</option>
              <option value="NONE">Trống ({noteCounts.none})</option>
            </select>

            {/* Tương tác Dropdown */}
            <select
              value={selectedInteractionFilter}
              onChange={(e) => setSelectedInteractionFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer focus:ring-1 focus:ring-red-500"
              title="Lọc ghi chú & mức độ tương tác"
            >
              <option value="ALL">Tương tác: Tất Cả ({staffScopedRecords.length})</option>
              <option value="Đang lên tương tác">🔥 Đang lên tương tác ({interactionCounts.dangLen})</option>
              <option value="Có tương tác">🟢 Có tương tác ({interactionCounts.coTuongTac})</option>
              <option value="Tương tác ổn">🟢 Tương tác ổn ({interactionCounts.on})</option>
              <option value="Tương tác vừa">🟡 Tương tác vừa ({interactionCounts.vua})</option>
              <option value="Không có tương tác">🔴 Không tương tác ({interactionCounts.khong})</option>
              <option value="NONE">Chưa chọn ({interactionCounts.none})</option>
            </select>

            {/* Clear filter button if active */}
            {(searchQuery || selectedJoinStatusFilter !== 'ALL' || selectedAdminReportFilter !== 'ALL' || selectedNoteFilter !== 'ALL' || selectedInteractionFilter !== 'ALL' || highlightedOnly || selectedStaffFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedJoinStatusFilter('ALL');
                  setSelectedAdminReportFilter('ALL');
                  setSelectedNoteFilter('ALL');
                  setSelectedInteractionFilter('ALL');
                  setHighlightedOnly(false);
                  setSelectedStaffFilter('ALL');
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-red-700 underline cursor-pointer"
              >
                Đặt lại lọc
              </button>
            )}
          </div>

          {/* View switcher */}
          <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer flex items-center space-x-1 ${
                viewMode === 'grouped'
                  ? 'bg-white text-red-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Xem nhóm gộp từng Group"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Gộp Nhóm</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('flat')}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer flex items-center space-x-1 ${
                viewMode === 'flat'
                  ? 'bg-white text-red-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Xem danh sách chi tiết từng dòng"
            >
              <List className="w-3.5 h-3.5" />
              <span>Bảng Chi Tiết</span>
            </button>
          </div>
          {canAdminReorderGroups && viewMode === 'grouped' && groupedData.length > 1 && (
            <span
              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold"
              title="Admin có thể kéo thả biểu tượng 6 chấm ở đầu mỗi nhóm hoặc bấm mũi tên lên/xuống để sắp xếp thứ tự nhóm"
            >
              <GripVertical className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>{isSavingGroupOrder ? 'Đang lưu thứ tự...' : 'Admin: Kéo thả sắp xếp nhóm'}</span>
            </span>
          )}
        </div>
      </div>

      {/* 🔴 Thông báo khi đang lọc Via VHH hoặc Hạn Chế */}
      {selectedNoteFilter === 'VHH' && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="font-black text-rose-950 flex items-center gap-1.5">
                <span>Đang Lọc: {filteredRecords.length} Dòng Via Vô Hiệu Hóa (VHH)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-200 text-rose-900">
                  {noteCounts.vhhUids} Nick Via
                </span>
              </div>
              <p className="text-[11px] text-rose-700 mt-0.5">
                Danh sách các nick Via trong nhóm Facebook bị VHH hoặc đã báo lỗi ở Bảng 4. Bạn có thể sao chép nhanh UID hoặc bấm Đổi Via Nhóm.
              </p>
            </div>
          </div>
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyVhhUids}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title="Sao chép toàn bộ UID nick Via VHH đang lọc"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy {noteCounts.vhhUids} UID VHH</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedNoteFilter('ALL')}
              className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tắt Lọc VHH</span>
            </button>
          </div>
        </div>
      )}

      {selectedNoteFilter === 'Hạn Chế' && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <div className="font-black text-amber-950 flex items-center gap-1.5">
                <span>Đang Lọc: {filteredRecords.length} Dòng Via Bị Hạn Chế</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-200 text-amber-900">
                  {noteCounts.hanCheUids} Nick Via
                </span>
              </div>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Danh sách các nick Via trong nhóm Facebook bị Facebook hạn chế tính năng. Bạn có thể sao chép UID hoặc tiến hành thay thế nick.
              </p>
            </div>
          </div>
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyHanCheUids}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title="Sao chép toàn bộ UID nick Via Hạn Chế đang lọc"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy {noteCounts.hanCheUids} UID Hạn Chế</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedNoteFilter('ALL')}
              className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tắt Lọc Hạn Chế</span>
            </button>
          </div>
        </div>
      )}

      {/* 🌟 THANH THAO TÁC KHI ĐÃ CHỌN DÒNG */}
      {selectedIds.size > 0 && (
        <div className="bg-gradient-to-r from-red-900 via-rose-900 to-slate-900 text-white px-4 py-3 rounded-2xl shadow-lg border border-red-700 flex flex-wrap items-center justify-between gap-3 animate-slide-down">
          <div className="flex items-center space-x-3">
            <span className="w-6 h-6 rounded-full bg-red-500/30 flex items-center justify-center font-bold text-xs text-red-300">
              {selectedIds.size}
            </span>
            <span className="text-xs font-bold">
              Đã chọn <span className="text-red-300">{selectedIds.size}</span> / {filteredRecords.length} dòng Nick Via
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Update Via Button for Batch Selection */}
            <button
              type="button"
              onClick={() => {
                setViaUpdateTarget({
                  type: 'bulk',
                  title: `Cập nhật / Đổi Via hàng loạt cho ${selectedIds.size} dòng Group đã chọn`,
                  count: selectedIds.size,
                  recordIds: Array.from(selectedIds),
                  currentUid: '',
                  currentViaName: '',
                });
                setNewViaUidInput('');
                setNewViaNameInput('');
                setNewViaJoinStatusInput('keep');
                setNewViaStaffInput('keep');
                setApplyToWholeGroupInViaModal(false);
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
              title="Cập nhật / Thay đổi UID và Tên Via cho tất cả các dòng đang chọn"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>🔄 Update Via ({selectedIds.size} dòng)</span>
            </button>

            {/* Batch assign Admin Join Report (Cho cả Admin & Nhân viên chọn) */}
            <div className="relative inline-flex items-center">
              <select
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    handleBatchUpdateAdminJoinReport(val === '__CLEAR__' ? '' : (val as GroupAdminJoinReport));
                    e.target.value = '';
                  }
                }}
                defaultValue=""
                className="px-2.5 py-1.5 bg-indigo-950/90 hover:bg-indigo-900 border border-indigo-400/60 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs"
                title="Cập nhật hàng loạt cột Admin Báo (Đã Duyệt / Chưa Jont / Không tìm thấy)"
              >
                <option value="" disabled>📢 Admin Báo ({selectedIds.size})</option>
                <option value="Đã Duyệt">✅ Đã Duyệt</option>
                <option value="Chưa Jont">⚠️ Chưa Jont</option>
                <option value="Không tìm thấy">❌ Không tìm thấy</option>
                <option value="__CLEAR__">⚪ Xóa báo cáo</option>
              </select>
            </div>

            {/* Batch assign interaction status */}
            <div className="relative inline-flex items-center">
              <select
                onChange={(e) => {
                  if (e.target.value) {
                    handleBatchUpdateInteractionStatus(e.target.value as any);
                    e.target.value = '';
                  }
                }}
                defaultValue=""
                className="px-2.5 py-1.5 bg-rose-950/80 hover:bg-rose-900 border border-rose-500/50 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs"
                title="Gán ghi chú & mức tương tác cho các dòng đã chọn (tự động nhảy ngày TT hôm nay)"
              >
                <option value="" disabled>⚡ Gán Tương Tác ({selectedIds.size})</option>
                <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                <option value="Có tương tác">🟢 Có tương tác</option>
                <option value="Tương tác ổn">🟢 Tương tác ổn</option>
                <option value="Tương tác vừa">🟡 Tương tác vừa</option>
                <option value="Không có tương tác">🔴 Không có tương tác</option>
              </select>
            </div>

            {/* Admin: Ghi chú chung hàng loạt cho các nhóm đang chọn */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const selectedRows = scopedRecords.filter((r) => selectedIds.has(r.id));
                  setBulkGroupNoteInput(resolveGroupSharedNote(selectedRows));
                  setBulkGroupNoteModalOpen(true);
                }}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-extrabold shadow-2xs transition-colors cursor-pointer"
                title="Admin: Nhập hoặc sửa Ghi Chú Chung cho toàn bộ các nhóm đang chọn"
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>📝 Ghi Chú Chung Nhóm</span>
              </button>
            )}

            {/* Copy selected UIDs */}
            <button
              type="button"
              onClick={handleCopySelectedUids}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>📋 Copy {selectedIds.size} UID Đã Chọn</span>
            </button>

            {/* Copy All UIDs */}
            <button
              type="button"
              onClick={handleCopyAllUids}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Tất Cả ({filteredRecords.length})</span>
            </button>

            {/* Delete selected */}
            <button
              type="button"
              onClick={handleRequestDeleteSelected}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-red-800 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isAdmin ? `Admin Xóa Đã Chọn (${selectedIds.size})` : `Xóa Đã Chọn (${selectedIds.size})`}</span>
            </button>

            {/* Deselect */}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white rounded-xl transition-colors cursor-pointer"
            >
              Bỏ Chọn
            </button>
          </div>
        </div>
      )}

      {/* Main Table Content */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-700">Bảng Quản Lý Group Hiện Đang Trống</p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {searchQuery || selectedStaffFilter !== 'ALL'
                  ? 'Không tìm thấy kết quả phù hợp với bộ lọc hiện tại'
                  : 'Bảng đã được xóa trắng sẵn sàng để bạn tự nhập hoặc xóa dữ liệu. Mọi thay đổi đều được lưu trực tiếp vào cơ sở dữ liệu Cloud Firestore.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={onOpenBulkImportModal}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Import Hàng Loạt Từ Excel / Text</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAddModal()}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Thêm Dòng Group Mới</span>
              </button>
            </div>
          </div>
        ) : viewMode === 'grouped' ? (
          /* GROUPED VIEW */
          <div className="divide-y divide-slate-200">
            {groupedData.map((group, groupIdx) => {
              const groupUids = group.rows.map((r) => r.uid).filter(Boolean);
              const allRowsInGroupSelected = group.rows.every((r) => selectedIds.has(r.id));
              const someRowsInGroupSelected =
                group.rows.some((r) => selectedIds.has(r.id)) && !allRowsInGroupSelected;
              const groupInteraction = group.rows.find((r) => r.interactionStatus)?.interactionStatus || '';
              const groupInteractionDate = group.rows.find((r) => r.interactionDate)?.interactionDate || '';

              const groupOrderKey = group.orderKey;
              const isDraggingThisGroup = draggingGroupKey === groupOrderKey;
              const isDropBefore =
                dropTarget?.groupKey === groupOrderKey &&
                dropTarget.position === 'before' &&
                draggingGroupKey !== groupOrderKey;
              const isDropAfter =
                dropTarget?.groupKey === groupOrderKey &&
                dropTarget.position === 'after' &&
                draggingGroupKey !== groupOrderKey;

              return (
                <div
                  key={group.orderKey || group.groupId || groupIdx}
                  data-testid="group-card"
                  data-group-key={groupOrderKey}
                  data-group-name={group.groupName}
                  onDragOver={(e) => {
                    if (!canAdminReorderGroups || !draggingGroupKey || draggingGroupKey === groupOrderKey) {
                      return;
                    }
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const position: 'before' | 'after' =
                      e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                    setDropTarget((prev) =>
                      prev && prev.groupKey === groupOrderKey && prev.position === position
                        ? prev
                        : { groupKey: groupOrderKey, position }
                    );
                  }}
                  onDragLeave={(e) => {
                    if (!canAdminReorderGroups) return;
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropTarget((prev) =>
                        prev && prev.groupKey === groupOrderKey ? null : prev
                      );
                    }
                  }}
                  onDrop={(e) => {
                    if (!canAdminReorderGroups) return;
                    e.preventDefault();
                    const draggedKey =
                      draggingGroupKey || e.dataTransfer.getData('text/plain') || '';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const position: 'before' | 'after' =
                      dropTarget?.groupKey === groupOrderKey
                        ? dropTarget.position
                        : e.clientY < rect.top + rect.height / 2
                        ? 'before'
                        : 'after';
                    setDraggingGroupKey(null);
                    setDropTarget(null);
                    if (!draggedKey || draggedKey === groupOrderKey) return;
                    const nextOrder = reorderGroupDisplayOrder({
                      allGroups: allKnownGroups,
                      currentOrder: groupDisplayOrder,
                      draggedKey,
                      targetKey: groupOrderKey,
                      position,
                    });
                    const draggedGroup = allKnownGroups.find(
                      (g) => normalizeGroupOrderKey(g) === draggedKey
                    );
                    void handleCommitGroupOrder(
                      nextOrder,
                      draggedGroup
                        ? `✅ Đã chuyển nhóm "${draggedGroup.groupName}" sang vị trí mới!`
                        : '✅ Đã lưu thứ tự nhóm mới!'
                    );
                  }}
                  className={`overflow-hidden relative transition-all ${
                    isDraggingThisGroup ? 'opacity-55 ring-2 ring-indigo-400/70 bg-indigo-50/20' : ''
                  } ${
                    isDropBefore ? 'border-t-4 border-t-indigo-600' : ''
                  } ${
                    isDropAfter ? 'border-b-4 border-b-indigo-600' : ''
                  }`}
                >
                  {isDropBefore && (
                    <div className="bg-indigo-600 text-white text-[10px] font-extrabold uppercase tracking-wider px-3 py-0.5 flex items-center justify-center">
                      Thả nhóm vào vị trí phía trên "{group.groupName}"
                    </div>
                  )}
                  {/* Group Header Banner with dynamic interaction tint */}
                  <div
                    draggable={canAdminReorderGroups}
                    onDragStart={(e) => {
                      if (!canAdminReorderGroups) return;
                      const targetEl = e.target as HTMLElement | null;
                      if (
                        targetEl?.closest(
                          'select, input, textarea, a, button:not([data-testid="group-drag-handle"])'
                        )
                      ) {
                        e.preventDefault();
                        return;
                      }
                      setDraggingGroupKey(groupOrderKey);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', groupOrderKey);
                    }}
                    onDragEnd={() => {
                      setDraggingGroupKey(null);
                      setDropTarget(null);
                    }}
                    className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3 transition-colors ${
                      canAdminReorderGroups ? 'cursor-grab active:cursor-grabbing' : ''
                    } ${
                      groupInteraction === 'Đang lên tương tác'
                        ? 'bg-gradient-to-r from-sky-50 via-cyan-50/70 to-slate-50 border-sky-200'
                        : groupInteraction === 'Có tương tác' || groupInteraction === 'Tương tác ổn'
                        ? 'bg-gradient-to-r from-emerald-50 via-teal-50/70 to-slate-50 border-emerald-200'
                        : groupInteraction === 'Tương tác vừa'
                        ? 'bg-gradient-to-r from-amber-50 via-yellow-50/70 to-slate-50 border-amber-200'
                        : groupInteraction === 'Không có tương tác'
                        ? 'bg-gradient-to-r from-rose-50 via-red-50/70 to-slate-50 border-rose-200'
                        : 'bg-gradient-to-r from-red-50 via-rose-50/60 to-slate-50 border-red-100/70'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5">
                      {/* Admin Drag Handle + Quick Up/Down Controls */}
                      {canAdminReorderGroups && (
                        <div className="inline-flex items-center space-x-1 shrink-0">
                          <button
                            type="button"
                            data-testid="group-drag-handle"
                            aria-label={`Kéo thả sắp xếp nhóm ${group.groupName}`}
                            title="Giữ và kéo thả để đổi vị trí nhóm này"
                            className="inline-flex items-center space-x-0.5 px-1.5 py-1 rounded-lg bg-white/90 hover:bg-indigo-50 text-slate-500 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-grab active:cursor-grabbing transition-colors"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                            <span className="text-[10px] font-black tabular-nums">
                              #{groupIdx + 1}
                            </span>
                          </button>
                          <div className="flex flex-col -space-y-0.5">
                            <button
                              type="button"
                              data-testid="group-move-up"
                              disabled={groupIdx === 0 || isSavingGroupOrder}
                              onClick={() =>
                                handleMoveGroupStep(groupOrderKey, group.groupName, 'up')
                              }
                              title="Đẩy nhóm này lên trên"
                              className="p-0.5 rounded bg-white/80 hover:bg-indigo-100 text-slate-500 hover:text-indigo-700 border border-slate-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            >
                              <ChevronUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              data-testid="group-move-down"
                              disabled={
                                groupIdx === groupedData.length - 1 || isSavingGroupOrder
                              }
                              onClick={() =>
                                handleMoveGroupStep(groupOrderKey, group.groupName, 'down')
                              }
                              title="Đẩy nhóm này xuống dưới"
                              className="p-0.5 rounded bg-white/80 hover:bg-indigo-100 text-slate-500 hover:text-indigo-700 border border-slate-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            >
                              <ChevronDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Checkbox select all in group */}
                      <input
                        type="checkbox"
                        checked={allRowsInGroupSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someRowsInGroupSelected;
                        }}
                        onChange={() => handleSelectGroupRows(group.rows)}
                        className="w-4 h-4 rounded-sm text-red-600 focus:ring-red-500 cursor-pointer"
                        title="Chọn tất cả nick trong nhóm này"
                      />

                      {/* Group Name & Link */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center space-x-1.5">
                          <span className="text-sm font-black text-red-600 uppercase tracking-tight">
                            {group.groupName}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => openGroupInfoEditModal(group)}
                              className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold transition-colors cursor-pointer shadow-2xs"
                              title="Admin: Đổi Tên Nhóm & Link Nhóm khác cho toàn bộ nhóm này"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                              <span>Sửa tên/link</span>
                            </button>
                          )}
                        </div>

                        {/* Ô chọn ghi chú & màu mức độ tương tác cho cả nhóm */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={groupInteraction}
                            onChange={(e) =>
                              handleUpdateGroupInteractionStatus(
                                group.groupId,
                                group.rows,
                                e.target.value as any
                              )
                            }
                            className={`text-[11px] font-black rounded-lg px-2.5 py-1 border transition-all cursor-pointer shadow-2xs ${
                              groupInteraction === 'Đang lên tương tác'
                                ? 'bg-sky-100 text-sky-900 border-sky-400 hover:bg-sky-200 ring-2 ring-sky-500/20'
                                : groupInteraction === 'Có tương tác' || groupInteraction === 'Tương tác ổn'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200 ring-2 ring-emerald-500/20'
                                : groupInteraction === 'Tương tác vừa'
                                ? 'bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200 ring-2 ring-amber-500/20'
                                : groupInteraction === 'Không có tương tác'
                                ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200 ring-2 ring-rose-500/20'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                            title="Chọn ghi chú tương tác cho nhóm này (Tự động nhảy ngày chọn có tương tác)"
                          >
                            <option value="">⚪ Chọn Màu Tương Tác</option>
                            <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                            <option value="Có tương tác">🟢 Có tương tác</option>
                            <option value="Tương tác ổn">🟢 Tương tác ổn (Xanh)</option>
                            <option value="Tương tác vừa">🟡 Tương tác vừa (Vàng)</option>
                            <option value="Không có tương tác">🔴 Không có tương tác (Đỏ)</option>
                          </select>

                          {/* Nút chọn nhanh: Đang lên tương tác & Có tương tác ngay trên thanh nhóm */}
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateGroupInteractionStatus(
                                group.groupId,
                                group.rows,
                                groupInteraction === 'Đang lên tương tác' ? '' : 'Đang lên tương tác'
                              )
                            }
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center space-x-1 shadow-2xs ${
                              groupInteraction === 'Đang lên tương tác'
                                ? 'bg-sky-600 text-white border-sky-700 ring-2 ring-sky-400/40'
                                : 'bg-white hover:bg-sky-50 text-sky-700 border-sky-300'
                            }`}
                            title="Nhấp để đánh dấu nhóm Đang lên tương tác & tự nhảy ngày hôm nay"
                          >
                            <span>🔥 Đang lên TT</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateGroupInteractionStatus(
                                group.groupId,
                                group.rows,
                                groupInteraction === 'Có tương tác' ? '' : 'Có tương tác'
                              )
                            }
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center space-x-1 shadow-2xs ${
                              groupInteraction === 'Có tương tác'
                                ? 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-400/40'
                                : 'bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300'
                            }`}
                            title="Nhấp để nhân viên chọn ghi chú Có tương tác & tự nhảy ngày hôm nay"
                          >
                            <span>🟢 Có tương tác</span>
                          </button>

                          {/* Ô nhảy ngày chọn có tương tác của Nhóm */}
                          <div
                            className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold shadow-2xs ${
                              groupInteractionDate
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : 'bg-white text-slate-500 border-slate-200'
                            }`}
                            title="Ngày chọn có tương tác của nhóm (Tự động nhảy theo ngày hiện tại khi chọn tương tác, hoặc nhấp đúp để lấy ngày hôm nay)"
                          >
                            <Clock className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span className="text-[10px] text-slate-500">Ngày TT:</span>
                            <input
                              type="text"
                              value={groupInteractionDate}
                              onChange={(e) =>
                                handleUpdateGroupInteractionDate(
                                  group.groupId,
                                  group.rows,
                                  e.target.value
                                )
                              }
                              onDoubleClick={() =>
                                handleUpdateGroupInteractionDate(
                                  group.groupId,
                                  group.rows,
                                  getTodayShortDate()
                                )
                              }
                              placeholder="--/--"
                              className="w-11 text-center bg-transparent focus:bg-white rounded px-0.5 font-black text-emerald-800 focus:outline-hidden text-[11px]"
                            />
                          </div>
                        </div>

                        {group.groupLink ? (
                          <div className="inline-flex items-center space-x-1">
                            <a
                              href={group.groupLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold transition-colors border border-blue-200"
                              title="Mở link nhóm Facebook trên tab mới"
                            >
                              <LinkIcon className="w-3 h-3" />
                              <span className="max-w-[200px] truncate">{group.groupLink}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => openGroupInfoEditModal(group)}
                                className="p-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors cursor-pointer"
                                title="Đổi Link Nhóm & Tên Nhóm"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          isAdmin && (
                            <button
                              type="button"
                              onClick={() => openGroupInfoEditModal(group)}
                              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold border border-blue-200 border-dashed transition-colors cursor-pointer"
                              title="Thêm hoặc đổi Link Nhóm Facebook"
                            >
                              <LinkIcon className="w-3 h-3" />
                              <span>+ Thêm Link Nhóm</span>
                            </button>
                          )
                        )}

                        <span className="text-[11px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200 shadow-2xs">
                          {groupUids.length > 0 ? `${groupUids.length} Nick Via` : 'Chờ NV thêm Via'}
                        </span>

                        {/* Staff display / change on group card header */}
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setStaffChangeTarget({
                                type: 'group',
                                title: `Đổi NV chăm sóc nhóm "${group.groupName}"`,
                                groupName: group.groupName,
                                count: group.rows.length,
                                recordIds: group.rows.map((r) => r.id),
                                currentStaff: group.staffName || '',
                              });
                              setTargetStaffInput(group.staffName || currentUser.name || '');
                            }}
                            className="inline-flex items-center space-x-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2.5 py-0.5 rounded-full border border-blue-200 hover:border-blue-300 transition-all cursor-pointer shadow-2xs group"
                            title="Nhấp để đổi nhân viên chăm sóc cho TOÀN BỘ nhóm này"
                          >
                            <UserCheck className="w-3 h-3 text-blue-600 group-hover:scale-110 transition-transform" />
                            <span>NV: <b>{group.staffName || 'Chưa gán'}</b></span>
                            <ChevronDown className="w-2.5 h-2.5 text-blue-500 opacity-60 group-hover:opacity-100" />
                          </button>
                        ) : (
                          <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                            <UserCheck className="w-3 h-3 text-blue-600" />
                            <span>NV: <b>{group.staffName || currentUser.name}</b></span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Group actions */}
                    <div className="flex items-center space-x-2 shrink-0">
                      {/* Copy all UIDs of this group */}
                      <button
                        type="button"
                        onClick={() => handleCopyGroupUids(group.rows, group.groupName)}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-bold bg-white hover:bg-slate-100 text-indigo-700 border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        title="Copy tất cả UID nick của riêng nhóm này"
                      >
                        {copiedKey === `copy-grp-${group.groupName}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>Copy {groupUids.length} UID</span>
                      </button>

                      {/* Add 1 via to this group */}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAddModal({
                            groupId: group.groupId,
                            groupName: group.groupName,
                            groupLink: group.groupLink,
                            staffName: group.staffName,
                            initialMode: 'single',
                          })
                        }
                        className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        title="Thêm 1 nick via vào nhóm này"
                      >
                        <Plus className="w-3.5 h-3.5 text-slate-500" />
                        <span>+ Thêm 1 Nick</span>
                      </button>

                      {/* Update / Đổi Via cho nhóm */}
                      <button
                        type="button"
                        onClick={() => {
                          setViaUpdateTarget({
                            type: 'group',
                            title: `Update / Đổi Nick Via cho nhóm "${group.groupName}"`,
                            groupName: group.groupName,
                            groupId: group.groupId,
                            count: group.rows.length,
                            recordIds: group.rows.map((r) => r.id),
                            currentUid: group.rows[0]?.uid || '',
                            currentViaName: group.rows[0]?.viaName || '',
                          });
                          setNewViaUidInput(group.rows[0]?.uid || '');
                          setNewViaNameInput(group.rows[0]?.viaName || '');
                          setNewViaJoinStatusInput('keep');
                          setNewViaStaffInput(group.staffName || 'keep');
                          setApplyToWholeGroupInViaModal(true);
                        }}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        title="Cập nhật hoặc đổi Via cho các dòng trong nhóm này"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Đổi Via Nhóm</span>
                      </button>

                      {/* Admin: Đổi Tên & Link Nhóm */}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => openGroupInfoEditModal(group)}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          title="Đổi Tên Nhóm và Link Nhóm Facebook cho toàn bộ nhóm này"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-amber-700" />
                          <span>Đổi Tên & Link Nhóm</span>
                        </button>
                      )}

                      {/* Batch add UIDs to this group */}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAddModal({
                            groupId: group.groupId,
                            groupName: group.groupName,
                            groupLink: group.groupLink,
                            staffName: group.staffName,
                            initialMode: 'batch',
                          })
                        }
                        className="inline-flex items-center space-x-1 px-3 py-1 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg shadow-2xs transition-colors cursor-pointer"
                        title="Nhập hàng loạt danh sách UID vào nhóm này"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>+ Nhập Hàng Loạt UID</span>
                      </button>

                      {/* Delete this group */}
                      <button
                        type="button"
                        onClick={() => handleRequestDeleteGroup(group.groupName, group.rows)}
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        title={`Xóa toàn bộ nhóm "${group.groupName}" (${group.rows.length} nick)`}
                      >
                        <Trash2 className="w-4 h-4 text-slate-400 hover:text-red-600" />
                      </button>
                    </div>
                  </div>

                  {/* Group Rows Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50/90 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px] tracking-wide whitespace-nowrap">
                          <th className="py-2 px-1.5 w-8 text-center">Chọn</th>
                          <th className="py-2 px-1.5 w-8 text-center">STT</th>
                          <th className="py-2 px-2 font-mono">UID FACEBOOK</th>
                          <th className="py-2 px-2">TÊN VIA</th>
                          <th className="py-2 px-1.5" title="Cột Nhân Viên báo trạng thái tham gia nhóm: Đã Jon / Jon chờ duyệt / Chưa">
                            NV BÁO
                          </th>
                          <th className="py-2 px-1.5" title="Cột Admin báo cho nhân viên biết: Đã Duyệt / Chưa Jont / Không tìm thấy">
                            ADMIN BÁO
                          </th>
                          <th className="py-2 px-1.5">TƯƠNG TÁC</th>
                          <th className="py-2 px-1 w-14 text-center" title="Cột nhảy ngày tự động khi nhân viên chọn có tương tác / đang lên tương tác">
                            NGÀY TT
                          </th>
                          <th className="py-2 px-1.5">GHI CHÚ</th>
                          <th
                            className="py-2 px-2 min-w-[168px] w-44 bg-amber-50/80 text-amber-900 border-x border-amber-200/80"
                            title="Cột ghi chú chung của Admin áp dụng cho toàn bộ nhóm (gộp ô cho tất cả nick trong nhóm)"
                          >
                            <div className="flex items-center space-x-1">
                              <StickyNote className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>GHI CHÚ CHUNG</span>
                            </div>
                          </th>
                          <th className="py-2 px-1.5 text-center">VIA CHÍNH</th>
                          <th className="py-2 px-1.5">NHÂN VIÊN</th>
                          <th className="py-2 px-1.5 text-center">THAO TÁC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.rows.map((row, rowIdx) => {
                          const isSelected = selectedIds.has(row.id);
                          const isHighlighted = row.isHighlighted;
                          const groupNoteKey =
                            getGroupMatchKey({ groupId: group.groupId, groupName: group.groupName }) ||
                            `grp-${groupIdx}`;
                          const savedGroupSharedNote = resolveGroupSharedNote(group.rows);
                          const hasDraftSharedNote = Object.prototype.hasOwnProperty.call(
                            groupSharedNoteDrafts,
                            groupNoteKey
                          );
                          const currentGroupSharedNote = hasDraftSharedNote
                            ? groupSharedNoteDrafts[groupNoteKey]
                            : savedGroupSharedNote;
                          const isGroupSharedNoteDirty =
                            sanitizeGroupSharedNote(currentGroupSharedNote) !==
                            sanitizeGroupSharedNote(savedGroupSharedNote);
                          const isSavingThisGroupNote = savingSharedNoteKey === groupNoteKey;

                          return (
                            <tr
                              key={row.id}
                              className={`transition-colors font-medium ${
                                isSelected
                                  ? 'bg-red-50/90'
                                  : isHighlighted
                                  ? 'bg-emerald-50/80 hover:bg-emerald-100/90 border-l-4 border-l-emerald-500'
                                  : 'bg-white hover:bg-slate-50/80'
                              }`}
                            >
                              {/* Checkbox */}
                              <td className="py-2 px-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSelectRow(row.id)}
                                  className="w-4 h-4 rounded-sm text-red-600 focus:ring-red-500 cursor-pointer"
                                />
                              </td>

                              {/* STT */}
                              <td className="py-2 px-1.5 text-center text-slate-500 font-bold">
                                {rowIdx + 1}
                              </td>

                              {/* UID Facebook */}
                              <td className="py-2 px-2 whitespace-nowrap">
                                {row.uid?.trim() ? (
                                  <div className="flex items-center space-x-1">
                                    <span
                                      onClick={() => handleCopyText(row.uid, `uid-${row.id}`, row.uid)}
                                      className="font-mono font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer hover:underline text-[11px]"
                                      title="Nhấp để copy UID"
                                    >
                                      {row.uid}
                                    </span>

                                    <button
                                      type="button"
                                      onClick={() => handleCopyText(row.uid, `uid-${row.id}`, row.uid)}
                                      className={`p-0.5 rounded-md transition-colors cursor-pointer ${
                                        copiedKey === `uid-${row.id}`
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                                      }`}
                                      title="Copy UID nick"
                                    >
                                      {copiedKey === `uid-${row.id}` ? (
                                        <Check className="w-3 h-3" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setViaUpdateTarget({
                                        type: 'single',
                                        title: `Thêm Nick Via Jon vào nhóm "${row.groupName}"`,
                                        groupName: row.groupName,
                                        groupId: row.groupId,
                                        count: 1,
                                        recordIds: [row.id],
                                        currentUid: '',
                                        currentViaName: row.viaName || '',
                                      });
                                      setNewViaUidInput('');
                                      loadExistingViaCredsForUpdate('');
                                      setNewViaNameInput(row.viaName || '');
                                      setNewViaJoinStatusInput('Đã Jon');
                                      setNewViaStaffInput(row.staffName || 'keep');
                                      setApplyToWholeGroupInViaModal(false);
                                    }}
                                    className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 border-dashed transition-colors cursor-pointer"
                                    title="Nhấp để nhân viên điền UID Via đã Jon vào nhóm này"
                                  >
                                    <Plus className="w-3 h-3 text-amber-600" />
                                    <span>+ Thêm Via</span>
                                  </button>
                                )}
                              </td>

                              {/* Tên Via (Cột C) */}
                              <td className="py-2 px-2 max-w-[130px]">
                                {row.viaName?.trim() || row.uid?.trim() ? (
                                  <div className="flex items-center space-x-1">
                                    <span
                                      onClick={() =>
                                        handleCopyText(
                                          row.viaName || `Via ${row.uid.slice(-4)}`,
                                          `via-${row.id}`,
                                          row.viaName || `Via ${row.uid.slice(-4)}`
                                        )
                                      }
                                      className="font-bold text-slate-800 hover:text-indigo-900 cursor-pointer hover:underline text-[11px] truncate"
                                      title={`Nhấp để copy Tên Via: ${row.viaName || `Via ${row.uid.slice(-4)}`}`}
                                    >
                                      {row.viaName || `Via ${row.uid.slice(-4)}`}
                                    </span>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(
                                          row.viaName || `Via ${row.uid.slice(-4)}`,
                                          `via-${row.id}`,
                                          row.viaName || `Via ${row.uid.slice(-4)}`
                                        )
                                      }
                                      className={`p-0.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                                        copiedKey === `via-${row.id}`
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                                      }`}
                                      title="Copy Tên Via"
                                    >
                                      {copiedKey === `via-${row.id}` ? (
                                        <Check className="w-3 h-3" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic text-[11px]">
                                    Chờ Jon Via...
                                  </span>
                                )}
                              </td>

                              {/* Cột Trạng Thái: Đã Jon, Jon chờ duyệt, Chưa */}
                              <td className="py-2 px-1.5">
                                <div className="relative inline-flex items-center">
                                  <select
                                    value={row.joinStatus || 'Chưa'}
                                    onChange={(e) =>
                                      handleUpdateJoinStatus(row.id, e.target.value as GroupJoinStatus)
                                    }
                                    className={`text-[11px] font-bold rounded-lg px-1.5 py-1 max-w-[104px] border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                                      row.joinStatus === 'Đã Jon'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                        : row.joinStatus === 'Jon chờ duyệt'
                                        ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                        : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                                    }`}
                                    title="Nhấp để đổi trạng thái tham gia: Đã Jon / Jon chờ duyệt / Chưa"
                                  >
                                    <option value="Đã Jon">✅ Đã Jon</option>
                                    <option value="Jon chờ duyệt">⏳ Jon chờ duyệt</option>
                                    <option value="Chưa">✕ Chưa</option>
                                  </select>
                                </div>
                              </td>

                              {/* Cột ADMIN BÁO (Ngay sau cột Trạng Thái): Cho phép cả Nhân viên và Admin chọn Đã Duyệt, Chưa Jont, Không tìm thấy */}
                              <td className="py-2 px-1.5">
                                <div className="relative inline-flex items-center">
                                  <select
                                    value={row.adminJoinReport || ''}
                                    onChange={(e) =>
                                      handleUpdateAdminJoinReport(
                                        row.id,
                                        e.target.value as GroupAdminJoinReport
                                      )
                                    }
                                    className={`text-[11px] font-extrabold rounded-lg px-1.5 py-1 max-w-[108px] border transition-all cursor-pointer focus:ring-2 focus:ring-indigo-500 shadow-2xs ${
                                      row.adminJoinReport === 'Đã Duyệt'
                                        ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200 ring-1 ring-emerald-400/50'
                                        : row.adminJoinReport === 'Chưa Jont'
                                        ? 'bg-amber-100 text-amber-950 border-amber-400 hover:bg-amber-200 ring-1 ring-amber-400/50'
                                        : row.adminJoinReport === 'Không tìm thấy'
                                        ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200 ring-1 ring-rose-400/50'
                                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 font-semibold'
                                    }`}
                                    title="Chọn trạng thái báo cáo: Đã Duyệt / Chưa Jont / Không tìm thấy (Cả Nhân viên và Admin đều có thể chọn)"
                                  >
                                    <option value="">- Admin báo -</option>
                                    <option value="Đã Duyệt">✅ Đã Duyệt</option>
                                    <option value="Chưa Jont">⚠️ Chưa Jont</option>
                                    <option value="Không tìm thấy">❌ Không tìm thấy</option>
                                  </select>
                                </div>
                              </td>

                              {/* Cột Tương Tác: Đang lên tương tác, Có tương tác, Tương tác ổn, Tương tác vừa, Không có tương tác */}
                              <td className="py-2 px-1.5">
                                <div className="relative inline-flex items-center">
                                  <select
                                    value={row.interactionStatus || ''}
                                    onChange={(e) =>
                                      handleUpdateInteractionStatus(row.id, e.target.value as any)
                                    }
                                    className={`text-[11px] font-bold rounded-lg px-1.5 py-1 max-w-[120px] border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                                      row.interactionStatus === 'Đang lên tương tác'
                                        ? 'bg-sky-100 text-sky-900 border-sky-400 hover:bg-sky-200'
                                        : row.interactionStatus === 'Có tương tác' || row.interactionStatus === 'Tương tác ổn'
                                        ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                                        : row.interactionStatus === 'Tương tác vừa'
                                        ? 'bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200'
                                        : row.interactionStatus === 'Không có tương tác'
                                        ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200'
                                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                    }`}
                                    title="Chọn ghi chú tương tác (Cột NGÀY TT bên cạnh sẽ tự động nhảy sang ngày hôm nay)"
                                  >
                                    <option value="">- Chọn TT -</option>
                                    <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                                    <option value="Có tương tác">🟢 Có tương tác</option>
                                    <option value="Tương tác ổn">🟢 Tương tác ổn</option>
                                    <option value="Tương tác vừa">🟡 Tương tác vừa</option>
                                    <option value="Không có tương tác">🔴 Không có tương tác</option>
                                  </select>
                                </div>
                              </td>

                              {/* Cột NGÀY TT (Tự động nhảy ngày khi chọn có tương tác / đang lên tương tác) */}
                              <td className="py-2 px-1 text-center whitespace-nowrap">
                                <input
                                  type="text"
                                  value={row.interactionDate || ''}
                                  onChange={(e) =>
                                    handleUpdateInteractionDate(row.id, e.target.value)
                                  }
                                  onDoubleClick={() =>
                                    handleUpdateInteractionDate(row.id, getTodayShortDate())
                                  }
                                  placeholder="--/--"
                                  className={`w-12 text-center rounded-lg px-1 py-1 text-[11px] font-black border transition-all focus:outline-hidden focus:ring-2 focus:ring-emerald-500 ${
                                    row.interactionDate
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                      : 'bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-300'
                                  }`}
                                  title="Ngày chọn có tương tác (Tự động nhảy khi chọn tương tác, hoặc nhấp đúp để lấy ngày hôm nay)"
                                />
                              </td>

                              {/* Ghi chú: dropdown tương tác nhanh Đang lên tương tác, Có tương tác, VHH, 282, 956, 956 Code mail, 956 SDT, Hạn Chế */}
                              <td className="py-2 px-1.5">
                                <div className="relative inline-flex items-center">
                                  {(() => {
                                    const effNote = getEffectiveNote(row);
                                    return (
                                      <select
                                        value={effNote}
                                        onChange={(e) => handleQuickUpdateNote(row.id, e.target.value)}
                                        className={`text-[11px] font-bold rounded-lg px-1.5 py-1 max-w-[108px] border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                                          effNote === 'Đang lên tương tác'
                                            ? 'bg-sky-100 text-sky-900 border-sky-400 hover:bg-sky-200'
                                            : effNote === 'Có tương tác'
                                            ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                                            : effNote.toLowerCase().includes('vhh')
                                            ? 'bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-200'
                                            : effNote.includes('282')
                                            ? 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200'
                                            : effNote.toLowerCase().includes('code mail') || effNote.toLowerCase().includes('email code')
                                            ? 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300 hover:bg-fuchsia-200'
                                            : effNote.toLowerCase().includes('sdt') || effNote.toLowerCase().includes('sđt')
                                            ? 'bg-indigo-100 text-indigo-900 border-indigo-300 hover:bg-indigo-200'
                                            : effNote.includes('956')
                                            ? 'bg-purple-100 text-purple-800 border-purple-300 hover:bg-purple-200'
                                            : effNote.toLowerCase().includes('hạn chế')
                                            ? 'bg-yellow-100 text-yellow-800 border-yellow-300 hover:bg-yellow-200'
                                            : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                        }`}
                                        title="Nhấp để chọn ghi chú đang lên tương tác / có tương tác (tự nhảy ngày TT) hoặc báo lỗi Via"
                                      >
                                        <option value="">- Trống -</option>
                                        <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                                        <option value="Có tương tác">🟢 Có tương tác</option>
                                        <option value="VHH">🔴 VHH (Vô Hiệu Hóa)</option>
                                        <option value="282">🟠 282 (Checkpoint 282)</option>
                                        <option value="956">🟣 956 (Khóa Tím)</option>
                                        <option value="956 Code mail">✉️ 956 Code mail</option>
                                        <option value="956 SDT">📱 956 SDT</option>
                                        <option value="Hạn Chế">🟡 Hạn Chế / Spam</option>
                                        <option value="Live">🟢 Hoạt Động Tốt</option>
                                        {effNote && !['Đang lên tương tác', 'Có tương tác', 'VHH', '282', '956', '956 Code mail', '956 SDT', 'Hạn Chế', 'Live'].includes(effNote) && (
                                          <option value={effNote}>{effNote}</option>
                                        )}
                                      </select>
                                    );
                                  })()}
                                </div>
                              </td>

                              {/* Cột GHI CHÚ CHUNG NHÓM (Gộp 1 ô duy nhất cho cả nhóm - Admin ghi chú chung) */}
                              {rowIdx === 0 && (
                                <td
                                  rowSpan={group.rows.length}
                                  className={`py-2 px-2 align-top border-x border-amber-200/70 transition-colors ${
                                    savedGroupSharedNote
                                      ? 'bg-amber-50/75'
                                      : 'bg-amber-50/25'
                                  }`}
                                >
                                  {isAdmin ? (
                                    <div className="flex flex-col h-full gap-1 min-w-[160px]">
                                      <textarea
                                        data-testid="group-shared-note-input"
                                        aria-label={`Ghi chú chung nhóm ${group.groupName}`}
                                        value={currentGroupSharedNote}
                                        maxLength={MAX_GROUP_SHARED_NOTE_LENGTH}
                                        rows={Math.min(7, Math.max(2, group.rows.length * 2 - 1))}
                                        onChange={(e) =>
                                          setGroupSharedNoteDrafts((prev) => ({
                                            ...prev,
                                            [groupNoteKey]: e.target.value,
                                          }))
                                        }
                                        onBlur={() => {
                                          if (isGroupSharedNoteDirty) {
                                            handleSaveGroupSharedNote(
                                              {
                                                groupId: group.groupId,
                                                groupName: group.groupName,
                                                rowIds: group.rows.map((r) => r.id),
                                              },
                                              currentGroupSharedNote,
                                              groupNoteKey
                                            );
                                          }
                                        }}
                                        onKeyDown={(e) => {
                                          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                            e.preventDefault();
                                            handleSaveGroupSharedNote(
                                              {
                                                groupId: group.groupId,
                                                groupName: group.groupName,
                                                rowIds: group.rows.map((r) => r.id),
                                              },
                                              currentGroupSharedNote,
                                              groupNoteKey
                                            );
                                          }
                                        }}
                                        placeholder="Admin ghi chú chung cho cả nhóm..."
                                        className={`w-full rounded-lg px-2 py-1.5 text-[11px] leading-snug font-semibold resize-y border transition-all focus:outline-hidden focus:ring-2 focus:ring-amber-500 ${
                                          currentGroupSharedNote.trim()
                                            ? 'bg-white text-amber-950 border-amber-300 shadow-2xs'
                                            : 'bg-white/85 text-slate-700 border-slate-200 border-dashed hover:border-amber-300'
                                        }`}
                                      />
                                      <div className="flex items-center justify-between gap-1 text-[10px]">
                                        <span className="text-amber-800/80 font-bold">
                                          {isSavingThisGroupNote
                                            ? 'Đang lưu...'
                                            : `Chung ${group.rows.length} nick`}
                                        </span>
                                        <div className="flex items-center space-x-1">
                                          {isGroupSharedNoteDirty && (
                                            <button
                                              type="button"
                                              disabled={isSavingThisGroupNote}
                                              onMouseDown={(e) => e.preventDefault()}
                                              onClick={() =>
                                                handleSaveGroupSharedNote(
                                                  {
                                                    groupId: group.groupId,
                                                    groupName: group.groupName,
                                                    rowIds: group.rows.map((r) => r.id),
                                                  },
                                                  currentGroupSharedNote,
                                                  groupNoteKey
                                                )
                                              }
                                              className="px-2 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                                              title="Lưu ghi chú chung cho cả nhóm (hoặc Ctrl+Enter)"
                                            >
                                              Lưu
                                            </button>
                                          )}
                                          {savedGroupSharedNote && !isGroupSharedNoteDirty && (
                                            <button
                                              type="button"
                                              disabled={isSavingThisGroupNote}
                                              onClick={() =>
                                                handleSaveGroupSharedNote(
                                                  {
                                                    groupId: group.groupId,
                                                    groupName: group.groupName,
                                                    rowIds: group.rows.map((r) => r.id),
                                                  },
                                                  '',
                                                  groupNoteKey
                                                )
                                              }
                                              className="px-1.5 py-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 font-bold transition-colors cursor-pointer"
                                              title="Xóa ghi chú chung của nhóm này"
                                            >
                                              Xóa
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  ) : savedGroupSharedNote ? (
                                    <div
                                      data-testid="group-shared-note-readonly"
                                      className="rounded-lg bg-amber-100/70 border border-amber-300/80 px-2 py-1.5 text-[11px] leading-relaxed text-amber-950 font-semibold whitespace-pre-wrap break-words shadow-2xs"
                                    >
                                      <div className="flex items-center space-x-1 text-[10px] font-extrabold text-amber-800 uppercase mb-0.5">
                                        <StickyNote className="w-3 h-3 text-amber-600 shrink-0" />
                                        <span>Admin ghi chú</span>
                                      </div>
                                      <div>{savedGroupSharedNote}</div>
                                    </div>
                                  ) : (
                                    <div className="text-center text-[11px] text-slate-400 italic py-2">
                                      —
                                    </div>
                                  )}
                                </td>
                              )}

                              {/* Via Chính (Bôi xanh lá) */}
                              <td className="py-2 px-1.5 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHighlight(row)}
                                  className={`inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                    isHighlighted
                                      ? 'bg-emerald-200/90 text-emerald-900 border border-emerald-400 shadow-2xs'
                                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 border border-slate-200'
                                  }`}
                                  title="Nhấp để bật/tắt đánh dấu Via chính"
                                >
                                  {isHighlighted ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-700" />
                                      <span>Via Chính</span>
                                    </>
                                  ) : (
                                    <span>Thường</span>
                                  )}
                                </button>
                              </td>

                              {/* Nhân viên - Interactive Click to Change (Admin only) */}
                              <td className="py-2 px-1.5 whitespace-nowrap">
                                {isAdmin ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStaffChangeTarget({
                                        type: 'single',
                                        title: `Đổi NV chăm sóc UID ${row.uid || row.viaName}`,
                                        groupName: row.groupName,
                                        count: 1,
                                        recordIds: [row.id],
                                        currentStaff: row.staffName || '',
                                      });
                                      setTargetStaffInput(row.staffName || currentUser.name || '');
                                    }}
                                    className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 hover:border-blue-300 transition-all cursor-pointer group max-w-[138px]"
                                    title={`Nhấp để chọn / đổi nhân viên: ${row.staffName || 'Chưa gán'}`}
                                  >
                                    <UserCheck className="w-3 h-3 text-blue-500 shrink-0 group-hover:scale-110 transition-transform" />
                                    <span className="truncate">{row.staffName || 'Chưa gán'}</span>
                                    <ChevronDown className="w-3 h-3 text-blue-400 shrink-0 opacity-60 group-hover:opacity-100" />
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 max-w-[138px]">
                                    <UserCheck className="w-3 h-3 text-blue-500 shrink-0" />
                                    <span className="truncate">{row.staffName || currentUser.name}</span>
                                  </span>
                                )}
                              </td>

                              {/* Thao tác */}
                              <td className="py-2 px-1.5 text-center whitespace-nowrap">
                                <div className="flex items-center justify-center space-x-0.5">
                                  {/* Update Via button */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setViaUpdateTarget({
                                        type: 'single',
                                        title: `Update / Đổi Via cho nick "${row.viaName || row.uid}" (${row.groupName})`,
                                        groupName: row.groupName,
                                        groupId: row.groupId,
                                        count: 1,
                                        recordIds: [row.id],
                                        currentUid: row.uid || '',
                                        currentViaName: row.viaName || '',
                                      });
                                      setNewViaUidInput(row.uid || '');
                                      loadExistingViaCredsForUpdate(row.uid || '');
                                      setNewViaNameInput(row.viaName || '');
                                      setNewViaJoinStatusInput(row.joinStatus || 'Đã Jon');
                                      setNewViaStaffInput(row.staffName || 'keep');
                                      setApplyToWholeGroupInViaModal(false);
                                    }}
                                    className="p-1 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                                    title="Update / Đổi Nick Via cho dòng này"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
                                  </button>

                                  {/* Edit button */}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onEditRecord
                                        ? onEditRecord(row)
                                        : onOpenAddModal({
                                            groupId: row.groupId,
                                            groupName: row.groupName,
                                            groupLink: row.groupLink,
                                            staffName: row.staffName,
                                            initialMode: 'single',
                                          })
                                    }
                                    className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                                    title="Sửa thông tin dòng này (kèm nhân viên & ghi chú)"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Delete button */}
                                  <button
                                    type="button"
                                    onClick={() => handleRequestDeleteRow(row)}
                                    className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                                    title="Xóa dòng này"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* FLAT DETAILED TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 uppercase text-[11px] tracking-wider sticky top-0">
                <tr>
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isSomeSelected;
                      }}
                      onChange={handleToggleSelectAll}
                      className="w-4 h-4 rounded-sm text-red-600 focus:ring-red-500 cursor-pointer"
                      title="Chọn tất cả"
                    />
                  </th>
                  <th className="py-3 px-3 w-12 text-center">STT</th>
                  <th className="py-3 px-3 font-mono">UID FACEBOOK (Cột B)</th>
                  <th className="py-3 px-3">TÊN VIA (Cột C)</th>
                  <th className="py-3 px-3 w-32" title="Cột Nhân Viên báo trạng thái tham gia nhóm: Đã Jon / Jon chờ duyệt / Chưa">
                    NHÂN VIÊN BÁO
                  </th>
                  <th className="py-3 px-3 w-36" title="Cột Admin báo cho nhân viên biết: Đã Duyệt / Chưa Jont / Không tìm thấy">
                    ADMIN BÁO
                  </th>
                  <th className="py-3 px-3 w-40">TƯƠNG TÁC</th>
                  <th className="py-3 px-2 w-20 text-center" title="Cột nhảy ngày tự động khi chọn tương tác">
                    NGÀY TT
                  </th>
                  <th className="py-3 px-3">GROUP LINK (Cột D)</th>
                  <th className="py-3 px-3">NHÓM (Cột E)</th>
                  <th className="py-3 px-3">GHI CHÚ (Cột F)</th>
                  <th
                    className="py-3 px-3 min-w-[200px] bg-amber-50/80 text-amber-900 border-x border-amber-200/80"
                    title="Ghi chú chung của Admin áp dụng cho toàn bộ nhóm"
                  >
                    GHI CHÚ CHUNG NHÓM
                  </th>
                  <th className="py-3 px-3 w-28 text-center">VIA CHÍNH</th>
                  <th className="py-3 px-3">NHÂN VIÊN</th>
                  <th className="py-3 px-3 w-24 text-center">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {orderedFilteredRecords.map((r, idx) => {
                  const isSelected = selectedIds.has(r.id);
                  const isHighlighted = r.isHighlighted;

                  return (
                    <tr
                      key={r.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-red-50/90'
                          : isHighlighted
                          ? 'bg-emerald-50/80 hover:bg-emerald-100/90 border-l-4 border-l-emerald-500'
                          : 'bg-white hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectRow(r.id)}
                          className="w-4 h-4 rounded-sm text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                      </td>

                      <td className="py-2.5 px-3 text-center text-slate-500 font-bold">
                        {idx + 1}
                      </td>

                      <td className="py-2.5 px-3">
                        {r.uid?.trim() ? (
                          <div className="flex items-center space-x-1.5">
                            <span
                              onClick={() => handleCopyText(r.uid, `uid-${r.id}`, r.uid)}
                              className="font-mono font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer hover:underline text-xs"
                              title="Nhấp để copy UID"
                            >
                              {r.uid}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(r.uid, `uid-${r.id}`, r.uid)}
                              className={`p-1 rounded-md transition-colors cursor-pointer ${
                                copiedKey === `uid-${r.id}`
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {copiedKey === `uid-${r.id}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setViaUpdateTarget({
                                type: 'single',
                                title: `Thêm Nick Via Jon vào nhóm "${r.groupName}"`,
                                groupName: r.groupName,
                                groupId: r.groupId,
                                count: 1,
                                recordIds: [r.id],
                                currentUid: '',
                                currentViaName: r.viaName || '',
                              });
                              setNewViaUidInput('');
                              loadExistingViaCredsForUpdate('');
                              setNewViaNameInput(r.viaName || '');
                              setNewViaJoinStatusInput('Đã Jon');
                              setNewViaStaffInput(r.staffName || 'keep');
                              setApplyToWholeGroupInViaModal(false);
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 border-dashed transition-colors cursor-pointer"
                            title="Nhấp để nhân viên điền UID Via đã Jon vào nhóm này"
                          >
                            <Plus className="w-3 h-3 text-amber-600" />
                            <span>+ Bấm thêm Via Jon</span>
                          </button>
                        )}
                      </td>

                      {/* Tên Via (Cột C) */}
                      <td className="py-2.5 px-3">
                        {r.viaName?.trim() || r.uid?.trim() ? (
                          <div className="flex items-center space-x-1.5">
                            <span
                              onClick={() =>
                                handleCopyText(
                                  r.viaName || `Via ${r.uid.slice(-4)}`,
                                  `via-${r.id}`,
                                  r.viaName || `Via ${r.uid.slice(-4)}`
                                )
                              }
                              className="font-bold text-slate-800 hover:text-indigo-900 cursor-pointer hover:underline text-xs"
                              title="Nhấp để copy Tên Via"
                            >
                              {r.viaName || `Via ${r.uid.slice(-4)}`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  r.viaName || `Via ${r.uid.slice(-4)}`,
                                  `via-${r.id}`,
                                  r.viaName || `Via ${r.uid.slice(-4)}`
                                )
                              }
                              className={`p-1 rounded-md transition-colors cursor-pointer ${
                                copiedKey === `via-${r.id}`
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                              }`}
                              title="Copy Tên Via"
                            >
                              {copiedKey === `via-${r.id}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">
                            Chờ nhân viên Jon thêm Via...
                          </span>
                        )}
                      </td>

                      {/* Trạng Thái trong Flat View */}
                      <td className="py-2.5 px-3">
                        <div className="relative inline-flex items-center">
                          <select
                            value={r.joinStatus || 'Chưa'}
                            onChange={(e) =>
                              handleUpdateJoinStatus(r.id, e.target.value as GroupJoinStatus)
                            }
                            className={`text-[11px] font-bold rounded-lg px-2.5 py-1 border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                              r.joinStatus === 'Đã Jon'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                : r.joinStatus === 'Jon chờ duyệt'
                                ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                            }`}
                            title="Nhấp để đổi trạng thái tham gia: Đã Jon / Jon chờ duyệt / Chưa"
                          >
                            <option value="Đã Jon">✅ Đã Jon</option>
                            <option value="Jon chờ duyệt">⏳ Jon chờ duyệt</option>
                            <option value="Chưa">✕ Chưa</option>
                          </select>
                        </div>
                      </td>

                      {/* Cột ADMIN BÁO trong Flat View (Ngay sau cột Trạng Thái): Cho phép cả Nhân viên và Admin chọn Đã Duyệt, Chưa Jont, Không tìm thấy */}
                      <td className="py-2.5 px-3">
                        <div className="relative inline-flex items-center">
                          <select
                            value={r.adminJoinReport || ''}
                            onChange={(e) =>
                              handleUpdateAdminJoinReport(
                                r.id,
                                e.target.value as GroupAdminJoinReport
                              )
                            }
                            className={`text-[11px] font-extrabold rounded-lg px-2.5 py-1 border transition-all cursor-pointer focus:ring-2 focus:ring-indigo-500 shadow-2xs ${
                              r.adminJoinReport === 'Đã Duyệt'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200 ring-1 ring-emerald-400/50'
                                : r.adminJoinReport === 'Chưa Jont'
                                ? 'bg-amber-100 text-amber-950 border-amber-400 hover:bg-amber-200 ring-1 ring-amber-400/50'
                                : r.adminJoinReport === 'Không tìm thấy'
                                ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200 ring-1 ring-rose-400/50'
                                : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 font-semibold'
                            }`}
                            title="Chọn trạng thái báo cáo: Đã Duyệt / Chưa Jont / Không tìm thấy (Cả Nhân viên và Admin đều có thể chọn)"
                          >
                            <option value="">- Admin báo -</option>
                            <option value="Đã Duyệt">✅ Đã Duyệt</option>
                            <option value="Chưa Jont">⚠️ Chưa Jont</option>
                            <option value="Không tìm thấy">❌ Không tìm thấy</option>
                          </select>
                        </div>
                      </td>

                      {/* Cột Tương Tác trong Flat View */}
                      <td className="py-2.5 px-3">
                        <div className="relative inline-flex items-center">
                          <select
                            value={r.interactionStatus || ''}
                            onChange={(e) =>
                              handleUpdateInteractionStatus(r.id, e.target.value as any)
                            }
                            className={`text-[11px] font-bold rounded-lg px-2 py-1 border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                              r.interactionStatus === 'Đang lên tương tác'
                                ? 'bg-sky-100 text-sky-900 border-sky-400 hover:bg-sky-200'
                                : r.interactionStatus === 'Có tương tác' || r.interactionStatus === 'Tương tác ổn'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                                : r.interactionStatus === 'Tương tác vừa'
                                ? 'bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200'
                                : r.interactionStatus === 'Không có tương tác'
                                ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200'
                                : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                            }`}
                            title="Chọn ghi chú tương tác (Cột NGÀY TT bên cạnh sẽ tự động nhảy sang ngày hôm nay)"
                          >
                            <option value="">- Chọn TT -</option>
                            <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                            <option value="Có tương tác">🟢 Có tương tác</option>
                            <option value="Tương tác ổn">🟢 Tương tác ổn</option>
                            <option value="Tương tác vừa">🟡 Tương tác vừa</option>
                            <option value="Không có tương tác">🔴 Không có tương tác</option>
                          </select>
                        </div>
                      </td>

                      {/* Cột NGÀY TT trong Flat View */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        <input
                          type="text"
                          value={r.interactionDate || ''}
                          onChange={(e) =>
                            handleUpdateInteractionDate(r.id, e.target.value)
                          }
                          onDoubleClick={() =>
                            handleUpdateInteractionDate(r.id, getTodayShortDate())
                          }
                          placeholder="--/--"
                          className={`w-14 text-center rounded-lg px-1.5 py-1 text-[11px] font-black border transition-all focus:outline-hidden focus:ring-2 focus:ring-emerald-500 ${
                            r.interactionDate
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                              : 'bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-300'
                          }`}
                          title="Ngày chọn có tương tác (Tự động nhảy khi chọn tương tác, hoặc nhấp đúp để lấy ngày hôm nay)"
                        />
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center space-x-1.5">
                          {r.groupLink ? (
                            <a
                              href={r.groupLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center space-x-1 text-blue-600 hover:underline text-xs max-w-[200px] truncate"
                            >
                              <LinkIcon className="w-3 h-3 shrink-0" />
                              <span className="truncate">{r.groupLink}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                openGroupInfoEditModal(
                                  {
                                    groupId: r.groupId,
                                    groupName: r.groupName,
                                    groupLink: r.groupLink,
                                  },
                                  r.id
                                )
                              }
                              className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                              title="Admin: Đổi Tên Nhóm & Link Nhóm"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center space-x-1.5">
                          <span className="font-bold text-red-600">{r.groupName}</span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                openGroupInfoEditModal(
                                  {
                                    groupId: r.groupId,
                                    groupName: r.groupName,
                                    groupLink: r.groupLink,
                                  },
                                  r.id
                                )
                              }
                              className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                              title="Admin: Đổi Tên Nhóm & Link Nhóm"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          )}
                          {r.interactionStatus === 'Đang lên tương tác' && (
                            <span className="inline-block w-2 h-2 rounded-full bg-sky-500 shrink-0 animate-pulse" title="Đang lên tương tác" />
                          )}
                          {(r.interactionStatus === 'Có tương tác' || r.interactionStatus === 'Tương tác ổn') && (
                            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" title={r.interactionStatus} />
                          )}
                          {r.interactionStatus === 'Tương tác vừa' && (
                            <span className="inline-block w-2 h-2 rounded-full bg-amber-500 shrink-0" title="Tương tác vừa (Vàng)" />
                          )}
                          {r.interactionStatus === 'Không có tương tác' && (
                            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 shrink-0" title="Không có tương tác (Đỏ)" />
                          )}
                        </div>
                      </td>

                      {/* Ghi chú trong chế độ Flat View */}
                      <td className="py-2.5 px-3">
                        <div className="relative inline-flex items-center">
                          {(() => {
                            const effNote = getEffectiveNote(r);
                            return (
                              <select
                                value={effNote}
                                onChange={(e) => handleQuickUpdateNote(r.id, e.target.value)}
                                className={`text-[11px] font-bold rounded-lg px-2 py-1 border transition-all cursor-pointer focus:ring-2 focus:ring-red-500 shadow-2xs ${
                                  effNote === 'Đang lên tương tác'
                                    ? 'bg-sky-100 text-sky-900 border-sky-400 hover:bg-sky-200'
                                    : effNote === 'Có tương tác'
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                                    : effNote.toLowerCase().includes('vhh')
                                    ? 'bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-200'
                                    : effNote.includes('282')
                                    ? 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200'
                                    : effNote.toLowerCase().includes('code mail') || effNote.toLowerCase().includes('email code')
                                    ? 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300 hover:bg-fuchsia-200'
                                    : effNote.toLowerCase().includes('sdt') || effNote.toLowerCase().includes('sđt')
                                    ? 'bg-indigo-100 text-indigo-900 border-indigo-300 hover:bg-indigo-200'
                                    : effNote.includes('956')
                                    ? 'bg-purple-100 text-purple-800 border-purple-300 hover:bg-purple-200'
                                    : effNote.toLowerCase().includes('hạn chế')
                                    ? 'bg-yellow-100 text-yellow-800 border-yellow-300 hover:bg-yellow-200'
                                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                }`}
                                title="Nhấp để chọn ghi chú đang lên tương tác / có tương tác (tự nhảy ngày TT) hoặc báo lỗi Via"
                              >
                                <option value="">- Trống -</option>
                                <option value="Đang lên tương tác">🔥 Đang lên tương tác</option>
                                <option value="Có tương tác">🟢 Có tương tác</option>
                                <option value="VHH">🔴 VHH (Vô Hiệu Hóa)</option>
                                <option value="282">🟠 282 (Checkpoint 282)</option>
                                <option value="956">🟣 956 (Khóa Tím)</option>
                                <option value="956 Code mail">✉️ 956 Code mail</option>
                                <option value="956 SDT">📱 956 SDT</option>
                                <option value="Hạn Chế">🟡 Hạn Chế / Spam</option>
                                <option value="Live">🟢 Hoạt Động Tốt</option>
                                {effNote && !['Đang lên tương tác', 'Có tương tác', 'VHH', '282', '956', '956 Code mail', '956 SDT', 'Hạn Chế', 'Live'].includes(effNote) && (
                                  <option value={effNote}>{effNote}</option>
                                )}
                              </select>
                            );
                          })()}
                        </div>
                      </td>

                      {/* Ghi chú chung nhóm (Admin) trong Flat View */}
                      <td className="py-2 px-2.5 bg-amber-50/40 border-x border-amber-200/60 min-w-[190px]">
                        {(() => {
                          const flatGroupKey = getGroupMatchKey(r) || r.id;
                          const flatSavedNote = (r.groupSharedNote || '').trim();
                          const flatDraftVal = Object.prototype.hasOwnProperty.call(
                            groupSharedNoteDrafts,
                            flatGroupKey
                          )
                            ? groupSharedNoteDrafts[flatGroupKey]
                            : flatSavedNote;
                          const isFlatDirty =
                            sanitizeGroupSharedNote(flatDraftVal) !==
                            sanitizeGroupSharedNote(flatSavedNote);

                          if (!isAdmin) {
                            return flatSavedNote ? (
                              <div className="text-[11px] font-semibold text-amber-950 bg-amber-100/70 border border-amber-200 rounded-lg px-2 py-1 whitespace-pre-wrap break-words">
                                {flatSavedNote}
                              </div>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            );
                          }

                          return (
                            <input
                              type="text"
                              aria-label={`Ghi chú chung nhóm ${r.groupName}`}
                              value={flatDraftVal}
                              maxLength={MAX_GROUP_SHARED_NOTE_LENGTH}
                              onChange={(e) =>
                                setGroupSharedNoteDrafts((prev) => ({
                                  ...prev,
                                  [flatGroupKey]: e.target.value,
                                }))
                              }
                              onBlur={() => {
                                if (isFlatDirty) {
                                  handleSaveGroupSharedNote(
                                    { groupId: r.groupId, groupName: r.groupName, rowIds: [r.id] },
                                    flatDraftVal,
                                    flatGroupKey
                                  );
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              placeholder="Ghi chú chung cả nhóm..."
                              className={`w-full rounded-lg px-2 py-1 text-[11px] font-semibold border transition-all focus:outline-hidden focus:ring-2 focus:ring-amber-500 ${
                                flatDraftVal.trim()
                                  ? 'bg-white text-amber-950 border-amber-300'
                                  : 'bg-white/80 text-slate-600 border-slate-200 border-dashed hover:border-amber-300'
                              }`}
                            />
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleHighlight(r)}
                          className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            isHighlighted
                              ? 'bg-emerald-200/90 text-emerald-900 border border-emerald-400 shadow-2xs'
                              : 'bg-slate-100 text-slate-500 hover:bg-slate-200 border border-slate-200'
                          }`}
                        >
                          {isHighlighted ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-700" />
                              <span>Via Chính</span>
                            </>
                          ) : (
                            <span>Bình thường</span>
                          )}
                        </button>
                      </td>

                      {/* Nhân viên - Interactive Click to Change (Admin only) */}
                      <td className="py-2.5 px-3">
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setStaffChangeTarget({
                                type: 'single',
                                title: `Đổi NV chăm sóc UID ${r.uid || r.viaName}`,
                                groupName: r.groupName,
                                count: 1,
                                recordIds: [r.id],
                                currentStaff: r.staffName || '',
                              });
                              setTargetStaffInput(r.staffName || currentUser.name || '');
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 hover:border-blue-300 transition-all cursor-pointer group"
                            title="Nhấp để chọn / đổi nhân viên cho dòng này"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-blue-500 group-hover:scale-110 transition-transform" />
                            <span>{r.staffName || 'Chưa gán'}</span>
                            <ChevronDown className="w-3 h-3 text-blue-400 opacity-60 group-hover:opacity-100" />
                          </button>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                            <UserCheck className="w-3.5 h-3.5 text-blue-500" />
                            <span>{r.staffName || currentUser.name}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center space-x-1">
                          {/* Update Via button */}
                          <button
                            type="button"
                            onClick={() => {
                              setViaUpdateTarget({
                                type: 'single',
                                title: `Update / Đổi Via cho nick "${r.viaName || r.uid}" (${r.groupName})`,
                                groupName: r.groupName,
                                groupId: r.groupId,
                                count: 1,
                                recordIds: [r.id],
                                currentUid: r.uid || '',
                                currentViaName: r.viaName || '',
                              });
                              setNewViaUidInput(r.uid || '');
                              setNewViaNameInput(r.viaName || '');
                              setNewViaJoinStatusInput(r.joinStatus || 'Đã Jon');
                              setNewViaStaffInput(r.staffName || 'keep');
                              setApplyToWholeGroupInViaModal(false);
                            }}
                            className="p-1 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                            title="Update / Đổi Nick Via cho dòng này"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onEditRecord
                                ? onEditRecord(r)
                                : onOpenAddModal({
                                    groupId: r.groupId,
                                    groupName: r.groupName,
                                    groupLink: r.groupLink,
                                    staffName: r.staffName,
                                    initialMode: 'single',
                                  })
                            }
                            className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                            title="Sửa thông tin dòng này"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteRow(r)}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                            title="Xóa dòng này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Floating Action Pill on Mobile/Desktop */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-950/95 text-white backdrop-blur-md px-5 py-3 rounded-2xl shadow-2xl border border-red-500/40 flex flex-wrap items-center justify-center gap-2.5 text-xs animate-bounce-short">
          <span className="font-bold flex items-center space-x-1.5 shrink-0">
            <CheckSquare className="w-4 h-4 text-emerald-400" />
            <span>Đã chọn: <b className="text-red-400">{selectedIds.size}</b> UID</span>
          </span>

          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

          <button
            type="button"
            onClick={handleCopySelectedUids}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center space-x-1 shadow-xs cursor-pointer transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy UID Đã Chọn</span>
          </button>

          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

          {/* Quick Batch Update Via */}
          <button
            type="button"
            onClick={() => {
              setViaUpdateTarget({
                type: 'bulk',
                title: `Cập nhật / Đổi Via hàng loạt cho ${selectedIds.size} dòng đã chọn`,
                count: selectedIds.size,
                recordIds: Array.from(selectedIds),
                currentUid: '',
                currentViaName: '',
              });
              setNewViaUidInput('');
              setNewViaNameInput('');
              setNewViaJoinStatusInput('keep');
              setNewViaStaffInput('keep');
              setApplyToWholeGroupInViaModal(false);
            }}
            className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl font-bold flex items-center space-x-1.5 shadow-xs cursor-pointer transition-colors"
            title="Update hoặc đổi Via cho các dòng đang chọn"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Update Via ({selectedIds.size})</span>
          </button>

          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

          {/* Quick Batch Staff Assignment (Admin only) */}
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => {
                  setStaffChangeTarget({
                    type: 'bulk',
                    title: `Đổi nhân viên phụ trách cho ${selectedIds.size} UID đã chọn`,
                    count: selectedIds.size,
                    recordIds: Array.from(selectedIds),
                    currentStaff: '',
                  });
                  setTargetStaffInput(currentUser.name || availableStaffNames[0] || '');
                }}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold flex items-center space-x-1.5 shadow-xs cursor-pointer transition-colors"
                title="Chuyển nhân viên phụ trách cho tất cả UID đang chọn"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Đổi NV ({selectedIds.size} UID)</span>
              </button>

              <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>
            </>
          )}

          {/* Quick Batch Join Status Assignment */}
          <div className="flex items-center space-x-1 bg-slate-900 px-2.5 py-1 rounded-xl border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold pr-1">Nhân Viên Báo:</span>
            <button
              type="button"
              onClick={() => handleBatchUpdateJoinStatus('Đã Jon')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán trạng thái Đã Jon cho các UID đã chọn"
            >
              Đã Jon
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateJoinStatus('Jon chờ duyệt')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500 text-white hover:bg-amber-400 cursor-pointer transition-colors shadow-2xs"
              title="Gán trạng thái Jon chờ duyệt cho các UID đã chọn"
            >
              Chờ Duyệt
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateJoinStatus('Chưa')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-600 text-white hover:bg-slate-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán trạng thái Chưa cho các UID đã chọn"
            >
              Chưa
            </button>
          </div>

          {/* Quick Batch Admin Báo Assignment (Cho phép cả Admin và Nhân viên chọn) */}
          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>
          <div className="flex items-center space-x-1 bg-slate-900 px-2.5 py-1 rounded-xl border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold pr-1">Admin Báo:</span>
            <button
              type="button"
              onClick={() => handleBatchUpdateAdminJoinReport('Đã Duyệt')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer transition-colors shadow-2xs"
              title="Báo Đã Duyệt cho các UID đã chọn"
            >
              Đã Duyệt
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateAdminJoinReport('Chưa Jont')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500 text-white hover:bg-amber-400 cursor-pointer transition-colors shadow-2xs"
              title="Báo Chưa Jont cho các UID đã chọn"
            >
              Chưa Jont
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateAdminJoinReport('Không tìm thấy')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer transition-colors shadow-2xs"
              title="Báo Không tìm thấy cho các UID đã chọn"
            >
              Không tìm thấy
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateAdminJoinReport('')}
              className="px-1.5 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-800 text-slate-400 hover:text-white cursor-pointer transition-colors"
              title="Xóa báo cáo cho các UID đã chọn"
            >
              Xóa
            </button>
          </div>

          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

          {/* Quick Batch Note Assignment */}
          <div className="flex items-center space-x-1 bg-slate-900 px-2.5 py-1 rounded-xl border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold pr-1">Gán Ghi Chú:</span>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('Đang lên tương tác')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-sky-600 text-white hover:bg-sky-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán Đang lên tương tác & nhảy ngày TT cho các UID đã chọn"
            >
              🔥 Đang lên TT
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('Có tương tác')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán Có tương tác & nhảy ngày TT cho các UID đã chọn"
            >
              🟢 Có TT
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('VHH')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú VHH cho các UID đã chọn"
            >
              VHH
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('282')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-600 text-white hover:bg-amber-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú 282 cho các UID đã chọn"
            >
              282
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('956')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-600 text-white hover:bg-purple-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú 956 cho các UID đã chọn"
            >
              956
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('956 Code mail')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-fuchsia-600 text-white hover:bg-fuchsia-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú 956 Code mail cho các UID đã chọn"
            >
              956 Code mail
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('956 SDT')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú 956 SDT cho các UID đã chọn"
            >
              956 SDT
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('Hạn Chế')}
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-yellow-600 text-white hover:bg-yellow-500 cursor-pointer transition-colors shadow-2xs"
              title="Gán ghi chú Hạn Chế cho các UID đã chọn"
            >
              Hạn Chế
            </button>
            <button
              type="button"
              onClick={() => handleBatchUpdateNote('')}
              className="px-1.5 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-800 text-slate-400 hover:text-white cursor-pointer transition-colors"
              title="Xóa ghi chú của các UID đã chọn"
            >
              Xóa
            </button>
          </div>

          <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

          {onDeleteBatchRecords && (
            <button
              type="button"
              onClick={handleRequestDeleteSelected}
              className="px-2.5 py-1.5 bg-red-700/80 hover:bg-red-700 text-white rounded-xl font-bold flex items-center space-x-1 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-semibold cursor-pointer transition-colors"
          >
            Hủy
          </button>
        </div>
      )}
      {/* Modal: Đổi Nhân Viên Chăm Sóc Group */}
      {staffChangeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-700 to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold">
                  <UserCheck className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold leading-tight">
                    Đổi Nhân Viên Chăm Sóc Group
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    {staffChangeTarget.title} ({staffChangeTarget.count} UID)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStaffChangeTarget(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  1. Chọn nhanh nhân viên:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {allKnownStaff.map((staff) => {
                    const isSelected = targetStaffInput.trim().toLowerCase() === staff.toLowerCase();
                    return (
                      <button
                        key={staff}
                        type="button"
                        onClick={() => setTargetStaffInput(staff)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center space-x-1.5 ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-700 shadow-xs ring-2 ring-blue-500/25'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{staff}</span>
                        {isSelected && <CheckCircle2 className="w-3 h-3 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    2. Hoặc nhập / chọn tên nhân viên:
                  </label>
                  {currentUser.name && (
                    <button
                      type="button"
                      onClick={() => setTargetStaffInput(currentUser.name)}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                    >
                      Gán cho tôi ({currentUser.name})
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    list="staff-quick-picker"
                    value={targetStaffInput}
                    onChange={(e) => setTargetStaffInput(e.target.value)}
                    placeholder="Nhập tên nhân viên mới..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl font-bold text-slate-800 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  <datalist id="staff-quick-picker">
                    {allKnownStaff.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Option to apply to whole group if single row */}
              {staffChangeTarget.type === 'single' && staffChangeTarget.groupName && (
                <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200">
                  <label className="flex items-start space-x-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToWholeGroupInModal}
                      onChange={(e) => setApplyToWholeGroupInModal(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded-sm text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-blue-900">
                        Áp dụng cho TOÀN BỘ các UID khác trong nhóm "{staffChangeTarget.groupName}"
                      </span>
                      <p className="text-[10px] text-blue-700">
                        Đổi nhân viên phụ trách cho tất cả các nick thuộc nhóm này cùng lúc
                      </p>
                    </div>
                  </label>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={() => setStaffChangeTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!targetStaffInput.trim()}
                onClick={() => handleApplyStaffChange(targetStaffInput)}
                className="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>
                  Lưu & Chuyển Cho "{targetStaffInput || '...'}"
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Update / Đổi Nick Via Cho Group */}
      {viaUpdateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center font-bold">
                  <RefreshCw className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold leading-tight">
                    Update / Đổi Nick Via Cho Group
                  </h3>
                  <p className="text-[11px] text-emerald-100">
                    {viaUpdateTarget.title} ({viaUpdateTarget.count} dòng)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViaUpdateTarget(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Quick info banner */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900 space-y-1">
                <p className="font-semibold flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>
                    {viaUpdateTarget.type === 'bulk'
                      ? `Đang chọn ${viaUpdateTarget.count} dòng Group để cập nhật đồng loạt Via mới.`
                      : viaUpdateTarget.type === 'group'
                      ? `Đang chọn cả nhóm "${viaUpdateTarget.groupName}" (${viaUpdateTarget.count} dòng) để đổi Via.`
                      : `Cập nhật hoặc đổi Via cho nick "${viaUpdateTarget.currentViaName || viaUpdateTarget.currentUid}".`}
                  </span>
                </p>
                {viaUpdateTarget.currentUid && (
                  <p className="text-[11px] text-emerald-700 font-mono">
                    UID hiện tại: <b>{viaUpdateTarget.currentUid}</b> {viaUpdateTarget.currentViaName ? `(${viaUpdateTarget.currentViaName})` : ''}
                  </p>
                )}
              </div>

              {/* Existing Via quick picker if available */}
              {existingVias && existingVias.length > 0 && (
                <div className="space-y-2 bg-slate-50 border border-slate-200 p-3 rounded-xl">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 flex items-center space-x-1">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Chọn nhanh từ Kho Via hệ thống ({existingVias.length} Via):</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Tìm UID, tên, NV..."
                      value={viaSearchQuery}
                      onChange={(e) => setViaSearchQuery(e.target.value)}
                      className="text-[11px] px-2 py-0.5 border border-slate-200 rounded-lg bg-white max-w-[140px]"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
                    {existingVias
                      .filter((v) => {
                        if (!viaSearchQuery.trim()) return true;
                        const q = viaSearchQuery.toLowerCase();
                        return (
                          (v.uid || '').toLowerCase().includes(q) ||
                          (v.staffName || '').toLowerCase().includes(q) ||
                          (v.note || '').toLowerCase().includes(q) ||
                          (v.adminReportStatus || '').toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 20)
                      .map((v) => (
                        <button
                          key={v.id || v.uid}
                          type="button"
                          onClick={() => {
                            setNewViaUidInput(v.uid);
                            loadExistingViaCredsForUpdate(v.uid);
                            setNewViaNameInput(v.note || v.uid);
                            if (v.staffName && isAdmin) {
                              setNewViaStaffInput(v.staffName);
                            }
                          }}
                          className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50/70 flex items-center justify-between transition-colors group cursor-pointer"
                        >
                          <div className="flex items-center space-x-2">
                            <span className="font-mono font-bold text-slate-900 group-hover:text-emerald-700">
                              {v.uid}
                            </span>
                            {v.note && (
                              <span className="text-[11px] text-slate-500 max-w-[150px] truncate">
                                ({v.note})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center space-x-1.5 shrink-0">
                            {v.adminReportStatus && v.adminReportStatus !== 'None' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-amber-100 text-amber-800">
                                {v.adminReportStatus}
                              </span>
                            )}
                            <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded font-medium">
                              {v.staffName}
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* Inputs */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    UID Nick Facebook Mới <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="group-modal-update-via-list"
                    placeholder="Nhập UID hoặc dán UID|Pass|2FA|Mail..."
                    value={newViaUidInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.includes('|')) {
                        const parsed = parseSupplementalViaInput(val);
                        const nextUid = parsed.uid || val.split('|')[0].trim();
                        setNewViaUidInput(nextUid);
                        if (parsed.pass) setSuppPass(parsed.pass);
                        if (parsed.twoFa) setSuppTwoFa(parsed.twoFa);
                        if (parsed.email) setSuppEmail(parsed.email);
                        if (parsed.emailPass) setSuppEmailPass(parsed.emailPass);
                      } else {
                        setNewViaUidInput(val);
                        loadExistingViaCredsForUpdate(val);
                        if (existingVias) {
                          const matched = existingVias.find((v) => v.uid === val.trim());
                          if (matched && matched.note && !newViaNameInput) {
                            setNewViaNameInput(matched.note);
                          }
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-slate-50 focus:bg-white"
                  />
                  {existingVias && existingVias.length > 0 && (
                    <datalist id="group-modal-update-via-list">
                      {existingVias.map((v) => (
                        <option key={v.id || v.uid} value={v.uid} label={`${v.note || ''} (${v.staffName})`} />
                      ))}
                    </datalist>
                  )}
                </div>

                {/* BỔ SUNG THÊM THÔNG TIN VIA (2FA | MAIL | PASS...) KHI CHỌN VIA HOẶC ĐÃ CÓ UID */}
                {newViaUidInput.trim() && (
                  <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <div className="flex items-center space-x-1.5 font-extrabold text-amber-950">
                        <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                        <span>
                          Bổ sung thêm thông tin Via ({newViaUidInput.split('|')[0].trim()}): 2FA | Mail | Pass...
                        </span>
                      </div>
                      <div className="flex items-center space-x-1 text-[10px] font-bold">
                        <span className={`px-1.5 py-0.5 rounded border ${suppPass ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
                          {suppPass ? '✓ Có Pass' : 'Thiếu Pass'}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded border ${suppTwoFa ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
                          {suppTwoFa ? '✓ Có 2FA' : 'Thiếu 2FA'}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded border ${suppEmail ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-white text-slate-600 border-slate-200'}`}>
                          {suppEmail ? '✓ Có Mail' : '+ Mail'}
                        </span>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={quickPasteSupp}
                      onChange={(e) => {
                        const rawVal = e.target.value;
                        setQuickPasteSupp(rawVal);
                        if (!rawVal.trim()) return;
                        const parsed = parseSupplementalViaInput(rawVal, newViaUidInput.trim());
                        if (parsed.uid && parsed.uid !== newViaUidInput.trim()) setNewViaUidInput(parsed.uid);
                        if (parsed.pass) setSuppPass(parsed.pass);
                        if (parsed.twoFa) setSuppTwoFa(parsed.twoFa);
                        if (parsed.email) setSuppEmail(parsed.email);
                        if (parsed.emailPass) setSuppEmailPass(parsed.emailPass);
                      }}
                      placeholder="⚡ Dán nhanh: 2FA|Mail|Pass hoặc Pass|2FA|Mail|PassMail..."
                      className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-[11px] font-mono text-slate-900 focus:outline-hidden focus:border-amber-600"
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        value={suppPass}
                        onChange={(e) => setSuppPass(e.target.value)}
                        placeholder="Pass Via..."
                        className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono"
                      />
                      <input
                        type="text"
                        value={suppTwoFa}
                        onChange={(e) => setSuppTwoFa(e.target.value)}
                        placeholder="Mã 2FA..."
                        className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono"
                      />
                      <input
                        type="text"
                        value={suppEmail}
                        onChange={(e) => setSuppEmail(e.target.value)}
                        placeholder="Mail khôi phục..."
                        className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono"
                      />
                      <input
                        type="text"
                        value={suppEmailPass}
                        onChange={(e) => setSuppEmailPass(e.target.value)}
                        placeholder="Pass Mail..."
                        className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tên Via / Mô Tả Mới (Cột C)
                  </label>
                  <input
                    type="text"
                    placeholder="VD: Lucas Santos, Rupesh Yadav, Via Kháng..."
                    value={newViaNameInput}
                    onChange={(e) => setNewViaNameInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-slate-50 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Trạng Thái Jon Nhóm
                    </label>
                    <select
                      value={newViaJoinStatusInput}
                      onChange={(e) => setNewViaJoinStatusInput(e.target.value as any)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl font-medium focus:ring-2 focus:ring-emerald-500 bg-slate-50 focus:bg-white"
                    >
                      <option value="keep">Giữ nguyên hiện tại</option>
                      <option value="Đã Jon">Đã Jon</option>
                      <option value="Jon chờ duyệt">Jon chờ duyệt</option>
                      <option value="Chưa">Chưa</option>
                    </select>
                  </div>

                  {isAdmin && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Nhân Viên Phụ Trách
                      </label>
                      <select
                        value={newViaStaffInput}
                        onChange={(e) => setNewViaStaffInput(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl font-medium focus:ring-2 focus:ring-emerald-500 bg-slate-50 focus:bg-white"
                      >
                        <option value="keep">Giữ nguyên nhân viên</option>
                        {allKnownStaff.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Option to apply to whole group if editing a single row */}
                {viaUpdateTarget.type === 'single' && viaUpdateTarget.groupName && (
                  <label className="flex items-center space-x-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={applyToWholeGroupInViaModal}
                      onChange={(e) => setApplyToWholeGroupInViaModal(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300"
                    />
                    <span className="text-xs text-slate-700 font-medium">
                      Áp dụng thay đổi Via này cho <b>toàn bộ các dòng thuộc nhóm "{viaUpdateTarget.groupName}"</b>
                    </span>
                  </label>
                )}
              </div>
            </div>

            {/* Footer buttons */}
            <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setViaUpdateTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-200 transition-colors"
              >
                Hủy Bỏ
              </button>

              <button
                type="button"
                onClick={handleApplyViaUpdate}
                disabled={!newViaUidInput.trim()}
                className="px-5 py-2 text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white rounded-xl shadow-md transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Xác Nhận Update Via</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Xác Nhận Xóa Dữ Liệu An Toàn Trong App */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-red-200 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-r from-red-600 to-rose-700 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center font-bold">
                  <AlertTriangle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold leading-tight">
                    {deleteConfirmTarget.title}
                  </h3>
                  <p className="text-[11px] text-red-100">
                    Xác nhận xóa an toàn trên hệ thống
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setDeleteConfirmTarget(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-xs text-red-800 leading-relaxed font-medium">
                {deleteConfirmTarget.description}
              </div>

              {deleteConfirmTarget.record && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1.5 font-mono">
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-sans">Tên nhóm:</span>
                    <span className="font-bold text-slate-800 font-sans">{deleteConfirmTarget.record.groupName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-sans">UID nick:</span>
                    <span className="font-bold text-indigo-700">{deleteConfirmTarget.record.uid}</span>
                  </div>
                  {deleteConfirmTarget.record.viaName && (
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">Tên Via:</span>
                      <span className="font-bold text-slate-800 font-sans">{deleteConfirmTarget.record.viaName}</span>
                    </div>
                  )}
                  {deleteConfirmTarget.record.staffName && (
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">Nhân viên:</span>
                      <span className="font-bold text-blue-700 font-sans">{deleteConfirmTarget.record.staffName}</span>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-slate-500 italic">
                * Hành động xóa sẽ được cập nhật đồng bộ tức thì trên cơ sở dữ liệu Cloud Firestore và bộ nhớ sao lưu.
              </p>
            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-end space-x-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleExecuteDeleteConfirm}
                className="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang Xóa...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xác Nhận Xóa</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Admin: Đổi Tên Nhóm & Link Nhóm Facebook */}
      {groupInfoEditTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-red-200 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center font-bold">
                  <Edit2 className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold leading-tight">
                    Đổi Tên Nhóm & Link Nhóm Facebook
                  </h3>
                  <p className="text-[11px] text-red-100">
                    Đang sửa nhóm: {groupInfoEditTarget.oldGroupName} ({groupInfoEditTarget.count} Nick Via)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isSavingGroupInfo && setGroupInfoEditTarget(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Quick select from other existing groups if Admin wants to merge/move */}
              {allUniqueGroups.length > 1 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-600">
                    Chọn nhanh từ nhóm có sẵn (nếu muốn gộp/chuyển sang nhóm đã có):
                  </label>
                  <select
                    value={
                      allUniqueGroups.some((g) => g.groupName === editGroupNameInput)
                        ? editGroupNameInput
                        : ''
                    }
                    onChange={(e) => {
                      const found = allUniqueGroups.find((g) => g.groupName === e.target.value);
                      if (found) {
                        setEditGroupNameInput(found.groupName);
                        setEditGroupLinkInput(found.groupLink);
                      }
                    }}
                    className="w-full px-3 py-1.5 text-xs font-bold text-red-700 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-red-500 cursor-pointer"
                  >
                    <option value="">-- Hoặc tự nhập Tên Nhóm & Link Nhóm mới bên dưới --</option>
                    {allUniqueGroups.map((g) => (
                      <option key={g.groupId} value={g.groupName}>
                        {g.groupName} {g.groupLink ? `(${g.groupLink})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tên Nhóm Facebook Mới (Cột E) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Nhập tên nhóm mới..."
                    value={editGroupNameInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      // Hỗ trợ dán nhanh: Tên Nhóm | Link Nhóm
                      if (val.includes('|') && val.includes('http')) {
                        const parts = val.split('|').map((s) => s.trim());
                        const linkPart = parts.find((p) => p.startsWith('http'));
                        const namePart = parts.find((p) => !p.startsWith('http'));
                        if (namePart) setEditGroupNameInput(namePart);
                        if (linkPart) setEditGroupLinkInput(linkPart);
                      } else {
                        setEditGroupNameInput(val);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs font-bold text-red-700 border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 bg-white"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link Nhóm Facebook Mới (Cột D)
                  </label>
                  <div className="relative">
                    <input
                      type="url"
                      placeholder="https://www.facebook.com/groups/..."
                      value={editGroupLinkInput}
                      onChange={(e) => setEditGroupLinkInput(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 text-xs font-medium text-blue-700 border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 bg-white"
                    />
                    <LinkIcon className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  </div>
                </div>

                {groupInfoEditTarget.singleRowId && groupInfoEditTarget.count > 1 && (
                  <label className="flex items-start space-x-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={applyGroupInfoToAllRows}
                      onChange={(e) => setApplyGroupInfoToAllRows(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded-sm text-red-600 focus:ring-red-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-amber-950">
                        Áp dụng đổi Tên & Link cho toàn bộ {groupInfoEditTarget.count} dòng thuộc nhóm "{groupInfoEditTarget.oldGroupName}"
                      </span>
                      <p className="text-[11px] text-amber-800">
                        Bỏ tích nếu chỉ muốn đổi riêng cho 1 dòng đang chọn
                      </p>
                    </div>
                  </label>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-end space-x-2.5">
              <button
                type="button"
                disabled={isSavingGroupInfo}
                onClick={() => setGroupInfoEditTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                disabled={isSavingGroupInfo || !editGroupNameInput.trim()}
                onClick={handleSaveGroupInfoEdit}
                className="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-bold text-white bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingGroupInfo ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang Lưu...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Lưu Tên & Link Nhóm Mới</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Admin: Ghi Chú Chung Cho Các Nhóm Đã Chọn */}
      {bulkGroupNoteModalOpen && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          onClick={() => !isSavingBulkGroupNote && setBulkGroupNoteModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-amber-200 w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3.5 flex items-center justify-between text-white">
              <div className="flex items-center space-x-2">
                <StickyNote className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-extrabold">
                    Admin: Ghi Chú Chung Cho Nhóm Đã Chọn
                  </h3>
                  <p className="text-[11px] text-amber-50">
                    Tự động đồng bộ ghi chú chung cho toàn bộ các nick trong nhóm đang chọn ({selectedIds.size} dòng)
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingBulkGroupNote}
                onClick={() => setBulkGroupNoteModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                aria-label="Đóng hộp thoại ghi chú chung nhóm"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Nội dung ghi chú chung của Admin (Áp dụng cả nhóm)
                  </label>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {bulkGroupNoteInput.length}/{MAX_GROUP_SHARED_NOTE_LENGTH}
                  </span>
                </div>
                <textarea
                  value={bulkGroupNoteInput}
                  onChange={(e) => setBulkGroupNoteInput(e.target.value)}
                  maxLength={MAX_GROUP_SHARED_NOTE_LENGTH}
                  rows={4}
                  autoFocus
                  placeholder="VD: Nhóm ưu tiên đẩy bài buổi tối, không đăng link ngoài, đổi via chính trước thứ 6..."
                  className="w-full px-3 py-2.5 text-xs font-semibold text-amber-950 border border-amber-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 bg-amber-50/30"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Để trống rồi bấm Lưu nếu muốn xóa ghi chú chung của các nhóm đang chọn.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-end space-x-2.5">
              <button
                type="button"
                disabled={isSavingBulkGroupNote}
                onClick={() => setBulkGroupNoteModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                disabled={isSavingBulkGroupNote}
                onClick={handleSaveBulkGroupSharedNote}
                className="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingBulkGroupNote ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang Lưu...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Lưu Ghi Chú Chung</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
