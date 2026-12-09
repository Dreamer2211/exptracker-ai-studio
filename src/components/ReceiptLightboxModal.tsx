import React, { useEffect } from 'react';
import { Download, FileImage, X } from 'lucide-react';
import type { AttachmentRecord } from '../types';

interface ReceiptLightboxModalProps {
  attachment: AttachmentRecord | null;
  title?: string;
  onClose: () => void;
}

export const ReceiptLightboxModal: React.FC<ReceiptLightboxModalProps> = ({
  attachment,
  title = 'Receipt / Challan Photo',
  onClose,
}) => {
  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const sizeKb = Math.max(1, Math.round((attachment.sizeBytes || 0) / 1024));

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = attachment.dataUrl;
    a.download = `exptracker_${attachment.parentType}_${attachment.id.slice(0, 8)}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 z-[70] flex flex-col bg-slate-950/92 backdrop-blur-md text-white pt-safe-header pb-safe"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <FileImage className="w-5 h-5 text-teal-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">{title}</p>
            <p className="text-[11px] font-mono text-slate-400">
              {attachment.width}×{attachment.height} · ~{sizeKb} KB JPEG
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo preview"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
        <img
          src={attachment.dataUrl}
          alt={title}
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-[82vh] rounded-2xl shadow-2xl object-contain border border-white/10 bg-slate-900"
        />
      </div>
    </div>
  );
};
