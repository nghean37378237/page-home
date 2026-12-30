import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Key,
  Layers,
  ListPlus,
  Plus,
  StickyNote,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ADMIN_WAITING_POOL,
  PageRecord,
  PageStatus,
  isAdminWaitingPool,
} from '../types';
import {
  PAGE_STATUS_OPTIONS,
  getCleanBmName,
} from '../utils/helpers';
import {
  NoteGroupSource,
  sanitizeViaAdminNote,
} from '../utils/viaAdminNoteHelper';
import {
  buildNoteGroupPageRecords,
  findConflictingNoteForVia,
  parseQuickPageLines,
  parseQuickViaInput,
} from '../utils/noteGroupAddHelper';

export interface QuickAddNoteGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  noteGroupSource: NoteGroupSource;
  groupNoteLabel: string;
  isEmptyGroup: boolean;
  groupStaffNames: string[];
  groupViaUids: string[];
  themeBadgeClass?: string;
  availableStaffNames: string[];
  allRecords: PageRecord[];
  onSubmit: (
    newRecords: Omit<PageRecord, 'id'>[],
    options: {
      syncFullVia?: string;
      noteGroupSource: NoteGroupSource;
      groupNoteLabel: string;
    }
  ) => Promise<void> | void;
}

export const QuickAddNoteGroupModal: React.FC<QuickAddNoteGroupModalProps> = ({
  isOpen,
  onClose,
  noteGroupSource,
  groupNoteLabel,
  isEmptyGroup,
  groupStaffNames,
  groupViaUids,
  themeBadgeClass,
  availableStaffNames,
  allRecords,
  onSubmit,
}) => {
  const [noteLabel, setNoteLabel] = useState('');
  const [staffName, setStaffName] = useState('');
  const [viaInput, setViaInput] = useState('');
  const [pagesText, setPagesText] = useState('');
  const [bmNote, setBmNote] = useState('');
  const [status, setStatus] = useState<PageStatus>('Đề Xuất');
  const [isDoing, setIsDoing] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const staffOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    availableStaffNames.forEach((raw) => {
      const name = raw.trim();
      if (!name || isAdminWaitingPool(name)) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(name);
    });
    return list;
  }, [availableStaffNames]);

  const existingBmOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    allRecords.forEach((r) => {
      const clean = getCleanBmName(r.bmNote);
      if (!clean) return;
      const key = clean.toLowerCase();
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { label: clean, count: 1 });
      }
    });
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'))
      .map((x) => x.label);
  }, [allRecords]);

  useEffect(() => {
    if (!isOpen) return;
    setNoteLabel(isEmptyGroup ? '' : groupNoteLabel);
    const preferredStaff =
      groupStaffNames.length === 1 && groupStaffNames[0].trim()
        ? groupStaffNames[0].trim()
        : staffOptions[0] || ADMIN_WAITING_POOL;
    setStaffName(preferredStaff);
    setViaInput(groupViaUids.length === 1 ? groupViaUids[0] : '');
    setPagesText('');
    setBmNote('');
    setStatus('Đề Xuất');
    setIsDoing(true);
    setIsSubmitting(false);
  }, [isOpen, groupNoteLabel, isEmptyGroup, groupStaffNames, groupViaUids, staffOptions]);

  const parsedVia = useMemo(() => parseQuickViaInput(viaInput), [viaInput]);
  const parsedPages = useMemo(() => parseQuickPageLines(pagesText), [pagesText]);

  const existingViaPageCount = useMemo(() => {
    if (!parsedVia.viaUid) return 0;
    const key = parsedVia.viaUid.trim().toLowerCase();
    return allRecords.filter(
      (r) => (r.viaUid || '').split('|')[0].trim().toLowerCase() === key
    ).length;
  }, [allRecords, parsedVia.viaUid]);

  const conflictingNote = useMemo(() => {
    if (!parsedVia.viaUid || !sanitizeViaAdminNote(noteLabel)) return null;
    return findConflictingNoteForVia(
      allRecords,
      parsedVia.viaUid,
      noteGroupSource,
      noteLabel
    );
  }, [allRecords, parsedVia.viaUid, noteGroupSource, noteLabel]);

  const canSubmit = parsedVia.viaUid.length > 0 && parsedPages.length > 0 && !isSubmitting;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const cleanNote = sanitizeViaAdminNote(noteLabel);
    const resolvedStaff = staffName.trim() || staffOptions[0] || ADMIN_WAITING_POOL;

    const recordsToCreate = buildNoteGroupPageRecords({
      staffName: resolvedStaff,
      viaUid: parsedVia.viaUid,
      fullVia: parsedVia.fullVia || undefined,
      pageLines: parsedPages,
      noteGroupSource,
      groupNoteLabel: cleanNote,
      bmNote,
      status,
      isDoing,
    });

    if (recordsToCreate.length === 0) return;

    setIsSubmitting(true);
    try {
      await onSubmit(recordsToCreate, {
        syncFullVia: parsedVia.fullVia || undefined,
        noteGroupSource,
        groupNoteLabel: cleanNote,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        id="quick-add-note-group-modal"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200"
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#2e7d32] text-white flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <ListPlus className="w-4 h-4 text-emerald-200 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                Thêm Nhanh Via &amp; Nhiều Page
              </h3>
              <p className="text-[11px] text-emerald-100 truncate">
                Tự động gán vào nhóm ghi chú và đồng bộ sang B4 Full Via
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleFormSubmit(e)} className="p-4 space-y-3.5 text-xs">
          {/* Group Note Banner */}
          <div
            className={`rounded-xl border p-2.5 space-y-1.5 ${
              themeBadgeClass || 'bg-slate-50 border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider opacity-85">
                <StickyNote className="w-3 h-3" />
                {noteGroupSource === 'admin' ? 'Nhóm ghi chú Admin' : 'Nhóm ghi chú Via'}
              </span>
              {!isEmptyGroup && (
                <span className="px-2 py-0.5 rounded-full bg-white/90 text-slate-900 text-[10px] font-black border border-current/15">
                  Tự động gắn nhóm
                </span>
              )}
            </div>
            <input
              type="text"
              id="quick-add-group-note-input"
              value={noteLabel}
              onChange={(e) => setNoteLabel(e.target.value)}
              placeholder="Để trống nếu chưa gán ghi chú nhóm (VD: PAGE CM5)"
              maxLength={500}
              className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-black text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          {/* Staff + Via UID */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label
                htmlFor="quick-add-group-staff"
                className="flex items-center gap-1 font-bold text-slate-700"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Nhân viên</span>
              </label>
              <select
                id="quick-add-group-staff"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 cursor-pointer"
              >
                {staffOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value={ADMIN_WAITING_POOL}>Kho Chờ Admin</option>
              </select>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label
                htmlFor="quick-add-group-via"
                className="flex items-center justify-between gap-2 font-bold text-slate-700"
              >
                <span className="inline-flex items-center gap-1">
                  <Key className="w-3.5 h-3.5 text-emerald-700" />
                  Via cầm Page <span className="text-rose-500">*</span>
                </span>
                {parsedVia.viaUid && existingViaPageCount > 0 && (
                  <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded-md tabular-nums">
                    Đang cầm {existingViaPageCount} Page
                  </span>
                )}
              </label>
              <input
                type="text"
                id="quick-add-group-via"
                required
                value={viaInput}
                onChange={(e) => setViaInput(e.target.value)}
                placeholder="UID hoặc dán UID|Pass|2FA|Mail|PassMail"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
            </div>
          </div>

          {/* Quick-pick existing Vias in this group */}
          {groupViaUids.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="text-[10.5px] font-bold text-slate-500">Via trong nhóm:</span>
              {groupViaUids.slice(0, 6).map((uid) => {
                const isSelected = parsedVia.viaUid.toLowerCase() === uid.toLowerCase();
                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => setViaInput(uid)}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono font-bold border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-emerald-50 hover:border-emerald-300'
                    }`}
                  >
                    {uid}
                  </button>
                );
              })}
            </div>
          )}

          {/* Parsed full Via credential badges */}
          {parsedVia.hasCredentials && (
            <div className="flex items-center flex-wrap gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10.5px] font-bold text-emerald-900">
              <span className="font-mono">{parsedVia.viaUid}</span>
              {parsedVia.pass && <span className="px-1.5 py-0.5 rounded bg-white border border-emerald-300">Pass ✓</span>}
              {parsedVia.twoFa && <span className="px-1.5 py-0.5 rounded bg-white border border-emerald-300">2FA ✓</span>}
              {parsedVia.email && <span className="px-1.5 py-0.5 rounded bg-white border border-emerald-300">Mail ✓</span>}
              {parsedVia.emailPass && <span className="px-1.5 py-0.5 rounded bg-white border border-emerald-300">PassMail ✓</span>}
            </div>
          )}

          {/* Conflicting note warning */}
          {conflictingNote && (
            <div className="flex items-start gap-2 px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Via <strong>{parsedVia.viaUid}</strong> đang thuộc nhóm{' '}
                <strong>&quot;{conflictingNote}&quot;</strong>. Khi thêm, ghi chú nhóm của toàn bộ
                các Page thuộc Via này sẽ đồng bộ sang <strong>&quot;{sanitizeViaAdminNote(noteLabel)}&quot;</strong>.
              </span>
            </div>
          )}

          {/* Multi-Page List Textarea */}
          <div className="space-y-1">
            <label
              htmlFor="quick-add-group-pages"
              className="flex items-center justify-between gap-2 font-bold text-slate-700"
            >
              <span className="inline-flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-emerald-700" />
                Danh sách Page (mỗi dòng 1 Page) <span className="text-rose-500">*</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-black tabular-nums ${
                  parsedPages.length > 0
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
              >
                {parsedPages.length} Page
              </span>
            </label>
            <textarea
              id="quick-add-group-pages"
              required
              rows={5}
              value={pagesText}
              onChange={(e) => setPagesText(e.target.value)}
              placeholder={
                'Hỗ trợ 3 cách nhập (mỗi dòng 1 Page):\nMovie Fan Active\nCinema Hub | https://www.facebook.com/cinemahub\nhttps://www.facebook.com/profile.php?id=1000...'
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 leading-relaxed focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          {/* Optional Compact Row: Status + Progress + BM */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="quick-add-group-status" className="block font-bold text-slate-700">
                Trạng thái
              </label>
              <select
                id="quick-add-group-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PageStatus)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer"
              >
                {PAGE_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="quick-add-group-progress" className="block font-bold text-slate-700">
                Tiến độ
              </label>
              <select
                id="quick-add-group-progress"
                value={isDoing ? 'doing' : 'not_doing'}
                onChange={(e) => setIsDoing(e.target.value === 'doing')}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer"
              >
                <option value="doing">Đang làm</option>
                <option value="not_doing">Không làm</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="quick-add-group-bm" className="block font-bold text-slate-700">
                Ghi chú BM
              </label>
              <input
                type="text"
                id="quick-add-group-bm"
                list="quick-add-bm-options"
                value={bmNote}
                onChange={(e) => setBmNote(e.target.value)}
                placeholder="Tùy chọn..."
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400"
              />
              <datalist id="quick-add-bm-options">
                {existingBmOptions.slice(0, 40).map((bm) => (
                  <option key={bm} value={bm} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              id="btn-confirm-quick-add-note-group"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {isSubmitting
                  ? 'Đang thêm...'
                  : parsedPages.length > 0
                  ? `Thêm ${parsedPages.length} Page & Via`
                  : 'Thêm Page & Via'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
