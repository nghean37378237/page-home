import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Layers,
  ExternalLink,
  ShieldCheck,
  FileText,
  UserCheck,
  Lock,
  Plus,
  ListPlus,
  Info,
  Key,
  Clock,
} from 'lucide-react';
import {
  PageRecord,
  PageStatus,
  BlockStatus,
  LikeCountStatus,
  PostingMethod,
  InteractionQuality,
  AppUser,
  ViaTransferStatus,
  ViaTransferColor,
  VIA_TRANSFER_PRESETS,
  VIA_TRANSFER_COLORS,
  ADMIN_WAITING_POOL,
  FullViaItem,
} from '../types';
import {
  PAGE_NOTE_PRESETS,
  PAGE_NOTE_STATUS_ORDER,
  PageNoteStatus,
  formatPageNoteTimestamp,
  normalizePageNoteStatus,
} from '../utils/pageNoteHelper';
import {
  PAGE_STATUS_OPTIONS,
  BLOCK_STATUS_OPTIONS,
  LIKE_COUNT_OPTIONS,
  POSTING_METHOD_OPTIONS,
  INTERACTION_OPTIONS,
  getCleanBmName,
  parseFullVia,
  parseSupplementalViaInput,
  buildFullViaString,
} from '../utils/helpers';

interface AddEditPageModalProps {
  isOpen: boolean;
  currentUser: AppUser;
  availableStaffNames: string[];
  allRecords: PageRecord[];
  existingVias?: FullViaItem[];
  onSupplementVia?: (viaUid: string, newFullVia: string, staffName?: string) => Promise<void> | void;
  presetViaData?: { viaUid: string; staffName: string } | null;
  onClose: () => void;
  onSave: (record: Omit<PageRecord, 'id'> & { id?: string }) => void;
  onSaveBatch?: (records: Omit<PageRecord, 'id'>[]) => void;
  initialRecord?: PageRecord | null;
}

export const AddEditPageModal: React.FC<AddEditPageModalProps> = ({
  isOpen,
  currentUser,
  availableStaffNames,
  allRecords,
  existingVias: allFullVias = [],
  onSupplementVia,
  presetViaData,
  onClose,
  onSave,
  onSaveBatch,
  initialRecord,
}) => {
  const [staffName, setStaffName] = useState('');
  const [viaUid, setViaUid] = useState('');
  const [pageName, setPageName] = useState('');
  const [pageLink, setPageLink] = useState('');
  const [status, setStatus] = useState<PageStatus>('Đề Xuất');
  const [date, setDate] = useState('15/9');
  const [blockStatus, setBlockStatus] = useState<BlockStatus>('Không Chặn');
  const [likeCountStatus, setLikeCountStatus] = useState<LikeCountStatus>('Đếm Like');
  const [postingMethod, setPostingMethod] = useState<PostingMethod>('Đăng Tay');
  const [postingDate, setPostingDate] = useState('');
  const [interaction, setInteraction] = useState<InteractionQuality>('TỐT');
  const [interactionDate, setInteractionDate] = useState('15/9');
  const [bmNote, setBmNote] = useState('');
  const [viaTransferStatus, setViaTransferStatus] = useState<ViaTransferStatus>('none');
  const [viaTransferNote, setViaTransferNote] = useState('');
  const [viaTransferColor, setViaTransferColor] = useState<ViaTransferColor | string>('gray');
  const [pageNoteStatus, setPageNoteStatus] = useState<PageNoteStatus>('none');
  const [pageNoteText, setPageNoteText] = useState('');
  const [targetPosts, setTargetPosts] = useState<number>(3);
  const [actualPosts, setActualPosts] = useState<number>(0);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);

  // Multi-page batch mode: 1 Via cầm nhiều page
  const [isMultiPageMode, setIsMultiPageMode] = useState<boolean>(false);
  const [batchPageNamesText, setBatchPageNamesText] = useState<string>('');
  const [fullVia, setFullVia] = useState<string>('');

  // Các trường bổ sung chi tiết cho Via (Pass | 2FA | Mail | Pass Mail)
  const [suppPass, setSuppPass] = useState<string>('');
  const [suppTwoFa, setSuppTwoFa] = useState<string>('');
  const [suppEmail, setSuppEmail] = useState<string>('');
  const [suppEmailPass, setSuppEmailPass] = useState<string>('');
  const [quickPasteSupp, setQuickPasteSupp] = useState<string>('');
  const [isSavingSuppNow, setIsSavingSuppNow] = useState<boolean>(false);
  const [suppSavedToast, setSuppSavedToast] = useState<string | null>(null);

  // Compute existing Vias in the system (filtered by current user if staff)
  const existingVias = useMemo(() => {
    const relevantRecords =
      currentUser.role === 'staff'
        ? allRecords.filter(
            (r) =>
              r.staffName.trim().toLowerCase() ===
              currentUser.name.trim().toLowerCase()
          )
        : allRecords;

    const relevantFullVias =
      currentUser.role === 'staff'
        ? allFullVias.filter(
            (v) =>
              v.staffName.trim().toLowerCase() ===
              currentUser.name.trim().toLowerCase()
          )
        : allFullVias;

    const map = new Map<
      string,
      {
        viaUid: string;
        staffName: string;
        pages: string[];
        pass?: string;
        twoFa?: string;
        email?: string;
        emailPass?: string;
        rawFullVia?: string;
      }
    >();

    relevantFullVias.forEach((v) => {
      const uid = (v.uid || v.rawFullVia || '').split('|')[0].trim();
      const key = uid.toLowerCase();
      if (!key) return;
      const parsed = parseFullVia(v.rawFullVia);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          viaUid: uid,
          staffName: v.staffName,
          pages: [],
          pass: v.pass || parsed?.pass || '',
          twoFa: v.twoFa || parsed?.twoFa || '',
          email: v.email || parsed?.email || '',
          emailPass: v.emailPass || parsed?.emailPass || '',
          rawFullVia: v.rawFullVia || '',
        });
      } else {
        if (!existing.pass && (v.pass || parsed?.pass)) existing.pass = v.pass || parsed?.pass || '';
        if (!existing.twoFa && (v.twoFa || parsed?.twoFa)) existing.twoFa = v.twoFa || parsed?.twoFa || '';
        if (!existing.email && (v.email || parsed?.email)) existing.email = v.email || parsed?.email || '';
        if (!existing.emailPass && (v.emailPass || parsed?.emailPass)) existing.emailPass = v.emailPass || parsed?.emailPass || '';
        if (!existing.rawFullVia && v.rawFullVia) existing.rawFullVia = v.rawFullVia;
      }
    });

    relevantRecords.forEach((r) => {
      const uid = (r.viaUid || '').split('|')[0].trim();
      const key = uid.toLowerCase();
      if (!key) return;
      const parsed = parseFullVia(r.fullVia);
      if (!map.has(key)) {
        map.set(key, {
          viaUid: uid,
          staffName: r.staffName,
          pages: [],
          pass: parsed?.pass || '',
          twoFa: parsed?.twoFa || '',
          email: parsed?.email || '',
          emailPass: parsed?.emailPass || '',
          rawFullVia: r.fullVia || '',
        });
      } else {
        const entry = map.get(key)!;
        if (!entry.pass && parsed?.pass) entry.pass = parsed.pass;
        if (!entry.twoFa && parsed?.twoFa) entry.twoFa = parsed.twoFa;
        if (!entry.email && parsed?.email) entry.email = parsed.email;
        if (!entry.emailPass && parsed?.emailPass) entry.emailPass = parsed.emailPass;
        if (!entry.rawFullVia && r.fullVia) entry.rawFullVia = r.fullVia;
      }
      map.get(key)!.pages.push(r.pageName);
    });

    return Array.from(map.values()).sort((a, b) => b.pages.length - a.pages.length);
  }, [allRecords, allFullVias, currentUser]);

  // Current via's existing pages info
  const selectedViaInfo = useMemo(() => {
    const trimmed = viaUid.trim();
    if (!trimmed) return null;
    return existingVias.find((v) => v.viaUid.toLowerCase() === trimmed.toLowerCase()) || null;
  }, [viaUid, existingVias]);

  const loadViaCredentialsIntoFields = (targetUid: string, rawFallback?: string) => {
    const clean = (targetUid || '').split('|')[0].trim();
    const matched = existingVias.find((v) => v.viaUid.toLowerCase() === clean.toLowerCase());
    const parsedFallback = parseFullVia(rawFallback || matched?.rawFullVia);
    const nextPass = matched?.pass || parsedFallback?.pass || '';
    const nextTwoFa = matched?.twoFa || parsedFallback?.twoFa || '';
    const nextEmail = matched?.email || parsedFallback?.email || '';
    const nextEmailPass = matched?.emailPass || parsedFallback?.emailPass || '';
    setSuppPass(nextPass);
    setSuppTwoFa(nextTwoFa);
    setSuppEmail(nextEmail);
    setSuppEmailPass(nextEmailPass);
    setQuickPasteSupp('');
    setSuppSavedToast(null);
    const built = buildFullViaString({
      uid: clean,
      pass: nextPass,
      twoFa: nextTwoFa,
      email: nextEmail,
      emailPass: nextEmailPass,
    });
    setFullVia(built);
  };

  // Danh sách tất cả tên BM hiện tại trong hệ thống để làm list lựa chọn (luôn bỏ phần sau dấu |)
  const existingBmList = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    const defaultBms = ['B-BM ANH QUYNH', 'E-BM BAO 2', 'BM Bao 1', 'BM 1 5K+', 'BM MY 1'];
    defaultBms.forEach((b) => {
      const clean = getCleanBmName(b);
      if (clean) {
        map.set(clean.toLowerCase(), { name: clean, count: 0 });
      }
    });
    allRecords.forEach((r) => {
      const b = getCleanBmName(r.bmNote);
      if (b) {
        const key = b.toLowerCase();
        if (map.has(key)) {
          map.get(key)!.count++;
        } else {
          map.set(key, { name: b, count: 1 });
        }
      }
    });
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi')
    );
  }, [allRecords]);

  useEffect(() => {
    if (initialRecord) {
      setStaffName(
        initialRecord.staffName ||
          (currentUser.role === 'staff' ? currentUser.name : '')
      );
      setViaUid(initialRecord.viaUid || '');
      loadViaCredentialsIntoFields(initialRecord.viaUid || '', initialRecord.fullVia || '');
      setPageName(initialRecord.pageName || '');
      setPageLink(initialRecord.pageLink || '');
      setStatus(initialRecord.status || 'Đề Xuất');
      setDate(initialRecord.date || '15/9');
      setBlockStatus(initialRecord.blockStatus || 'Không Chặn');
      setLikeCountStatus(initialRecord.likeCountStatus || 'Đếm Like');
      setPostingMethod(initialRecord.postingMethod || 'Đăng Tay');
      setPostingDate(
        initialRecord.postingDate ||
          (initialRecord.postingMethod === 'Đăng Tay' ? initialRecord.date || '15/9' : '')
      );
      setInteraction(initialRecord.interaction || 'TỐT');
      setInteractionDate(initialRecord.interactionDate || initialRecord.date || '15/9');
      setBmNote(getCleanBmName(initialRecord.bmNote));
      setViaTransferStatus(initialRecord.viaTransferStatus || 'none');
      setViaTransferNote(initialRecord.viaTransferNote || '');
      setViaTransferColor(initialRecord.viaTransferColor || 'gray');
      setPageNoteStatus(normalizePageNoteStatus(initialRecord.pageNoteStatus));
      setPageNoteText(initialRecord.pageNoteText || '');
      setTargetPosts(initialRecord.targetPosts ?? 3);
      setActualPosts(initialRecord.actualPosts ?? 0);
      setIsCompleted(
        initialRecord.progressStatus
          ? initialRecord.progressStatus === 'Đang làm'
          : (initialRecord.isCompleted ?? true)
      );
      setIsMultiPageMode(false);
      setBatchPageNamesText('');
    } else if (presetViaData) {
      setStaffName(
        currentUser.role === 'staff'
          ? currentUser.name
          : presetViaData.staffName || availableStaffNames[0] || 'Anh Quỳnh'
      );
      setViaUid(presetViaData.viaUid);
      const existingViaRec = allRecords.find(
        (r) => r.viaUid.trim() === presetViaData.viaUid.trim() && r.fullVia
      );
      loadViaCredentialsIntoFields(presetViaData.viaUid, existingViaRec?.fullVia || '');
      setPageName('');
      setPageLink('');
      setStatus('Đề Xuất');
      const now = new Date();
      const todayStr = `${now.getDate()}/${now.getMonth() + 1}`;
      setDate(todayStr);
      setBlockStatus('Không Chặn');
      setLikeCountStatus('Đếm Like');
      setPostingMethod('Đăng Tay');
      setPostingDate(todayStr);
      setInteraction('TỐT');
      setInteractionDate(todayStr);
      const existingViaBm = allRecords.find(
        (r) => r.viaUid.trim().toLowerCase() === presetViaData.viaUid.trim().toLowerCase() && r.bmNote?.trim()
      );
      setBmNote(getCleanBmName(existingViaBm?.bmNote));
      setPageNoteStatus('none');
      setPageNoteText('');
      setTargetPosts(3);
      setActualPosts(0);
      setIsCompleted(false);
      setIsMultiPageMode(false);
      setBatchPageNamesText('');
    } else {
      setStaffName(
        currentUser.role === 'staff'
          ? currentUser.name
          : availableStaffNames[0] || 'Anh Quỳnh'
      );
      setViaUid('');
      setFullVia('');
      setSuppPass('');
      setSuppTwoFa('');
      setSuppEmail('');
      setSuppEmailPass('');
      setQuickPasteSupp('');
      setSuppSavedToast(null);
      setPageName('');
      setPageLink('');
      setStatus('Đề Xuất');
      const now = new Date();
      const todayStr = `${now.getDate()}/${now.getMonth() + 1}`;
      setDate(todayStr);
      setBlockStatus('Không Chặn');
      setLikeCountStatus('Đếm Like');
      setPostingMethod('Đăng Tay');
      setPostingDate(todayStr);
      setInteraction('TỐT');
      setInteractionDate(todayStr);
      setBmNote('');
      setPageNoteStatus('none');
      setPageNoteText('');
      setTargetPosts(3);
      setActualPosts(0);
      setIsCompleted(false);
      setIsMultiPageMode(false);
      setBatchPageNamesText('');
    }
  }, [initialRecord, presetViaData, isOpen, currentUser, availableStaffNames, allRecords]);

  // Đồng bộ các trường suppPass, suppTwoFa, suppEmail, suppEmailPass vào fullVia
  const syncCredsToFullViaState = (
    u: string,
    p: string,
    t: string,
    m: string,
    mp: string
  ) => {
    const cleanU = (u || '').split('|')[0].trim();
    if (!cleanU) {
      setFullVia('');
      return '';
    }
    const built = buildFullViaString({
      uid: cleanU,
      pass: p,
      twoFa: t,
      email: m,
      emailPass: mp,
    });
    setFullVia(built);
    return built;
  };

  const handleViaUidChange = (value: string) => {
    setSuppSavedToast(null);
    // Nếu người dùng dán chuỗi có dấu | vào ô UID (VD: UID|PASS|2FA|MAIL|PASS_MAIL)
    if (value.includes('|')) {
      const parsed = parseSupplementalViaInput(value);
      const nextUid = parsed.uid || value.split('|')[0].trim();
      setViaUid(nextUid);
      const nextPass = parsed.pass || suppPass;
      const nextTwoFa = parsed.twoFa || suppTwoFa;
      const nextMail = parsed.email || suppEmail;
      const nextMailPass = parsed.emailPass || suppEmailPass;
      setSuppPass(nextPass);
      setSuppTwoFa(nextTwoFa);
      setSuppEmail(nextMail);
      setSuppEmailPass(nextMailPass);
      syncCredsToFullViaState(nextUid, nextPass, nextTwoFa, nextMail, nextMailPass);
    } else {
      setViaUid(value);
      const clean = value.trim();
      const matched = existingVias.find((v) => v.viaUid.toLowerCase() === clean.toLowerCase());
      if (matched) {
        const nextPass = matched.pass || '';
        const nextTwoFa = matched.twoFa || '';
        const nextMail = matched.email || '';
        const nextMailPass = matched.emailPass || '';
        setSuppPass(nextPass);
        setSuppTwoFa(nextTwoFa);
        setSuppEmail(nextMail);
        setSuppEmailPass(nextMailPass);
        syncCredsToFullViaState(clean, nextPass, nextTwoFa, nextMail, nextMailPass);
      } else {
        syncCredsToFullViaState(clean, suppPass, suppTwoFa, suppEmail, suppEmailPass);
      }
    }
  };

  const handleQuickPasteSuppChange = (rawVal: string) => {
    setQuickPasteSupp(rawVal);
    setSuppSavedToast(null);
    if (!rawVal.trim()) return;
    const parsed = parseSupplementalViaInput(rawVal, viaUid.trim());
    const nextUid = parsed.uid || viaUid.trim();
    if (parsed.uid && parsed.uid !== viaUid.trim()) {
      setViaUid(parsed.uid);
    }
    const nextPass = parsed.pass || suppPass;
    const nextTwoFa = parsed.twoFa || suppTwoFa;
    const nextMail = parsed.email || suppEmail;
    const nextMailPass = parsed.emailPass || suppEmailPass;
    setSuppPass(nextPass);
    setSuppTwoFa(nextTwoFa);
    setSuppEmail(nextMail);
    setSuppEmailPass(nextMailPass);
    syncCredsToFullViaState(nextUid, nextPass, nextTwoFa, nextMail, nextMailPass);
  };

  const handleSaveSupplementImmediately = async () => {
    const cleanUid = viaUid.split('|')[0].trim();
    if (!cleanUid) return;
    const built = syncCredsToFullViaState(
      cleanUid,
      suppPass,
      suppTwoFa,
      suppEmail,
      suppEmailPass
    );
    if (!onSupplementVia) return;
    setIsSavingSuppNow(true);
    try {
      await onSupplementVia(
        cleanUid,
        built,
        currentUser.role === 'staff' ? currentUser.name : staffName.trim()
      );
      setSuppSavedToast(`Đã lưu bổ sung thông tin (Pass/2FA/Mail) cho UID ${cleanUid}!`);
    } finally {
      setIsSavingSuppNow(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const resolvedStaff =
      currentUser.role === 'staff' ? currentUser.name : staffName.trim() || 'Nhân Viên';
    const resolvedVia = viaUid.split('|')[0].trim() || '1000...';
    const builtFullVia =
      suppPass.trim() || suppTwoFa.trim() || suppEmail.trim() || suppEmailPass.trim()
        ? buildFullViaString({
            uid: resolvedVia,
            pass: suppPass,
            twoFa: suppTwoFa,
            email: suppEmail,
            emailPass: suppEmailPass,
          })
        : fullVia.trim();

    if (builtFullVia && onSupplementVia) {
      void onSupplementVia(resolvedVia, builtFullVia, resolvedStaff);
    }

    // Batch mode: add multiple pages to this 1 Via
    if (!initialRecord && isMultiPageMode && batchPageNamesText.trim()) {
      const pageNames = batchPageNamesText
        .split('\n')
        .map((p) => p.trim())
        .filter(Boolean);

      if (pageNames.length === 0) return;

      const newRecords: Omit<PageRecord, 'id'>[] = pageNames.map((pName) => ({
        staffName: resolvedStaff,
        viaUid: resolvedVia,
        fullVia: builtFullVia || undefined,
        pageName: pName,
        pageLink: `https://www.facebook.com/search/top?q=${encodeURIComponent(pName)}`,
        status,
        date: date.trim() || '15/9',
        blockStatus,
        likeCountStatus,
        postingMethod,
        postingDate:
          postingMethod === 'Đăng Tay'
            ? postingDate.trim() || date.trim() || '15/9'
            : undefined,
        interaction,
        interactionDate: interactionDate.trim() || date.trim() || '15/9',
        bmNote: getCleanBmName(bmNote),
        viaTransferStatus: viaTransferStatus !== 'none' ? viaTransferStatus : undefined,
        viaTransferNote: viaTransferNote.trim() || undefined,
        viaTransferColor: viaTransferColor !== 'gray' ? viaTransferColor : undefined,
        pageNoteStatus,
        pageNoteText: pageNoteText.trim(),
        pageNoteUpdatedAt:
          pageNoteStatus !== 'none' || pageNoteText.trim()
            ? formatPageNoteTimestamp()
            : undefined,
        targetPosts: Number(targetPosts) || 1,
        actualPosts: Number(actualPosts) || 0,
        progressStatus: isCompleted ? 'Đang làm' : 'Không làm',
        isCompleted,
      }));

      if (onSaveBatch) {
        onSaveBatch(newRecords);
      } else {
        newRecords.forEach((rec) => onSave(rec));
      }

      onClose();
      return;
    }

    // Single record mode
    if (!pageName.trim()) return;

    onSave({
      id: initialRecord?.id,
      staffName: resolvedStaff,
      viaUid: resolvedVia,
      fullVia: builtFullVia || undefined,
      pageName: pageName.trim(),
      pageLink:
        pageLink.trim() ||
        `https://www.facebook.com/search/top?q=${encodeURIComponent(pageName.trim())}`,
      status,
      date: date.trim() || '15/9',
      blockStatus,
      likeCountStatus,
      postingMethod,
      postingDate:
        postingMethod === 'Đăng Tay'
          ? postingDate.trim() || date.trim() || '15/9'
          : undefined,
      interaction,
      interactionDate: interactionDate.trim() || date.trim() || '15/9',
      bmNote: getCleanBmName(bmNote),
      viaTransferStatus: viaTransferStatus !== 'none' ? viaTransferStatus : undefined,
      viaTransferNote: viaTransferNote.trim() || undefined,
      viaTransferColor: viaTransferColor !== 'gray' ? viaTransferColor : undefined,
      pageNoteStatus,
      pageNoteText: pageNoteText.trim(),
      pageNoteUpdatedAt:
        pageNoteStatus !== 'none' || pageNoteText.trim()
          ? formatPageNoteTimestamp()
          : initialRecord?.pageNoteUpdatedAt,
      targetPosts: Number(targetPosts) || 1,
      actualPosts: Number(actualPosts) || 0,
      progressStatus: isCompleted ? 'Đang làm' : 'Không làm',
      isCompleted,
    });

    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#2e7d32] text-white">
          <div className="flex items-center space-x-2">
            <Layers className="w-5 h-5 text-emerald-200" />
            <div>
              <h3 className="text-base font-bold">
                {initialRecord
                  ? 'Chỉnh Sửa Dòng Fanpage'
                  : presetViaData
                  ? `Thêm Page Vào Via ${presetViaData.viaUid}`
                  : 'Thêm Fanpage Mới Vào Bảng'}
              </h3>
              <p className="text-xs text-emerald-100 mt-0.5">
                {presetViaData
                  ? `Gán thêm Fanpage cho cùng một nick Via (${presetViaData.viaUid})`
                  : 'Quản lý Fanpage & Nick Via cầm page chuẩn mẫu Google Sheet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs max-h-[85vh] overflow-y-auto">
          {/* Row 1: TÊN NV & Via */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                <span>
                  TÊN NV (Cột B) <span className="text-rose-500">*</span>
                </span>
                {currentUser.role === 'staff' && (
                  <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 flex items-center space-x-1">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Cố định</span>
                  </span>
                )}
              </label>
              {currentUser.role === 'staff' ? (
                <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 text-slate-800 font-bold flex items-center justify-between">
                  <span>{currentUser.name}</span>
                  <span className="text-[10px] text-slate-500 font-normal">Nhân viên</span>
                </div>
              ) : (
                <div className="relative">
                  <input
                    type="text"
                    required
                    list="staff-list-options"
                    placeholder="Chọn hoặc nhập tên nhân viên..."
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 font-medium"
                  />
                  <datalist id="staff-list-options">
                    <option value={ADMIN_WAITING_POOL} label="📦 Kho Chờ Admin (Chưa NV nào dùng)" />
                    {availableStaffNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                <span>
                  Via cầm page (Cột C) <span className="text-rose-500">*</span>
                </span>
                {selectedViaInfo && (
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                    Đang cầm {selectedViaInfo.pages.length} page
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  list="existing-via-options"
                  placeholder="Nhập UID hoặc dán UID|Pass|2FA|Mail..."
                  value={viaUid}
                  onChange={(e) => handleViaUidChange(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 font-mono text-xs"
                />
                <datalist id="existing-via-options">
                  {existingVias.map((v) => (
                    <option
                      key={v.viaUid}
                      value={v.viaUid}
                      label={`Via ${v.viaUid} (${v.pages.length} page)`}
                    />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          {/* Quick Via selector chips if there are existing Vias */}
          {existingVias.length > 0 && !initialRecord && (
            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block mb-1.5 flex items-center space-x-1">
                <Layers className="w-3 h-3 text-indigo-600" />
                <span>Chọn nhanh Nick Via đang có (để gán thêm page hoặc bổ sung 2FA/Mail/Pass):</span>
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {existingVias.map((v) => {
                  const isSelected = viaUid.trim().toLowerCase() === v.viaUid.toLowerCase();
                  const hasFullCred = Boolean(v.pass && v.twoFa);
                  return (
                    <button
                      key={v.viaUid}
                      type="button"
                      onClick={() => {
                        setViaUid(v.viaUid);
                        loadViaCredentialsIntoFields(v.viaUid, v.rawFullVia);
                        if (currentUser.role === 'admin' && v.staffName) {
                          setStaffName(v.staffName);
                        }
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono border transition-all flex items-center space-x-1 cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-700 font-bold shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      <span>{v.viaUid}</span>
                      <span
                        className={`text-[10px] px-1 rounded-sm ${
                          isSelected
                            ? 'bg-indigo-700 text-indigo-100'
                            : 'bg-slate-100 text-indigo-700 font-sans font-bold'
                        }`}
                      >
                        {v.pages.length} page
                      </span>
                      {!hasFullCred && (
                        <span
                          className={`text-[9px] px-1 rounded-sm font-sans font-bold ${
                            isSelected ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          Thiếu 2FA/Pass
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* BỔ SUNG THÊM THÔNG TIN VIA (2FA | MAIL | PASS | PASS MAIL...) KHI CHỌN VIA HOẶC ĐÃ CÓ UID */}
          {viaUid.trim() && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-1.5">
                <div className="flex items-center space-x-1.5">
                  <Key className="w-3.5 h-3.5 text-amber-700" />
                  <span className="text-[11px] font-extrabold text-amber-950">
                    Bổ sung thêm thông tin Via ({viaUid.split('|')[0].trim()}): 2FA | Mail | Pass...
                  </span>
                </div>
                <div className="flex items-center space-x-1">
                  {selectedViaInfo ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                      UID đã có trên hệ thống
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                      UID mới
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                      suppPass
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {suppPass ? '✓ Có Pass' : 'Thiếu Pass'}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                      suppTwoFa
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {suppTwoFa ? '✓ Có 2FA' : 'Thiếu 2FA'}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                      suppEmail
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {suppEmail ? '✓ Có Mail' : '+ Mail'}
                  </span>
                </div>
              </div>

              {/* Ô dán nhanh chuỗi bổ sung: 2FA|Mail|Pass hoặc Pass|2FA|Mail|PassMail */}
              <div>
                <label className="block text-[10px] font-bold text-amber-900 mb-1">
                  ⚡ Dán nhanh chuỗi bổ sung (Hỗ trợ: <span className="font-mono">2FA|Mail|Pass</span> hoặc{' '}
                  <span className="font-mono">Pass|2FA|Mail|PassMail</span> hoặc{' '}
                  <span className="font-mono">UID|Pass|2FA|Mail|PassMail</span>):
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    placeholder="Dán chuỗi: 2FA | Mail | Pass | PassMail... (tự động tách vào các ô dưới)"
                    value={quickPasteSupp}
                    onChange={(e) => handleQuickPasteSuppChange(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-[11px] font-mono text-slate-900 focus:ring-1 focus:ring-amber-600 focus:border-amber-600"
                  />
                  {onSupplementVia && (
                    <button
                      type="button"
                      disabled={isSavingSuppNow}
                      onClick={handleSaveSupplementImmediately}
                      className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isSavingSuppNow ? 'Đang lưu...' : 'Lưu bổ sung Via'}
                    </button>
                  )}
                </div>
              </div>

              {/* 4 ô chi tiết: Pass | 2FA | Mail | Pass Mail */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    Mật khẩu Via (Pass)
                  </label>
                  <input
                    type="text"
                    placeholder="Nhập Pass..."
                    value={suppPass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSuppPass(val);
                      syncCredsToFullViaState(viaUid, val, suppTwoFa, suppEmail, suppEmailPass);
                    }}
                    className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono text-slate-900 focus:border-amber-600 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    Mã 2FA (Secret)
                  </label>
                  <input
                    type="text"
                    placeholder="Nhập mã 2FA..."
                    value={suppTwoFa}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSuppTwoFa(val);
                      syncCredsToFullViaState(viaUid, suppPass, val, suppEmail, suppEmailPass);
                    }}
                    className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono text-slate-900 focus:border-amber-600 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    Mail khôi phục / Email
                  </label>
                  <input
                    type="text"
                    placeholder="abc@gmail.com..."
                    value={suppEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSuppEmail(val);
                      syncCredsToFullViaState(viaUid, suppPass, suppTwoFa, val, suppEmailPass);
                    }}
                    className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono text-slate-900 focus:border-amber-600 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    Pass Mail / Khác
                  </label>
                  <input
                    type="text"
                    placeholder="Pass mail..."
                    value={suppEmailPass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSuppEmailPass(val);
                      syncCredsToFullViaState(viaUid, suppPass, suppTwoFa, suppEmail, val);
                    }}
                    className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono text-slate-900 focus:border-amber-600 focus:outline-hidden"
                  />
                </div>
              </div>

              {suppSavedToast && (
                <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                  ✅ {suppSavedToast}
                </div>
              )}
            </div>
          )}

          {/* Multi-page banner info if 1 via holds multiple pages */}
          {selectedViaInfo && selectedViaInfo.pages.length > 0 && (
            <div className="bg-indigo-50/80 border border-indigo-200 rounded-lg p-2.5 flex items-start space-x-2 text-indigo-950 text-[11px]">
              <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <strong>1 Via cầm nhiều Page:</strong> Nick Via{' '}
                <span className="font-mono font-bold text-indigo-800">{selectedViaInfo.viaUid}</span> hiện đang cầm{' '}
                <strong>{selectedViaInfo.pages.length} Fanpage</strong>:{' '}
                <span className="text-indigo-800 italic">
                  {selectedViaInfo.pages.slice(0, 3).join(', ')}
                  {selectedViaInfo.pages.length > 3 ? '...' : ''}
                </span>
                . Page mới sẽ được tự động gộp chung vào ô Via này trên bảng tính!
              </div>
            </div>
          )}

          {/* Multi-page batch mode toggle (only when adding new) */}
          {!initialRecord && (
            <div className="flex items-center justify-between bg-emerald-50/60 border border-emerald-200 rounded-lg p-2.5">
              <div className="flex items-center space-x-2">
                <ListPlus className="w-4 h-4 text-emerald-700" />
                <div>
                  <div className="font-bold text-emerald-900 text-xs">
                    Thêm cùng lúc nhiều Page cho Via này
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    Nhập danh sách tên các Page (1 dòng = 1 page) để gán đồng loạt
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                id="toggle-multi-page-mode"
                checked={isMultiPageMode}
                onChange={(e) => setIsMultiPageMode(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
              />
            </div>
          )}

          {/* Single Page Mode inputs */}
          {!isMultiPageMode ? (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  TÊN PAGE (Cột D) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required={!isMultiPageMode}
                  placeholder="VD: Action Overload Zone"
                  value={pageName}
                  onChange={(e) => setPageName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  LINK PAGE (Cột E)
                </label>
                <input
                  type="url"
                  placeholder="https://www.facebook.com/profile.php?id=..."
                  value={pageLink}
                  onChange={(e) => setPageLink(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600"
                />
              </div>
            </>
          ) : (
            /* Multi-Page Batch Textarea */
            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                <span>
                  Danh sách TÊN PAGE (mỗi dòng 1 page) <span className="text-rose-500">*</span>
                </span>
                <span className="text-[11px] text-emerald-700 font-medium">
                  {batchPageNamesText.split('\n').filter((p) => p.trim()).length} page được nhập
                </span>
              </label>
              <textarea
                required={isMultiPageMode}
                rows={4}
                value={batchPageNamesText}
                onChange={(e) => setBatchPageNamesText(e.target.value)}
                placeholder="VD:&#10;Action Overload Zone&#10;Movie Guild Hub&#10;Cinema Lovers World"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 font-semibold text-xs leading-relaxed"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Tất cả các page trên sẽ được tạo và gán chung vào nick Via{' '}
                <strong className="font-mono text-slate-700">{viaUid || 'đã chọn'}</strong>
              </p>
            </div>
          )}

          {/* Row 3: Trạng Thái, Ngày, CHẶN, ĐẾM LIKE */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Trạng Thái (Cột F)
              </label>
              <select
                value={status}
                onChange={(e) => {
                  const newStatus = e.target.value as PageStatus;
                  setStatus(newStatus);
                  const now = new Date();
                  setDate(`${now.getDate()}/${now.getMonth() + 1}`);
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-bold text-slate-800"
              >
                {PAGE_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Ngày (Cột G)
              </label>
              <input
                type="text"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                placeholder="15/9"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900 font-medium text-center"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                CHẶN (Cột H)
              </label>
              <select
                value={blockStatus}
                onChange={(e) => setBlockStatus(e.target.value as BlockStatus)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-bold text-slate-800"
              >
                {BLOCK_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Đếm Like
              </label>
              <select
                value={likeCountStatus}
                onChange={(e) => setLikeCountStatus(e.target.value as LikeCountStatus)}
                className={`w-full px-2.5 py-2 border rounded-lg font-bold transition-colors ${
                  likeCountStatus === 'Bỏ Đếm Like'
                    ? 'bg-red-600 text-white border-red-700 shadow-2xs'
                    : 'bg-white text-slate-800 border-slate-300'
                }`}
              >
                {LIKE_COUNT_OPTIONS.map((opt) => (
                  <option
                    key={opt}
                    value={opt}
                    className={
                      opt === 'Bỏ Đếm Like'
                        ? 'bg-red-600 text-white font-bold'
                        : 'bg-white text-slate-800 font-bold'
                    }
                  >
                    {opt === 'Đếm Like' ? '👍 Đếm Like (Mặc định)' : '🚫 Bỏ Đếm Like (Màu đỏ)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 4: ĐĂNG TAY/TOOL, TƯƠNG TÁC, NGÀY TT, GHI CHÚ BM */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                <span>ĐĂNG TAY, TOOL (Cột I)</span>
                {postingMethod === 'Đăng Tay' && (
                  <span className="text-[10px] text-emerald-700 font-bold">Ngày chọn</span>
                )}
              </label>
              <select
                value={postingMethod}
                onChange={(e) => {
                  const newMethod = e.target.value as PostingMethod;
                  setPostingMethod(newMethod);
                  if (newMethod === 'Đăng Tay' && !postingDate) {
                    const now = new Date();
                    setPostingDate(`${now.getDate()}/${now.getMonth() + 1}`);
                  }
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-medium text-slate-800"
              >
                {POSTING_METHOD_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>

              {postingMethod === 'Đăng Tay' && (
                <div className="mt-1.5 flex items-center space-x-1">
                  <span className="text-xs text-slate-500 font-medium shrink-0">Ngày:</span>
                  <input
                    type="text"
                    value={postingDate}
                    onChange={(e) => setPostingDate(e.target.value)}
                    placeholder="VD: 18/9"
                    className="flex-1 px-2 py-1 border border-emerald-300 rounded text-xs font-bold text-emerald-900 bg-emerald-50/60"
                    title="Ngày chọn Đăng Tay (Tự động lưu ngày hiện tại)"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setPostingDate(`${now.getDate()}/${now.getMonth() + 1}`);
                    }}
                    className="p-1 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 rounded"
                    title="Lấy ngày hôm nay"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                TƯƠNG TÁC (Cột J)
              </label>
              <select
                value={interaction}
                onChange={(e) => {
                  const newInter = e.target.value as InteractionQuality;
                  setInteraction(newInter);
                  const now = new Date();
                  setInteractionDate(`${now.getDate()}/${now.getMonth() + 1}`);
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-medium text-slate-800"
              >
                {INTERACTION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                <span>NGÀY TT (Cột K)</span>
                <span className="text-[10px] text-emerald-600 font-normal">Tự nhảy</span>
              </label>
              <div className="flex items-center space-x-1">
                <input
                  type="text"
                  value={interactionDate}
                  onChange={(e) => setInteractionDate(e.target.value)}
                  placeholder="16/9"
                  className="w-full px-2 py-2 border border-slate-300 rounded-lg text-slate-900 font-medium text-center"
                  title="Ngày tương tác (Tự động cập nhật theo ngày hiện tại khi chọn trạng thái tương tác)"
                />
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setInteractionDate(`${now.getDate()}/${now.getMonth() + 1}`);
                  }}
                  className="p-2 border border-slate-200 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                  title="Đặt ngày hôm nay"
                >
                  <Clock className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-bold text-slate-700">
                  GHI CHÚ BM (Cột L)
                </label>
                <span className="text-[10.5px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                  {existingBmList.length} BM hiện có
                </span>
              </div>

              {/* Lựa chọn nhanh từ danh sách tất cả BM hiện tại hoặc tự gõ mới */}
              <div className="space-y-1.5">
                <div className="flex items-center space-x-1.5">
                  <select
                    value={
                      existingBmList.some(
                        (b) => b.name.toLowerCase() === getCleanBmName(bmNote).toLowerCase()
                      )
                        ? existingBmList.find(
                            (b) => b.name.toLowerCase() === getCleanBmName(bmNote).toLowerCase()
                          )?.name
                        : getCleanBmName(bmNote)
                        ? '__custom__'
                        : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        // User can type custom BM into the input
                      } else {
                        setBmNote(getCleanBmName(val));
                      }
                    }}
                    className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold bg-white text-xs focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 shadow-2xs cursor-pointer"
                    title="Chọn BM từ danh sách các BM hiện có trong hệ thống"
                  >
                    <option value="">— Chọn BM từ danh sách —</option>
                    {existingBmList.map((bm) => (
                      <option key={bm.name} value={bm.name}>
                        🏢 {bm.name} {bm.count > 0 ? `(${bm.count} page)` : ''}
                      </option>
                    ))}
                    <option value="__custom__">✏️ Nhập BM khác...</option>
                  </select>

                  <input
                    type="text"
                    list="modal-bm-datalist"
                    placeholder="Hoặc tự gõ tên BM..."
                    value={bmNote}
                    onChange={(e) => setBmNote(e.target.value)}
                    onBlur={() => setBmNote(getCleanBmName(bmNote))}
                    className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900 font-medium text-xs focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 shadow-2xs"
                  />
                </div>

                {/* Gợi ý các BM phổ biến nhất dạng chip bấm nhanh */}
                {existingBmList.length > 0 && (
                  <div className="flex items-center flex-wrap gap-1 pt-0.5">
                    <span className="text-[10px] text-slate-400 font-semibold shrink-0">
                      Gợi ý:
                    </span>
                    {existingBmList.slice(0, 6).map((bm) => (
                      <button
                        key={bm.name}
                        type="button"
                        onClick={() => setBmNote(getCleanBmName(bm.name))}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          getCleanBmName(bmNote).toLowerCase() === bm.name.toLowerCase()
                            ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                            : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                        }`}
                        title={`Bấm để chọn nhanh BM ${bm.name}`}
                      >
                        {bm.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Datalist for autocomplete */}
              <datalist id="modal-bm-datalist">
                {existingBmList.map((bm) => (
                  <option key={bm.name} value={bm.name} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Row 5: TIẾN ĐỘ (ĐANG LÀM / KHÔNG LÀM) */}
          <div className="bg-emerald-50/50 border border-emerald-200 rounded-lg p-3">
            <span className="font-bold text-emerald-950 block mb-2">
              Tiến Độ (Đang làm / Không làm)
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setIsCompleted(true)}
                className={`py-2 px-3 rounded-lg font-bold text-xs border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                  isCompleted
                    ? 'bg-[#009b3a] text-white border-emerald-700 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-emerald-50'
                }`}
              >
                <span>🟢 Đang làm</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCompleted(false)}
                className={`py-2 px-3 rounded-lg font-bold text-xs border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                  !isCompleted
                    ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-rose-50'
                }`}
              >
                <span>🔴 Không làm</span>
              </button>
            </div>
          </div>

          {/* Row 5b: GHI CHÚ PAGE (Cột O) */}
          <div className="bg-emerald-50/50 border border-emerald-200 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-emerald-950 text-xs">
                GHI CHÚ PAGE (Cột O)
              </span>
              <span className="text-[10px] text-emerald-800 font-semibold">
                Lên bài / Story
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Trạng thái Page
                </label>
                <select
                  value={pageNoteStatus}
                  onChange={(e) => setPageNoteStatus(e.target.value as PageNoteStatus)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-bold text-slate-900 text-xs"
                >
                  <option value="none">{PAGE_NOTE_PRESETS.none.label}</option>
                  {PAGE_NOTE_STATUS_ORDER.map((statusKey) => (
                    <option key={statusKey} value={statusKey}>
                      {PAGE_NOTE_PRESETS[statusKey].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ghi chú ngắn
                </label>
                <input
                  type="text"
                  placeholder="Ghi chú tình trạng bài đăng / story..."
                  value={pageNoteText}
                  onChange={(e) => setPageNoteText(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-slate-900 text-xs font-medium"
                />
              </div>
            </div>
          </div>

          {/* Row 6: GHI CHÚ ĐỔI VIA (ADMIN NOTE KHI ĐỔI PAGE QUA VIA KHÁC) */}
          <div className="bg-amber-50/60 border border-amber-200 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-amber-950 flex items-center gap-1.5">
                <span>Ghi Chú Màu Đổi Via (Admin Note)</span>
              </span>
              <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full font-bold border border-amber-300">
                Khi via lỗi / chuyển via
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Trạng thái đổi Via
                </label>
                <select
                  value={viaTransferStatus}
                  onChange={(e) => {
                    const st = e.target.value as ViaTransferStatus;
                    setViaTransferStatus(st);
                    if (st === 'adding') setViaTransferColor('yellow');
                    if (st === 'completed') setViaTransferColor('green');
                    if (st === 'pending') setViaTransferColor('red');
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-bold text-slate-900 text-xs"
                >
                  <option value="none">⚪ Chưa đổi Via / Bình thường</option>
                  <option value="adding">🟡 Đang add Via</option>
                  <option value="completed">🟢 Đã đổi xong</option>
                  <option value="pending">🔴 Cần đổi Via (Lỗi)</option>
                  <option value="invited">🔵 Đã gửi lời mời</option>
                  <option value="waiting">🟣 Chờ duyệt quyền</option>
                  <option value="failed">⚠️ Lỗi không add được</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tô màu ghi chú nổi bật
                </label>
                <div className="flex items-center space-x-1.5 pt-1">
                  {VIA_TRANSFER_COLORS.map((col) => {
                    const isSelected = viaTransferColor === col.key;
                    return (
                      <button
                        key={col.key}
                        type="button"
                        onClick={() => setViaTransferColor(col.key)}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                          col.key === 'yellow'
                            ? 'bg-amber-400'
                            : col.key === 'green'
                            ? 'bg-emerald-500'
                            : col.key === 'blue'
                            ? 'bg-sky-500'
                            : col.key === 'purple'
                            ? 'bg-purple-500'
                            : col.key === 'red'
                            ? 'bg-rose-500'
                            : col.key === 'orange'
                            ? 'bg-orange-500'
                            : 'bg-slate-400'
                        } ${
                          isSelected
                            ? 'ring-2 ring-slate-800 scale-110 shadow-xs'
                            : 'opacity-70 hover:opacity-100 hover:scale-105'
                        }`}
                        title={col.label}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nội dung Admin Note (VD: Đang add via 1000..., Đã chuyển sang Via Nam)
              </label>
              <input
                type="text"
                placeholder="Ghi chú admin khi đổi page qua via khác..."
                value={viaTransferNote}
                onChange={(e) => setViaTransferNote(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-slate-900 text-xs font-medium"
              />
            </div>
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-[#2e7d32] hover:bg-[#256629] text-white rounded-lg font-bold shadow-xs transition-colors flex items-center space-x-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>
                {initialRecord
                  ? 'Lưu Thay Đổi'
                  : isMultiPageMode
                  ? `Thêm ${
                      batchPageNamesText.split('\n').filter((p) => p.trim()).length || 0
                    } Page Vào Via`
                  : 'Thêm Fanpage Vào Bảng'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
