import React, { useEffect, useRef } from 'react';
import { SlidersHorizontal, Trash2, X } from 'lucide-react';

interface DetailPanelShellProps {
  selectedKey: string;
  ariaLabel: string;
  title: string;
  metadata: React.ReactNode;
  accentColor?: string;
  canEditStatus?: boolean;
  isEditingStatus?: boolean;
  onToggleEditStatus?: () => void;
  editButtonLabel?: string;
  editButtonIcon?: React.ReactNode;
  extraActions?: React.ReactNode;
  readOnlyHint?: string;
  canDelete?: boolean;
  onDelete?: () => void;
  deleteLabel?: string;
  onClose: () => void;
  editForm?: React.ReactNode;
  mobileOnly?: boolean;
  children: React.ReactNode;
}

export const DetailPanelShell: React.FC<DetailPanelShellProps> = ({
  selectedKey,
  ariaLabel,
  title,
  metadata,
  accentColor,
  canEditStatus = false,
  isEditingStatus = false,
  onToggleEditStatus,
  editButtonLabel = 'Cambiar estado',
  editButtonIcon,
  extraActions,
  readOnlyHint,
  canDelete = false,
  onDelete,
  deleteLabel = 'Eliminar',
  onClose,
  editForm,
  mobileOnly = false,
  children,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!selectedKey) return;
    if (!window.matchMedia('(max-width: 767px)').matches) {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedKey]);

  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    let scrollLocked = false;
    let previousOverflow = '';

    const syncScrollLock = () => {
      if (mql.matches && !scrollLocked) {
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        scrollLocked = true;
      } else if (!mql.matches && scrollLocked) {
        document.body.style.overflow = previousOverflow;
        scrollLocked = false;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mql.matches) {
        onCloseRef.current();
      }
    };

    syncScrollLock();
    mql.addEventListener('change', syncScrollLock);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      mql.removeEventListener('change', syncScrollLock);
      window.removeEventListener('keydown', handleKeyDown);
      if (scrollLocked) {
        document.body.style.overflow = previousOverflow;
      }
    };
  }, [selectedKey]);

  const hasActions = Boolean(
    extraActions || (canEditStatus && onToggleEditStatus) || readOnlyHint || (canDelete && onDelete)
  );

  return (
    <div
      className={`${
        mobileOnly ? 'md:hidden' : 'md:static md:inset-auto md:z-auto md:block'
      } fixed inset-0 z-50 flex items-end justify-center`}
    >
      {/* Mobile Backdrop Scrim */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] md:hidden"
      />

      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className="relative z-10 w-full bg-white rounded-t-2xl md:rounded-xl border-t md:border border-slate-200 shadow-2xl md:shadow-none max-h-[88dvh] md:max-h-none flex flex-col overflow-hidden"
      >
        {/* Mobile Sheet Grab Handle */}
        <div className="md:hidden bg-slate-50/70 pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Header Bar */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 bg-slate-50/70 shrink-0 space-y-3 md:space-y-0 md:flex md:items-start md:justify-between md:gap-4">
          <div className="flex items-start justify-between gap-2 min-w-0 flex-1">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-xs text-slate-500">
                {metadata}
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug break-words">
                {title}
              </h2>
            </div>

            {/* Mobile Close Button (always pinned top-right of sheet header) */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de detalle"
              title="Cerrar detalle"
              className="md:hidden inline-flex items-center justify-center h-11 w-11 -mt-1.5 -mr-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition-colors shrink-0 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div
            className={`${
              hasActions ? 'flex' : 'hidden md:flex'
            } items-center gap-2 flex-wrap shrink-0`}
          >
            {extraActions}

            {canEditStatus && onToggleEditStatus ? (
              <button
                type="button"
                onClick={onToggleEditStatus}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[40px] md:min-h-0 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isEditingStatus
                    ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    : 'text-white hover:opacity-90'
                }`}
                style={
                  !isEditingStatus
                    ? { backgroundColor: accentColor || '#0f172a' }
                    : undefined
                }
              >
                {editButtonIcon ?? <SlidersHorizontal className="h-3.5 w-3.5" />}
                <span>{isEditingStatus ? 'Cerrar edición' : editButtonLabel}</span>
              </button>
            ) : readOnlyHint ? (
              <span className="text-xs text-slate-500">{readOnlyHint}</span>
            ) : null}

            {canDelete && onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] md:min-h-0 py-2 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deleteLabel}</span>
              </button>
            )}

            {/* Desktop Close Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de detalle"
              title="Cerrar detalle"
              className="hidden md:inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Sheet Content (on mobile) / Normal Flow (on desktop) */}
        <div className="flex-1 overflow-y-auto overscroll-contain md:overflow-visible">
          {/* Collapsible Status / Notes / Pictures Form */}
          {canEditStatus && isEditingStatus && editForm && (
            <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 bg-slate-50/50">
              {editForm}
            </div>
          )}

          {/* Detail Body */}
          <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 pb-8 md:pb-6">{children}</div>
        </div>
      </section>
    </div>
  );
};
