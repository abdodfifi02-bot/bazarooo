import React, { useCallback, useEffect, useState } from 'react';
import {
  CreditCard,
  Plus,
  Tag,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import { type SellerTab, useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { formatMoney, getCountryFlagEmoji } from '../../shared/rules';
import type {
  SellerDiscount,
  Store,
  StoreDeliverySettings,
  StoreDeliveryZone,
  StorePaymentSettings,
} from '../../shared/types';

interface SellerCustomerRow {
  key: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  country: string;
  city: string;
  orders_count: number;
  total_spent: number;
  currency_code: string;
  last_order_at: string;
}

interface Props {
  tab: SellerTab;
  store: Store | null;
  onUpdated: () => Promise<void> | void;
  onGoToStore?: () => void;
}

export function SellerOperationsPanels({ tab, store, onUpdated, onGoToStore }: Props) {
  const { lang, bootstrap, pushToast, t } = useApp();
  const currencies = bootstrap?.currencies || [];
  const defaultCur = store?.currency_code || bootstrap?.settings?.default_currency || 'MAD';

  // Customers state
  const [customers, setCustomers] = useState<SellerCustomerRow[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // Discounts state
  const [discounts, setDiscounts] = useState<SellerDiscount[]>([]);
  const [loadingDiscounts, setLoadingDiscounts] = useState(false);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [savingDiscount, setSavingDiscount] = useState(false);

  // Delivery settings state
  const [freeShippingThreshold, setFreeShippingThreshold] = useState('0');
  const [flatFee, setFlatFee] = useState('35');
  const [estimatedDays, setEstimatedDays] = useState('2-5');
  const [codEnabled, setCodEnabled] = useState(true);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [zones, setZones] = useState<StoreDeliveryZone[]>([]);
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneFee, setNewZoneFee] = useState('30');
  const [newZoneDays, setNewZoneDays] = useState('2-4');
  const [savingDelivery, setSavingDelivery] = useState(false);

  // Payment settings state
  const [acceptCod, setAcceptCod] = useState(true);
  const [acceptBankTransfer, setAcceptBankTransfer] = useState(true);
  const [acceptPaypal, setAcceptPaypal] = useState(false);
  const [payoutBankDetails, setPayoutBankDetails] = useState('');
  const [payoutPaypalEmail, setPayoutPaypalEmail] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  useEffect(() => {
    if (store?.delivery_settings) {
      setFreeShippingThreshold(String(store.delivery_settings.free_shipping_threshold ?? 0));
      setFlatFee(String(store.delivery_settings.flat_fee ?? 0));
      setEstimatedDays(store.delivery_settings.estimated_days || '2-5');
      setCodEnabled(store.delivery_settings.cod_enabled ?? true);
      setDeliveryNotes(store.delivery_settings.notes || '');
      setZones(Array.isArray(store.delivery_settings.zones) ? store.delivery_settings.zones : []);
    }
    if (store?.payment_settings) {
      setAcceptCod(store.payment_settings.accept_cod ?? true);
      setAcceptBankTransfer(store.payment_settings.accept_bank_transfer ?? true);
      setAcceptPaypal(store.payment_settings.accept_paypal ?? false);
      setPayoutBankDetails(store.payment_settings.payout_bank_details || '');
      setPayoutPaypalEmail(store.payment_settings.payout_paypal_email || '');
    }
  }, [store]);

  const loadCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const res = await apiFetch<{ customers: SellerCustomerRow[] }>('/api/seller/customers');
      setCustomers(res.customers || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingCustomers(false);
    }
  }, [pushToast]);

  const loadDiscounts = useCallback(async () => {
    setLoadingDiscounts(true);
    try {
      const res = await apiFetch<{ discounts: SellerDiscount[] }>('/api/seller/discounts');
      setDiscounts(res.discounts || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingDiscounts(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (tab === 'customers') loadCustomers();
    if (tab === 'discounts') loadDiscounts();
  }, [tab, loadCustomers, loadDiscounts]);

  const handleCreateDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDiscount(true);
    try {
      await apiFetch('/api/seller/discounts', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discount_type: discountType,
          discount_value: Number(discountValue),
          min_order_amount: Number(minOrderAmount || 0),
          max_uses: maxUses ? Number(maxUses) : null,
          expires_at: expiresAt || null,
        }),
      });
      setCode('');
      setMaxUses('');
      setExpiresAt('');
      pushToast(lang === 'ar' ? 'تم إنشاء كود الخصم' : 'Discount code created', 'success');
      await loadDiscounts();
      await onUpdated();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingDiscount(false);
    }
  };

  const handleToggleDiscount = async (d: SellerDiscount) => {
    try {
      await apiFetch(`/api/seller/discounts/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !d.is_active }),
      });
      await loadDiscounts();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleDeleteDiscount = async (id: string) => {
    try {
      await apiFetch(`/api/seller/discounts/${id}`, { method: 'DELETE' });
      pushToast(lang === 'ar' ? 'تم حذف الكود' : 'Discount deleted', 'success');
      await loadDiscounts();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleAddZone = () => {
    if (!newZoneName.trim()) return;
    setZones((prev) => [
      ...prev,
      {
        zone: newZoneName.trim(),
        fee: Math.max(0, Number(newZoneFee) || 0),
        days: newZoneDays.trim() || '2-5',
      },
    ]);
    setNewZoneName('');
  };

  const handleSaveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDelivery(true);
    try {
      const payload: StoreDeliverySettings = {
        free_shipping_threshold: Math.max(0, Number(freeShippingThreshold) || 0),
        flat_fee: Math.max(0, Number(flatFee) || 0),
        estimated_days: estimatedDays.trim() || '2-5',
        cod_enabled: codEnabled,
        zones,
        notes: deliveryNotes.trim(),
      };
      await apiFetch('/api/seller/delivery-settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      pushToast(lang === 'ar' ? 'تم حفظ إعدادات الشحن والتوصيل' : 'Delivery settings saved', 'success');
      await onUpdated();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayment(true);
    try {
      const payload: StorePaymentSettings = {
        accept_cod: acceptCod,
        accept_bank_transfer: acceptBankTransfer,
        accept_paypal: acceptPaypal,
        payout_bank_details: payoutBankDetails.trim(),
        payout_paypal_email: payoutPaypalEmail.trim(),
      };
      await apiFetch('/api/seller/payment-settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      pushToast(lang === 'ar' ? 'تم حفظ إعدادات الدفع' : 'Payment settings saved', 'success');
      await onUpdated();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingPayment(false);
    }
  };

  if (!store) {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center space-y-4">
        <p className="text-sm text-neutral-600">
          {lang === 'ar' ? 'يرجى إنشاء متجرك أولاً للوصول إلى هذه الإعدادات.' : 'Please create your store profile first.'}
        </p>
        {onGoToStore && (
          <button
            type="button"
            onClick={onGoToStore}
            className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
          >
            {lang === 'ar' ? 'إنشاء المتجر الآن' : 'Create Store Now'}
          </button>
        )}
      </div>
    );
  }

  if (tab === 'customers') {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#FF5A1F]" />
            <h2 className="text-base font-extrabold text-[#111111]">
              {lang === 'ar' ? 'عملاء المتجر' : lang === 'fr' ? 'Clients de la boutique' : 'Store Customers'}
            </h2>
          </div>
          <span className="text-xs font-mono-num text-neutral-500">
            {customers.length} {lang === 'ar' ? 'عميل' : 'customers'}
          </span>
        </div>
        {loadingCustomers ? (
          <div className="p-8 text-center text-sm text-neutral-500">{t.common.loading}</div>
        ) : customers.length === 0 ? (
          <div className="p-8 text-center text-sm text-neutral-500">
            {lang === 'ar' ? 'لا يوجد عملاء مسجلون بعد.' : 'No customers yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th className="p-3 text-start">{lang === 'ar' ? 'العميل' : 'Customer'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الهاتف' : 'Phone'}</th>
                  <th className="p-3 text-start">{t.common.country}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الطلبات' : 'Orders'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'إجمالي الإنفاق' : 'Total Spent'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'آخر طلب' : 'Last Order'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {customers.map((c) => (
                  <tr key={c.key} className="hover:bg-neutral-50/70">
                    <td className="p-3 font-bold text-[#111111]">{c.customer_name}</td>
                    <td className="p-3 font-mono-num" dir="ltr">
                      {c.customer_phone}
                    </td>
                    <td className="p-3">
                      {getCountryFlagEmoji(c.country)} {c.country} · {c.city}
                    </td>
                    <td className="p-3 font-mono-num font-bold">{c.orders_count}</td>
                    <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                      {formatMoney(c.total_spent, c.currency_code || defaultCur, currencies, lang)}
                    </td>
                    <td className="p-3 font-mono-num text-neutral-500">{String(c.last_order_at || '').slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (tab === 'discounts') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleCreateDiscount}
          className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
        >
          <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#FF5A1F]" />
            <span>{lang === 'ar' ? 'إنشاء كوبون خصم' : 'Create Discount Code'}</span>
          </h2>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'رمز الكوبون' : 'Coupon Code'}
            </label>
            <input
              type="text"
              required
              dir="ltr"
              placeholder="WELCOME15"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              data-testid="seller-discount-code-input"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-code uppercase"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-600 mb-1">
                {lang === 'ar' ? 'نوع الخصم' : 'Type'}
              </label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value === 'fixed' ? 'fixed' : 'percentage')}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
              >
                <option value="percentage">{lang === 'ar' ? 'نسبة %' : 'Percentage (%)'}</option>
                <option value="fixed">{lang === 'ar' ? 'مبلغ ثابت' : 'Fixed Amount'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-600 mb-1">
                {lang === 'ar' ? 'قيمة الخصم' : 'Value'}
              </label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                data-testid="seller-discount-value-input"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-600 mb-1">
                {lang === 'ar' ? 'حد أدنى للطلب' : 'Min Order'}
              </label>
              <input
                type="number"
                min={0}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-600 mb-1">
                {lang === 'ar' ? 'أقصى عدد استخدامات' : 'Max Uses'}
              </label>
              <input
                type="number"
                min={1}
                placeholder="∞"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'تاريخ الانتهاء (اختياري)' : 'Expiry Date (optional)'}
            </label>
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
            />
          </div>
          <button
            type="submit"
            disabled={savingDiscount}
            data-testid="seller-create-discount-btn"
            className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            {savingDiscount ? t.common.loading : lang === 'ar' ? 'إضافة الكوبون' : 'Create Coupon'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          {loadingDiscounts ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-500">
              {t.common.loading}
            </div>
          ) : discounts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-500">
              {lang === 'ar' ? 'لا توجد كوبونات خصم بعد.' : 'No discount codes created yet.'}
            </div>
          ) : (
            discounts.map((d) => (
              <div
                key={d.id}
                className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-[#111111] text-white font-code text-xs font-bold">
                      {d.code}
                    </span>
                    <span className="text-xs font-bold text-[#FF5A1F] font-mono-num">
                      {d.discount_type === 'percentage'
                        ? `${d.discount_value}%`
                        : formatMoney(d.discount_value, defaultCur, currencies, lang)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        d.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-600'
                      }`}
                    >
                      {d.is_active ? (lang === 'ar' ? 'نشط' : 'Active') : (lang === 'ar' ? 'معطل' : 'Paused')}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 font-mono-num">
                    {lang === 'ar' ? 'الاستخدام' : 'Uses'}: {d.uses_count}
                    {d.max_uses ? ` / ${d.max_uses}` : ''}
                    {d.min_order_amount > 0 ? ` · Min: ${d.min_order_amount}` : ''}
                    {d.expires_at ? ` · Exp: ${d.expires_at.slice(0, 10)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleDiscount(d)}
                    className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                  >
                    {d.is_active ? (lang === 'ar' ? 'إيقاف' : 'Pause') : (lang === 'ar' ? 'تفعيل' : 'Activate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDiscount(d.id)}
                    aria-label={`Delete ${d.code}`}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === 'delivery') {
    return (
      <form
        onSubmit={handleSaveDelivery}
        className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <Truck className="w-5 h-5 text-[#FF5A1F]" />
          <h2 className="text-base font-extrabold text-[#111111]">
            {lang === 'ar' ? 'إعدادات الشحن والتوصيل' : 'Shipping & Delivery Settings'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'رسوم الشحن الثابتة' : 'Flat Shipping Fee'}
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={flatFee}
              onChange={(e) => setFlatFee(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'شحن مجاني ابتداءً من' : 'Free Shipping Threshold'}
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={freeShippingThreshold}
              onChange={(e) => setFreeShippingThreshold(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'مدة التوصيل المتوقعة (أيام)' : 'Estimated Days'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={estimatedDays}
              onChange={(e) => setEstimatedDays(e.target.value)}
              placeholder="2-5"
              className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
          <input
            type="checkbox"
            checked={codEnabled}
            onChange={(e) => setCodEnabled(e.target.checked)}
            className="rounded border-neutral-300"
          />
          <span>{lang === 'ar' ? 'تفعيل الدفع عند الاستلام (COD)' : 'Enable Cash on Delivery (COD)'}</span>
        </label>

        <div className="space-y-3 pt-2 border-t border-neutral-100">
          <p className="text-xs font-bold text-neutral-700">
            {lang === 'ar' ? 'مناطق التوصيل المخصصة' : 'Delivery Zones'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              placeholder={lang === 'ar' ? 'المنطقة أو المدينة' : 'Zone / Region'}
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
              className="sm:col-span-2 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="number"
              min={0}
              placeholder={lang === 'ar' ? 'الرسوم' : 'Fee'}
              value={newZoneFee}
              onChange={(e) => setNewZoneFee(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                dir="ltr"
                placeholder="2-4d"
                value={newZoneDays}
                onChange={(e) => setNewZoneDays(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
              />
              <button
                type="button"
                onClick={handleAddZone}
                className="px-3 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-xs font-bold shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {zones.length > 0 && (
            <div className="space-y-1.5">
              {zones.map((z, idx) => (
                <div
                  key={`${z.zone}-${idx}`}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200 text-xs"
                >
                  <span className="font-bold text-[#111111]">
                    {z.zone} · <span className="font-mono-num text-[#FF5A1F]">{z.fee} {defaultCur}</span> · {z.days}
                  </span>
                  <button
                    type="button"
                    onClick={() => setZones((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-600 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-600 mb-1">
            {lang === 'ar' ? 'ملاحظات الشحن للعملاء' : 'Shipping Notes'}
          </label>
          <textarea
            rows={2}
            value={deliveryNotes}
            onChange={(e) => setDeliveryNotes(e.target.value)}
            className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl"
          />
        </div>

        <button
          type="submit"
          disabled={savingDelivery}
          className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
        >
          {savingDelivery ? t.common.loading : t.common.save}
        </button>
      </form>
    );
  }

  if (tab === 'payment_settings') {
    return (
      <form
        onSubmit={handleSavePaymentSettings}
        className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-[#FF5A1F]" />
          <h2 className="text-base font-extrabold text-[#111111]">
            {lang === 'ar' ? 'إعدادات الدفع والتحصيل للمتجر' : 'Store Payment & Payout Settings'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex items-center gap-2 p-3 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={acceptCod}
              onChange={(e) => setAcceptCod(e.target.checked)}
              className="rounded border-neutral-300"
            />
            <span>{lang === 'ar' ? 'الدفع عند الاستلام (COD)' : 'Cash on Delivery'}</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={acceptBankTransfer}
              onChange={(e) => setAcceptBankTransfer(e.target.checked)}
              className="rounded border-neutral-300"
            />
            <span>{lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</span>
          </label>
          <label className="flex items-center gap-2 p-3 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={acceptPaypal}
              onChange={(e) => setAcceptPaypal(e.target.checked)}
              className="rounded border-neutral-300"
            />
            <span>PayPal</span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-600 mb-1">
            {lang === 'ar' ? 'بيانات الحساب البنكي للاستلام (RIB / IBAN)' : 'Payout Bank Details (RIB / IBAN)'}
          </label>
          <input
            type="text"
            dir="ltr"
            value={payoutBankDetails}
            onChange={(e) => setPayoutBankDetails(e.target.value)}
            placeholder="IBAN / RIB..."
            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-600 mb-1">
            {lang === 'ar' ? 'بريد PayPal لاستلام المستحقات' : 'PayPal Payout Email'}
          </label>
          <input
            type="email"
            dir="ltr"
            value={payoutPaypalEmail}
            onChange={(e) => setPayoutPaypalEmail(e.target.value)}
            placeholder="payout@yourstore.com"
            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
          />
        </div>

        <button
          type="submit"
          disabled={savingPayment}
          className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
        >
          {savingPayment ? t.common.loading : t.common.save}
        </button>
      </form>
    );
  }

  return null;
}
