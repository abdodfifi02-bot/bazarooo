import React from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';

export function NotificationsView() {
  const { user, lang, t, notifications, refreshNotifications, navigate } = useApp();

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-sm text-neutral-600">
          {lang === 'ar' ? 'سجّل الدخول لعرض إشعاراتك' : 'Sign in to view notifications'}
        </p>
        <button
          type="button"
          onClick={() => navigate('auth')}
          className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-sm font-semibold cursor-pointer"
        >
          {t.nav.login}
        </button>
      </div>
    );
  }

  const markRead = async (id: string) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await refreshNotifications();
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
    await refreshNotifications();
  };

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-extrabold text-[#111111] flex items-center gap-2">
          <Bell className="w-6 h-6 text-[#FF5A1F]" />
          <span>{t.nav.notifications}</span>
        </h1>
        {notifications.some((n) => !n.is_read) && (
          <button
            type="button"
            onClick={markAllRead}
            className="px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-neutral-100 cursor-pointer"
          >
            <CheckCheck className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
          {t.common.noResults}
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-5 rounded-2xl border flex items-start justify-between gap-4 ${
                n.is_read
                  ? 'bg-white border-neutral-200'
                  : 'bg-orange-50/50 border-orange-200'
              }`}
            >
              <div>
                <p className="text-sm font-bold text-[#111111]">
                  {getLocalizedText(lang, n.title_ar, n.title_fr, n.title_en)}
                </p>
                <p className="text-sm text-neutral-600 mt-1">
                  {getLocalizedText(lang, n.body_ar, n.body_fr, n.body_en)}
                </p>
                <p className="text-xs text-neutral-400 font-mono-num mt-2">
                  {n.created_at.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              {!n.is_read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'تمت القراءة' : 'Mark read'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
