import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { ReportTargetType } from '../shared/types';

export interface ReportTarget {
  targetType: ReportTargetType;
  targetId: string;
  label: string;
}

export function ReportModal({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const { t, pushToast } = useApp();
  const [reasonKey, setReasonKey] = useState<'spam' | 'fake' | 'scam' | 'inappropriate' | 'other'>('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          target_type: target.targetType,
          target_id: target.targetId,
          reason: t.reports.reasons[reasonKey],
          details: details.trim(),
        }),
      });
      pushToast(t.reports.successToast, 'success');
      setDetails('');
      onClose();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.reports.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white text-[#111111] rounded-t-3xl sm:rounded-2xl p-6 space-y-4 shadow-2xl border border-neutral-200"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.reports.title}</span>
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5 truncate">{target.label}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="w-9 h-9 rounded-lg hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-neutral-600">{t.reports.subtitle}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-neutral-700">{t.reports.reasonLabel}</label>
            <div className="space-y-1.5">
              {(['spam', 'fake', 'scam', 'inappropriate', 'other'] as const).map((key) => (
                <label
                  key={key}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    reasonKey === key
                      ? 'border-[#FF5A1F] bg-orange-50/70 text-[#111111]'
                      : 'border-neutral-200 hover:bg-neutral-50 text-neutral-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    checked={reasonKey === key}
                    onChange={() => setReasonKey(key)}
                    className="accent-[#FF5A1F]"
                  />
                  <span>{t.reports.reasons[key]}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              {t.reports.detailsLabel}
            </label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder={t.reports.detailsPlaceholder}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-neutral-300 text-xs font-bold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {submitting ? t.common.loading : t.reports.submitBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
