import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  FileUp,
  Landmark,
  Lock,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { isAdminUser, isMerchantUser } from '../shared/rbac';
import { formatMoney, getCountryFlagEmoji, resolvePlanPricingForCountry } from '../shared/rules';
import type { BankAccount, BillingInterval, MaskedBankAccount, SubscriptionPlan } from '../shared/types';
import { ProductImage } from './ProductImage';

export function BankIconBadge({
  bank,
  size = 'md',
}: {
  bank: Pick<MaskedBankAccount, 'bank_name' | 'logo_url'>;
  size?: 'md' | 'lg';
}) {
  const boxClass = size === 'lg' ? 'w-14 h-14 rounded-2xl p-2' : 'w-11 h-11 rounded-xl p-1.5';
  if (bank.logo_url) {
    return (
      <div
        className={`${boxClass} overflow-hidden bg-white border border-neutral-200 shrink-0 flex items-center justify-center shadow-2xs`}
      >
        <ProductImage src={bank.logo_url} alt={bank.bank_name} className="w-full h-full object-contain" />
      </div>
    );
  }
  return (
    <div
      className={`${boxClass} bg-neutral-100 border border-neutral-200 shrink-0 flex items-center justify-center text-[#111111]`}
    >
      <Landmark className={size === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} strokeWidth={1.75} />
    </div>
  );
}

function PayPalOfficialLogo() {
  return (
    <div className="inline-flex items-center gap-2 select-none" aria-label="PayPal">
      <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
        <path
          d="M11.6 5.2h8.6c4.1 0 6.5 2 5.9 6-.7 4.6-4.1 7.2-8.7 7.2h-2.4c-.6 0-1.1.4-1.2 1l-1 6.4c-.1.4-.4.7-.9.7H8.1c-.5 0-.8-.4-.7-.9L10.3 6.3c.1-.6.7-1.1 1.3-1.1z"
          fill="#003087"
        />
        <path
          d="M14.7 10.6h6.9c3.4 0 5.4 1.6 4.9 4.9-.6 3.8-3.4 6-7.3 6h-2.1c-.5 0-1 .4-1.1.9l-.9 5.3c-.1.4-.4.6-.8.6h-3.1c-.4 0-.7-.4-.6-.8l2.6-15.8c.1-.6.6-1.1 1.5-1.1z"
          fill="#0079C1"
          fillOpacity="0.88"
        />
      </svg>
      <span className="text-xl font-extrabold tracking-tight">
        <span className="text-[#003087]">Pay</span>
        <span className="text-[#0079C1]">Pal</span>
      </span>
    </div>
  );
}

type CheckoutStep = 'method' | 'bank_grid' | 'bank_details' | 'paypal';

export function PlansAndCheckoutView({
  onSubscribed,
}: {
  onSubscribed?: () => void;
}) {
  const { user, lang, isRtl, t, bootstrap, selectedCountry, selectedPlanId, navigate, pushToast } = useApp();
  const plans = bootstrap?.plans || [];
  const banks = bootstrap?.banks || [];
  const countries = bootstrap?.countries || [];
  const currencies = bootstrap?.currencies || [];
  const paypalConfigured = Boolean(bootstrap?.paypalStatus?.configured);
  const targetCountryCode =
    user?.country_code ||
    (selectedCountry && selectedCountry !== 'all' ? selectedCountry : bootstrap?.settings?.default_country_code || 'MA');

  const [chosenPlanId, setChosenPlanId] = useState<string>(selectedPlanId || plans[1]?.id || plans[0]?.id || '');
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('monthly');
  const [step, setStep] = useState<CheckoutStep>('method');
  // Privacy rule: start unselected so full RIB/IBAN are only loaded on explicit bank selection
  const [destBankId, setDestBankId] = useState<string>('');
  const [revealedBank, setRevealedBank] = useState<BankAccount | null>(null);
  const [revealingBank, setRevealingBank] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [sendingBank, setSendingBank] = useState('');
  const [amountValue, setAmountValue] = useState('');
  const [reference, setReference] = useState('');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (selectedPlanId) setChosenPlanId(selectedPlanId);
    else if (!chosenPlanId && plans.length > 0) setChosenPlanId(plans[1]?.id || plans[0].id);
  }, [selectedPlanId, plans, chosenPlanId]);

  const activePlan: SubscriptionPlan | undefined = plans.find((p) => p.id === chosenPlanId) || plans[0];
  const activeMaskedBank: MaskedBankAccount | undefined = banks.find((b) => b.id === destBankId);
  const activeCharge = activePlan
    ? resolvePlanPricingForCountry(activePlan, targetCountryCode, countries, billingInterval)
    : {
        countryCode: targetCountryCode,
        currencyCode: bootstrap?.settings?.default_currency || 'MAD',
        monthlyPrice: 0,
        annualPrice: 0,
        amount: 0,
        trialDays: 0,
        durationDays: 30,
        billingInterval,
        isCountrySpecific: false,
      };
  const planCur = activeCharge.currencyCode || bootstrap?.settings?.default_currency || 'MAD';

  useEffect(() => {
    if (activePlan) {
      const resolved = resolvePlanPricingForCountry(activePlan, targetCountryCode, countries, billingInterval);
      setAmountValue(String(resolved.amount));
    }
  }, [activePlan, billingInterval, targetCountryCode, countries]);

  // Live file preview URL lifecycle management
  useEffect(() => {
    if (!proofFile) {
      setProofPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(proofFile);
    setProofPreviewUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [proofFile]);

  const handleSelectBank = async (bankId: string) => {
    setDestBankId(bankId);
    setRevealedBank(null);
    setCopiedField(null);
    setStep('bank_details');
    if (!user || (!isMerchantUser(user) && !isAdminUser(user))) {
      return;
    }
    setRevealingBank(true);
    try {
      const res = await apiFetch<{ bank: BankAccount }>(`/api/seller/bank-accounts/${bankId}/instructions`);
      setRevealedBank(res.bank);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setRevealingBank(false);
    }
  };

  const handleCopyAccount = async (field: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      pushToast(t.plans.accountCopiedSuccess, 'success');
      setTimeout(() => setCopiedField(null), 3000);
    } catch {
      setCopiedField(field);
      pushToast(val, 'info');
    }
  };

  const handleBankTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('auth');
      return;
    }
    if (!isMerchantUser(user) && !isAdminUser(user)) {
      pushToast(
        lang === 'ar'
          ? 'يلزم حساب تاجر للاشتراك في الباقات'
          : 'A Merchant account is required to subscribe',
        'error'
      );
      return;
    }
    if (!activePlan) return;
    if (!destBankId) {
      pushToast(t.plans.selectDestBank, 'error');
      return;
    }
    if (!proofFile) {
      pushToast(
        lang === 'ar' ? 'يرجى إرفاق صورة أو ملف PDF لوصل التحويل' : 'Please upload a payment proof file',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('plan_id', activePlan.id);
      formData.append('billing_interval', billingInterval);
      formData.append('destination_bank_id', destBankId);
      formData.append('transfer_amount', amountValue);
      formData.append('transfer_reference', reference);
      formData.append('transfer_date', transferDate);
      formData.append('sending_bank', sendingBank);
      formData.append('notes', notes);
      formData.append('proof', proofFile);

      await apiFetch('/api/seller/subscriptions/bank-transfer', {
        method: 'POST',
        body: formData,
      });

      pushToast(
        lang === 'ar'
          ? 'تم إرسال طلب التحويل البنكي بنجاح (الحالة: قيد المراجعة)'
          : 'Bank transfer submitted (Status: Pending verification)',
        'success'
      );
      setReference('');
      setNotes('');
      setProofFile(null);
      if (onSubscribed) onSubscribed();
      else navigate('seller');
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayPalCheckout = async () => {
    if (!user) {
      navigate('auth');
      return;
    }
    if (!activePlan) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ approvalUrl: string }>('/api/seller/subscriptions/paypal/create', {
        method: 'POST',
        body: JSON.stringify({ plan_id: activePlan.id, billing_interval: billingInterval }),
      });
      if (res.approvalUrl) {
        window.location.assign(res.approvalUrl);
      }
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const BackArrow = isRtl ? ArrowRight : ArrowLeft;
  const primaryAccountNumber = revealedBank?.iban || revealedBank?.rib || '';

  return (
    <div className="bg-[#F6F7F9] min-h-[calc(100dvh-4rem)]">
      <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16 space-y-10">
        {/* Fintech Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[#FF5A1F]">
              BAZAROOO PAY
            </p>
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#111111] mt-1">
              {t.plans.title}
            </h1>
            <p className="text-sm text-neutral-500 mt-1">{t.plans.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex p-1 rounded-2xl bg-white border border-neutral-200 shadow-2xs"
            >
              <button
                type="button"
                data-testid="billing-monthly-btn"
                onClick={() => setBillingInterval('monthly')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  billingInterval === 'monthly'
                    ? 'bg-[#111111] text-white'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'ar' ? 'اشتراك شهري' : lang === 'fr' ? 'Mensuel' : 'Monthly'}
              </button>
              <button
                type="button"
                data-testid="billing-annual-btn"
                onClick={() => setBillingInterval('annual')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  billingInterval === 'annual'
                    ? 'bg-[#FF5A1F] text-white'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'ar' ? 'اشتراك سنوي' : lang === 'fr' ? 'Annuel' : 'Annual'}
              </button>
            </div>

            {activePlan && (
              <div className="px-4 py-3 rounded-2xl bg-white border border-neutral-200 flex items-center gap-4 shadow-2xs">
                <div>
                  <p className="text-[11px] text-neutral-500">
                    {lang === 'ar' ? 'الباقة المختارة' : lang === 'fr' ? 'Forfait' : 'Selected Plan'}
                  </p>
                  <p className="text-sm font-extrabold text-[#111111]">
                    {getLocalizedText(lang, activePlan.name_ar, activePlan.name_fr, activePlan.name_en)}
                  </p>
                </div>
                <div className="h-7 w-px bg-neutral-200" />
                <p className="text-lg font-extrabold text-[#FF5A1F] font-mono-num">
                  {formatMoney(activeCharge.amount, planCur, currencies, lang)}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Database Plans */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((plan) => {
            const isSelected = activePlan?.id === plan.id;
            const features =
              lang === 'fr' ? plan.features_fr : lang === 'en' ? plan.features_en : plan.features_ar;
            const planCharge = resolvePlanPricingForCountry(plan, targetCountryCode, countries, billingInterval);
            const cur = planCharge.currencyCode;
            return (
              <div
                key={plan.id}
                className={`rounded-3xl p-6 flex flex-col justify-between transition-all ${
                  isSelected
                    ? 'bg-[#111111] text-white border-2 border-[#FF5A1F] shadow-xl'
                    : 'bg-white text-[#111111] border border-neutral-200 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-extrabold">
                      {getLocalizedText(lang, plan.name_ar, plan.name_fr, plan.name_en)}
                    </h2>
                    <span className="text-xs font-mono-num text-[#FF5A1F] font-bold">{plan.code}</span>
                  </div>
                  <p className={`text-xs mt-1 ${isSelected ? 'text-neutral-300' : 'text-neutral-500'}`}>
                    {getLocalizedText(lang, plan.tagline_ar, plan.tagline_fr, plan.tagline_en)}
                  </p>

                  {planCharge.trialDays > 0 && (
                    <p className="mt-2 inline-block px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 text-[11px] font-bold">
                      {lang === 'ar'
                        ? `تجربة مجانية ${planCharge.trialDays} يوم`
                        : `${planCharge.trialDays}-day Free Trial`}
                    </p>
                  )}

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-4xl font-extrabold font-mono-num">
                      {formatMoney(planCharge.amount, cur, currencies, lang)}
                    </span>
                    <span className={`text-xs ${isSelected ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      {billingInterval === 'annual'
                        ? lang === 'ar'
                          ? '/ سنة (365d)'
                          : lang === 'fr'
                            ? '/ an (365d)'
                            : '/ year (365d)'
                        : `${t.common.perMonth} (${planCharge.durationDays}d)`}
                    </span>
                  </div>

                  <ul className="mt-6 space-y-2.5">
                    {features.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <Check className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setChosenPlanId(plan.id)}
                  className={`mt-6 w-full py-3 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#FF5A1F] text-white'
                      : 'bg-neutral-100 text-[#111111] hover:bg-[#111111] hover:text-white'
                  }`}
                >
                  {isSelected
                    ? lang === 'ar'
                      ? 'الباقة المختارة'
                      : lang === 'fr'
                        ? 'Forfait sélectionné'
                        : 'Selected Plan'
                    : lang === 'ar'
                      ? 'اختيار الباقة'
                      : lang === 'fr'
                        ? 'Choisir ce forfait'
                        : 'Select Plan'}
                </button>
              </div>
            );
          })}
        </div>

        {/* Premium Fintech Checkout Wizard */}
        {activePlan && (
          <section className="bg-white rounded-3xl border border-neutral-200 p-5 md:p-8 shadow-sm space-y-6">
            {/* Step Progress Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-neutral-100">
              <div className="flex items-center gap-3">
                {step !== 'method' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (step === 'bank_details') setStep('bank_grid');
                      else setStep('method');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-bold text-[#111111] cursor-pointer"
                  >
                    <BackArrow className="w-4 h-4" />
                    <span>
                      {step === 'bank_details' ? t.plans.backToBanks : t.plans.backToMethods}
                    </span>
                  </button>
                )}
                <div>
                  <h2 className="text-xl font-extrabold text-[#111111]">
                    {step === 'method'
                      ? t.plans.chooseMethodTitle
                      : step === 'bank_grid'
                        ? t.plans.chooseBankTitle
                        : step === 'paypal'
                          ? t.plans.choosePaypal
                          : activeMaskedBank?.bank_name || t.plans.bankTransferTitle}
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {step === 'bank_grid'
                      ? t.plans.chooseBankSubtitle
                      : t.plans.pendingNotice}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold">
                <span
                  className={`px-2.5 py-1 rounded-lg ${
                    step === 'method' ? 'bg-[#111111] text-white' : 'bg-neutral-100 text-neutral-500'
                  }`}
                >
                  1. {lang === 'ar' ? 'الطريقة' : 'Method'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-lg ${
                    step === 'bank_grid' || step === 'paypal'
                      ? 'bg-[#111111] text-white'
                      : 'bg-neutral-100 text-neutral-500'
                  }`}
                >
                  2. {lang === 'ar' ? 'الحساب' : 'Provider'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-lg ${
                    step === 'bank_details'
                      ? 'bg-[#FF5A1F] text-white'
                      : 'bg-neutral-100 text-neutral-500'
                  }`}
                >
                  3. {lang === 'ar' ? 'التفاصيل والوصل' : 'Proof'}
                </span>
              </div>
            </div>

            {/* STEP 1: Payment Method Selection ("اختر طريقة الدفع") */}
            {step === 'method' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Card 1 — PayPal */}
                <div className="rounded-2xl border border-neutral-200 hover:border-[#0079C1] p-6 flex flex-col justify-between gap-6 bg-[#FAFBFD] transition-colors">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <PayPalOfficialLogo />
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                          paypalConfigured
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {paypalConfigured
                          ? lang === 'ar' ? 'متاح الآن' : 'Active'
                          : lang === 'ar' ? 'يتطلب إعداداً' : 'Config required'}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#111111]">
                      {lang === 'ar'
                        ? 'دفع إلكتروني دولي فوري عبر حساب PayPal أو البطاقة البنكية المرتبطة'
                        : lang === 'fr'
                          ? 'Paiement international instantané via compte PayPal ou carte liée'
                          : 'Instant international checkout via PayPal account or linked card'}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {lang === 'ar'
                        ? `العملة المعتمدة للباقة: ${planCur} · يتم التحقق من الدفع تلقائياً عبر خادم PayPal.`
                        : `Plan currency: ${planCur} · Verified server-side via PayPal REST API v2.`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStep('paypal')}
                    className="w-full py-3 rounded-xl bg-[#003087] hover:bg-[#002366] text-white text-sm font-bold cursor-pointer transition-colors"
                  >
                    {t.plans.choosePaypal}
                  </button>
                </div>

                {/* Card 2 — Bank Transfer ("التحويل البنكي") */}
                <div className="rounded-2xl border-2 border-[#FF5A1F]/40 hover:border-[#FF5A1F] p-6 flex flex-col justify-between gap-6 bg-white transition-colors">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="w-11 h-11 rounded-xl bg-[#FF5A1F]/10 text-[#FF5A1F] flex items-center justify-center">
                          <Landmark className="w-6 h-6" />
                        </span>
                        <span className="text-lg font-extrabold text-[#111111]">
                          {t.plans.bankTransferTitle}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold font-mono-num px-2.5 py-1 rounded-lg bg-neutral-100 text-[#111111]">
                        {banks.length} {lang === 'ar' ? 'بنوك متاحة' : 'Banks'}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#111111]">
                      {lang === 'ar'
                        ? 'تحويل مباشر عبر الحساب البنكي المحلي أو الدولي (RIB / IBAN / SWIFT)'
                        : lang === 'fr'
                          ? 'Virement bancaire direct local ou international (RIB / IBAN / SWIFT)'
                          : 'Direct local or international bank transfer (RIB / IBAN / SWIFT)'}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {t.plans.bankDisclaimer}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStep('bank_grid')}
                    className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold cursor-pointer transition-colors"
                  >
                    {t.plans.chooseBank}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2A: PayPal Checkout Step */}
            {step === 'paypal' && (
              <div className="max-w-2xl mx-auto space-y-5 py-2">
                <div className="p-6 rounded-2xl bg-[#FAFBFD] border border-neutral-200 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <PayPalOfficialLogo />
                    <span className="text-xl font-extrabold font-mono-num text-[#111111]">
                      {formatMoney(activeCharge.amount, planCur, currencies, lang)}
                    </span>
                  </div>

                  {!paypalConfigured ? (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-3">
                      <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold">
                          {lang === 'ar'
                            ? 'بوابة PayPal غير مهيأة بعد'
                            : lang === 'fr'
                              ? 'PayPal non configuré'
                              : 'PayPal is not configured'}
                        </p>
                        <p className="text-xs mt-1 leading-relaxed">{t.plans.paypalNotConfigured}</p>
                        <button
                          type="button"
                          onClick={() => setStep('bank_grid')}
                          className="mt-3 px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                        >
                          {t.plans.chooseBank}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <p className="text-xs text-neutral-600">
                        {lang === 'ar'
                          ? 'سيتم تحويلك إلى بوابة PayPal الرسمية، ولن يتم تفعيل الاشتراك إلا بعد تأكيد الخادم لعملية الدفع.'
                          : 'You will be redirected to PayPal. Subscription activates only after verified server-side capture.'}
                      </p>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handlePayPalCheckout}
                        className="w-full py-3.5 rounded-xl bg-[#003087] hover:bg-[#002366] text-white text-sm font-bold cursor-pointer"
                      >
                        {submitting ? t.common.loading : t.plans.choosePaypal}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 2B: Bank Selection Card Grid ("اختر البنك الذي يناسبك") */}
            {step === 'bank_grid' && (
              <div className="space-y-5">
                {banks.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-neutral-50 border border-neutral-200 text-center text-sm text-neutral-600">
                    {t.common.noResults}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {banks.map((b) => {
                      const isPicked = destBankId === b.id;
                      return (
                        <div
                          key={b.id}
                          onClick={() => handleSelectBank(b.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectBank(b.id);
                            }
                          }}
                          className={`group rounded-2xl p-5 flex flex-col justify-between gap-4 border-2 transition-all cursor-pointer text-start ${
                            isPicked
                              ? 'border-[#FF5A1F] bg-orange-50/40 shadow-md'
                              : 'border-neutral-200 bg-white hover:border-[#FF5A1F]/70 hover:shadow-sm'
                          }`}
                        >
                          <div className="space-y-3.5">
                            <div className="flex items-start justify-between gap-3">
                              <BankIconBadge bank={b} size="lg" />
                              <div className="flex items-center gap-1.5">
                                <span className="px-2.5 py-1 rounded-lg bg-neutral-100 text-xs font-bold font-mono-num text-[#111111]">
                                  {getCountryFlagEmoji(b.country_code)} {b.country_code}
                                </span>
                                <span className="px-2 py-1 rounded-lg bg-neutral-100 text-xs font-bold font-mono-num text-neutral-700">
                                  {b.currency_code}
                                </span>
                                {isPicked && (
                                  <span className="w-6 h-6 rounded-full bg-[#FF5A1F] text-white flex items-center justify-center">
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </div>
                            </div>

                            <div>
                              <h3 className="text-base font-extrabold text-[#111111]">{b.bank_name}</h3>
                              <p className="text-xs text-neutral-500 mt-0.5 truncate">
                                {b.account_holder}
                              </p>
                            </div>

                            <div className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200">
                              <p dir="ltr" className="text-xs font-code text-neutral-600 text-start truncate">
                                {b.masked_account}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectBank(b.id);
                            }}
                            className={`w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                              isPicked
                                ? 'bg-[#FF5A1F] text-white'
                                : 'bg-[#111111] text-white group-hover:bg-[#FF5A1F]'
                            }`}
                          >
                            {isPicked && <Check className="w-3.5 h-3.5" />}
                            <span>{t.plans.selectThisBank}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
                  <span>{t.plans.bankDisclaimer}</span>
                </p>
              </div>
            )}

            {/* STEP 3: Dedicated Selected Bank Details & Payment Proof Screen */}
            {step === 'bank_details' && activeMaskedBank && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Fintech Transfer Instructions Card */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="rounded-2xl bg-[#111111] text-white p-6 space-y-5 shadow-md">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <BankIconBadge bank={revealedBank || activeMaskedBank} size="lg" />
                        <div className="min-w-0">
                          <h3 className="text-lg font-extrabold truncate">
                            {revealedBank?.bank_name || activeMaskedBank.bank_name}
                          </h3>
                          <p className="text-xs text-neutral-300 truncate">
                            {revealedBank?.account_holder || activeMaskedBank.account_holder}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 text-xs font-mono-num">
                        <span className="px-2.5 py-1 rounded-lg bg-white/10">
                          {getCountryFlagEmoji(activeMaskedBank.country_code)} {activeMaskedBank.country_code}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-[#FF5A1F] font-bold">
                          {activeMaskedBank.currency_code}
                        </span>
                      </div>
                    </div>

                    {/* Selected Plan & Amount Due */}
                    <div className="p-4 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[11px] text-neutral-400">
                          {lang === 'ar' ? 'الباقة والمبلغ المطلوب' : 'Plan & Transfer Amount'}
                        </p>
                        <p className="text-sm font-bold mt-0.5">
                          {getLocalizedText(lang, activePlan.name_ar, activePlan.name_fr, activePlan.name_en)}
                        </p>
                      </div>
                      <p className="text-2xl font-extrabold text-[#FF5A1F] font-mono-num">
                        {formatMoney(activeCharge.amount, planCur, currencies, lang)}
                      </p>
                    </div>

                    {revealingBank ? (
                      <div className="py-6 text-center text-xs text-neutral-300">{t.common.loading}</div>
                    ) : revealedBank ? (
                      <div className="space-y-3 pt-1">
                        {/* Primary IBAN / Account Number + Explicit Copy Button */}
                        {primaryAccountNumber && (
                          <div className="p-3.5 rounded-xl bg-white/10 border border-white/15 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-neutral-300">
                                {revealedBank.iban ? 'IBAN' : 'RIB / Account Number'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyAccount('PRIMARY', primaryAccountNumber)}
                                className="px-3 py-1.5 rounded-lg bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                              >
                                {copiedField === 'PRIMARY' ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>{t.plans.accountCopiedSuccess}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>{t.plans.copyAccountNumber}</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p dir="ltr" className="font-code text-sm font-bold text-white select-all break-all text-start">
                              {primaryAccountNumber}
                            </p>
                          </div>
                        )}

                        {revealedBank.rib && revealedBank.iban && (
                          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white/5 text-xs">
                            <div className="min-w-0">
                              <span className="text-neutral-400 text-[11px]">RIB</span>
                              <p dir="ltr" className="font-code font-bold text-white select-all truncate text-start">
                                {revealedBank.rib}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyAccount('RIB', revealedBank.rib)}
                              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedField === 'RIB' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'RIB' ? t.common.copied : t.common.copy}</span>
                            </button>
                          </div>
                        )}

                        {revealedBank.swift_bic && (
                          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white/5 text-xs">
                            <div className="min-w-0">
                              <span className="text-neutral-400 text-[11px]">SWIFT / BIC</span>
                              <p dir="ltr" className="font-code font-bold text-white select-all text-start">
                                {revealedBank.swift_bic}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyAccount('SWIFT', revealedBank.swift_bic)}
                              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedField === 'SWIFT' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'SWIFT' ? t.common.copied : t.common.copy}</span>
                            </button>
                          </div>
                        )}

                        {(revealedBank.instructions_ar ||
                          revealedBank.instructions_fr ||
                          revealedBank.instructions_en) && (
                          <div className="p-3.5 rounded-xl bg-white/5 text-xs text-neutral-300 leading-relaxed">
                            {getLocalizedText(
                              lang,
                              revealedBank.instructions_ar,
                              revealedBank.instructions_fr,
                              revealedBank.instructions_en
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-white/10 space-y-3">
                        <p dir="ltr" className="text-xs font-code text-neutral-300 text-start">
                          {activeMaskedBank.masked_account}
                        </p>
                        <p className="text-xs text-neutral-200 leading-relaxed">
                          {lang === 'ar'
                            ? 'سجّل الدخول بحساب تاجر لعرض رقم الحساب الكامل (IBAN / RIB) الخاص بهذا البنك ونسخه.'
                            : 'Sign in with a Merchant account to view and copy the full RIB/IBAN transfer instructions.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => navigate('auth')}
                          className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                        >
                          {t.nav.login}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Payment Proof Upload & Live Preview Form */}
                <div className="lg:col-span-6">
                  <form
                    onSubmit={handleBankTransferSubmit}
                    className="rounded-2xl border border-neutral-200 bg-[#FAFBFD] p-5 md:p-6 space-y-4"
                  >
                    <h3 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#FF5A1F]" />
                      <span>{t.plans.transferFormTitle}</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.plans.sendingBank}
                        </label>
                        <input
                          type="text"
                          required
                          value={sendingBank}
                          onChange={(e) => setSendingBank(e.target.value)}
                          placeholder="CIH Bank / BNP / Emirates NBD..."
                          className="w-full px-3 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.plans.amountMad} ({planCur})
                        </label>
                        <input
                          type="number"
                          required
                          min={activeCharge.amount}
                          step="0.01"
                          value={amountValue}
                          onChange={(e) => setAmountValue(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl font-mono-num"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.plans.reference}
                        </label>
                        <input
                          type="text"
                          required
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          placeholder="VIR-2026-XXXXXX"
                          className="w-full px-3 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.plans.transferDate}
                        </label>
                        <input
                          type="date"
                          required
                          value={transferDate}
                          onChange={(e) => setTransferDate(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl font-mono-num"
                        />
                      </div>
                    </div>

                    {/* Proof Upload with Live Pre-Submit Preview */}
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.plans.proofFile}
                      </label>
                      <label className="flex items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-neutral-300 hover:border-[#FF5A1F] bg-white cursor-pointer text-sm text-neutral-700">
                        <FileUp className="w-5 h-5 text-[#FF5A1F]" />
                        <span>
                          {proofFile
                            ? `${proofFile.name} (${Math.max(1, Math.round(proofFile.size / 1024))} KB)`
                            : lang === 'ar'
                              ? 'اضغط لاختيار صورة (JPG/PNG/WEBP) أو PDF'
                              : 'Choose JPG, PNG, WEBP, or PDF'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          className="sr-only"
                          onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                        />
                      </label>

                      {proofFile && proofPreviewUrl && (
                        <div className="mt-3 p-3 rounded-xl bg-white border border-neutral-200 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#111111] truncate">
                              {lang === 'ar' ? 'معاينة وصل التحويل قبل الإرسال' : 'Proof Preview'} · {proofFile.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setProofFile(null)}
                              aria-label="Remove proof file"
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {proofFile.type.startsWith('image/') ? (
                            <div className="rounded-lg overflow-hidden border border-neutral-200 bg-neutral-100 max-h-56 flex items-center justify-center">
                              <img
                                src={proofPreviewUrl}
                                alt={proofFile.name}
                                className="max-h-56 w-auto object-contain"
                              />
                            </div>
                          ) : (
                            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 flex items-center gap-3">
                              <FileText className="w-6 h-6 text-[#FF5A1F] shrink-0" />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-[#111111] truncate">{proofFile.name}</p>
                                <p className="text-[11px] text-neutral-500">PDF Document Ready</p>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.plans.notes}
                      </label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-xl"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer transition-colors"
                    >
                      {submitting ? t.common.loading : t.plans.submitTransfer}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
