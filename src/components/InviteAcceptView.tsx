import React, { useEffect, useState } from 'react';
import { Briefcase, CheckCircle2, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { EMPLOYEE_PERMISSION_LABELS, EMPLOYEE_ROLE_PRESET_PERMISSIONS } from '../shared/rbac';
import type { EmployeePermission, EmployeeProfile, EmployeeRolePreset, Profile } from '../shared/types';

interface InvitationMeta {
  id: string;
  email: string;
  full_name: string;
  department: string;
  job_title: string;
  preset_role: EmployeeRolePreset;
  permissions: EmployeePermission[];
  expires_at: string;
}

export function InviteAcceptView() {
  const { inviteToken, lang, t, setUser, navigate, pushToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [invitation, setInvitation] = useState<InvitationMeta | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!inviteToken) {
      setLoading(false);
      setErrorMsg(lang === 'ar' ? 'رمز الدعوة مفقود' : 'Invitation token is missing');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    apiFetch<{ invitation: InvitationMeta }>(`/api/invites/${encodeURIComponent(inviteToken)}`)
      .then((res) => {
        setInvitation(res.invitation);
        setFullName(res.invitation.full_name || '');
      })
      .catch((err: any) => {
        setErrorMsg(err?.message || (lang === 'ar' ? 'رابط الدعوة غير صالح أو منتهي الصلاحية' : 'Invalid or expired invitation'));
      })
      .finally(() => setLoading(false));
  }, [inviteToken, lang]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    if (password.length < 8) {
      pushToast(
        lang === 'ar' ? 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل' : 'Password must be at least 8 characters',
        'error'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: Profile; employeeProfile: EmployeeProfile; token: string }>(
        `/api/invites/${encodeURIComponent(inviteToken)}/accept`,
        {
          method: 'POST',
          body: JSON.stringify({
            password,
            full_name: fullName.trim() || undefined,
            phone: phone.trim() || undefined,
          }),
        }
      );
      setUser(res.user, res.token, { employeeProfile: res.employeeProfile });
      pushToast(
        lang === 'ar' ? 'تم تفعيل حساب الموظف بنجاح' : 'Employee account activated successfully',
        'success'
      );
      navigate('employee');
    } catch (err: any) {
      pushToast(err?.message || 'Failed to accept invitation', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center text-sm text-neutral-500">
        {t.common.loading}
      </div>
    );
  }

  if (errorMsg || !invitation) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-extrabold text-[#111111]">
            {lang === 'ar' ? 'تعذر التحقق من الدعوة' : 'Invitation Unavailable'}
          </h1>
          <p className="text-sm text-neutral-600">{errorMsg}</p>
          <button
            type="button"
            onClick={() => navigate('auth')}
            className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
          >
            {t.nav.login}
          </button>
        </div>
      </div>
    );
  }

  const presetDef = EMPLOYEE_ROLE_PRESET_PERMISSIONS[invitation.preset_role];
  const presetLabel = presetDef
    ? lang === 'ar'
      ? presetDef.name_ar
      : lang === 'fr'
        ? presetDef.name_fr
        : presetDef.name_en
    : invitation.preset_role;

  return (
    <div className="max-w-xl mx-auto px-4 py-10 pb-24 lg:pb-16">
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 md:p-8 space-y-6 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#111111] text-white flex items-center justify-center shrink-0">
            <Briefcase className="w-6 h-6 text-[#FF5A1F]" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#FF5A1F]">BAZAROOO · {lang === 'ar' ? 'دعوة فريق العمل' : 'Team Invitation'}</p>
            <h1 className="text-xl md:text-2xl font-extrabold text-[#111111] mt-0.5">
              {lang === 'ar' ? 'تفعيل حساب الموظف' : 'Activate Employee Account'}
            </h1>
            <p className="text-xs text-neutral-500 mt-1 font-mono-num" dir="ltr">
              {invitation.email} · {presetLabel}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#111111] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#FF5A1F]" />
              <span>{lang === 'ar' ? 'الصلاحيات الممنوحة' : 'Assigned Permissions'}</span>
            </span>
            {invitation.department && (
              <span className="text-neutral-500">
                {invitation.department}
                {invitation.job_title ? ` · ${invitation.job_title}` : ''}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {invitation.permissions.map((perm) => {
              const pLabel = EMPLOYEE_PERMISSION_LABELS[perm];
              return (
                <div key={perm} className="flex items-center gap-1.5 text-xs text-neutral-700">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{pLabel ? pLabel[lang] || pLabel.en : perm}</span>
                </div>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleAccept} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {lang === 'ar' ? 'رقم الهاتف (اختياري)' : 'Phone (Optional)'}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+212..."
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-mono-num text-start"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">
              {lang === 'ar' ? 'تعيين كلمة المرور (8 أحرف على الأقل)' : 'Create Password (min 8 chars)'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                data-testid="invite-password-input"
                className="w-full px-3.5 pe-11 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                className="absolute inset-y-0 end-0 px-3 flex items-center text-neutral-500 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            data-testid="accept-invite-btn"
            className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold cursor-pointer transition-colors disabled:opacity-60"
          >
            {submitting
              ? t.common.loading
              : lang === 'ar'
                ? 'قبول الدعوة والدخول لبوابة العمل'
                : 'Accept Invitation & Enter Portal'}
          </button>
        </form>
      </div>
    </div>
  );
}
