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
  children,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!selectedKey) return;
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selectedKey]);

  return (
    <section
      ref={panelRef}
      aria-label={ariaLabel}
      className="bg-white rounded-xl border border-slate-200 overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
            {metadata}
          </div>
          <h2 className="text-lg font-bold text-slate-900 leading-snug">{title}</h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {extraActions}

          {canEditStatus && onToggleEditStatus ? (
            <button
              type="button"
              onClick={onToggleEditStatus}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{deleteLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de detalle"
            title="Cerrar detalle"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Status / Notes / Pictures Form */}
      {canEditStatus && isEditingStatus && editForm && (
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/50">{editForm}</div>
      )}

      {/* Detail Body */}
      <div className="p-6 space-y-6">{children}</div>
    </section>
  );
};
