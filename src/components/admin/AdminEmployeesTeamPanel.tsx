import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Film,
  KeyRound,
  MessageSquareWarning,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import {
  ALL_EMPLOYEE_PERMISSIONS,
  EMPLOYEE_PERMISSION_LABELS,
  EMPLOYEE_ROLE_PRESET_PERMISSIONS,
} from '../../shared/rbac';
import type {
  CustomerInquiry,
  EmployeeActivityLog,
  EmployeeInvitation,
  EmployeePermission,
  EmployeeProfile,
  EmployeeRoleDefinition,
  EmployeeRolePreset,
  EmployeeTask,
  EmployeeTaskPriority,
  EmployeeTaskStatus,
  Product,
  ProductVideo,
  Store,
  Story,
} from '../../shared/types';
import { ProductImage } from '../ProductImage';

interface AdminEmployeeRow extends EmployeeProfile {
  invitations?: EmployeeInvitation[];
  tasksCount?: number;
  openTasksCount?: number;
  recentActionsCount?: number;
  lastAction?: EmployeeActivityLog | null;
}

interface EmployeesSummary {
  total: number;
  active: number;
  invited: number;
  suspended: number;
  openTasks: number;
  pendingApprovals: number;
  escalatedInquiries: number;
}

interface EmployeeDetailResponse {
  employee: EmployeeProfile;
  invitations: EmployeeInvitation[];
  tasks: EmployeeTask[];
  activityLogs: EmployeeActivityLog[];
  authoredCounts: {
    products: number;
    reels: number;
    stories: number;
  };
}

interface QueueReelItem extends ProductVideo {
  employee?: EmployeeProfile | null;
  product?: Product | null;
}

interface QueueStoryItem extends Story {
  employee?: EmployeeProfile | null;
  product?: Product | null;
}

interface AdminInquiryRow extends CustomerInquiry {
  product?: Product | null;
  escalated_by?: EmployeeProfile | null;
}

type TeamSubTab = 'directory' | 'approvals' | 'tasks' | 'inquiries' | 'audit';

export function AdminEmployeesTeamPanel({
  onRefreshParent,
}: {
  onRefreshParent?: () => Promise<void>;
}) {
  const { lang, t, pushToast, bumpDataVersion } = useApp();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const [subTab, setSubTab] = useState<TeamSubTab>('directory');
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<AdminEmployeeRow[]>([]);
  const [roles, setRoles] = useState<EmployeeRoleDefinition[]>([]);
  const [logs, setLogs] = useState<EmployeeActivityLog[]>([]);
  const [officialStore, setOfficialStore] = useState<Store | null>(null);
  const [summary, setSummary] = useState<EmployeesSummary>({
    total: 0,
    active: 0,
    invited: 0,
    suspended: 0,
    openTasks: 0,
    pendingApprovals: 0,
    escalatedInquiries: 0,
  });

  // Content Queue, Tasks & Inquiries state
  const [queueReels, setQueueReels] = useState<QueueReelItem[]>([]);
  const [queueStories, setQueueStories] = useState<QueueStoryItem[]>([]);
  const [tasksList, setTasksList] = useState<Array<EmployeeTask & { employee?: EmployeeProfile | null }>>([]);
  const [inquiries, setInquiries] = useState<AdminInquiryRow[]>([]);

  // Directory filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'invited' | 'suspended'>('all');

  // Invite URL banner
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Add/Invite Modal
  const [addOpen, setAddOpen] = useState(false);
  const [activationMode, setActivationMode] = useState<'invite' | 'direct_existing'>('invite');
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empDept, setEmpDept] = useState('BAZAROOO Official');
  const [empTitle, setEmpTitle] = useState('');
  const [empPreset, setEmpPreset] = useState<EmployeeRolePreset>('content_manager');
  const [empPerms, setEmpPerms] = useState<EmployeePermission[]>(
    EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager.permissions
  );
  const [empRequiresApproval, setEmpRequiresApproval] = useState(false);
  const [empTasksText, setEmpTasksText] = useState('');
  const [empNotes, setEmpNotes] = useState('');
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Custom Role Creator
  const [showRoleCreator, setShowRoleCreator] = useState(false);
  const [roleNameAr, setRoleNameAr] = useState('');
  const [roleNameEn, setRoleNameEn] = useState('');
  const [rolePerms, setRolePerms] = useState<EmployeePermission[]>([
    'publish_reels',
    'publish_stories',
    'view_products',
  ]);

  // Selected Employee Profile Drawer
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [empDetail, setEmpDetail] = useState<EmployeeDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editPreset, setEditPreset] = useState<EmployeeRolePreset>('custom');
  const [editPerms, setEditPerms] = useState<EmployeePermission[]>([]);
  const [editTitle, setEditTitle] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editApprovalGate, setEditApprovalGate] = useState(false);
  const [savingEmpEdit, setSavingEmpEdit] = useState(false);

  // Remove confirmation modal
  const [confirmRemoveEmp, setConfirmRemoveEmp] = useState<EmployeeProfile | null>(null);
  const [removingEmp, setRemovingEmp] = useState(false);

  // Task Assign form
  const [newTaskEmpId, setNewTaskEmpId] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<EmployeeTaskPriority>('medium');
  const [newTaskDue, setNewTaskDue] = useState('');

  // Inquiry reply state
  const [inquiryReplyMap, setInquiryReplyMap] = useState<Record<string, string>>({});
  const [queueRejectReason, setQueueRejectReason] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, queueRes, tasksRes, inqRes] = await Promise.all([
        apiFetch<{
          employees: AdminEmployeeRow[];
          roles: EmployeeRoleDefinition[];
          activityLogs: EmployeeActivityLog[];
          officialStore: Store | null;
          summary: EmployeesSummary;
        }>('/api/admin/employees'),
        apiFetch<{ reels: QueueReelItem[]; stories: QueueStoryItem[] }>(
          '/api/admin/official-store/content-queue'
        ),
        apiFetch<{ tasks: Array<EmployeeTask & { employee?: EmployeeProfile | null }> }>(
          '/api/admin/employee-tasks'
        ),
        apiFetch<{ inquiries: AdminInquiryRow[] }>('/api/admin/inquiries'),
      ]);
      setEmployees(empRes.employees || []);
      setRoles(empRes.roles || []);
      setLogs(empRes.activityLogs || []);
      setOfficialStore(empRes.officialStore || null);
      setSummary(empRes.summary);
      setQueueReels(queueRes.reels || []);
      setQueueStories(queueRes.stories || []);
      setTasksList(tasksRes.tasks || []);
      setInquiries(inqRes.inquiries || []);
      if (empRes.employees?.length) {
        setNewTaskEmpId((prev) => prev || empRes.employees[0].id);
      }
    } catch (err: any) {
      pushToast(err?.message || 'Failed to load Official Store Team', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadEmployeeProfile = useCallback(
    async (empId: string) => {
      setSelectedEmpId(empId);
      setLoadingDetail(true);
      try {
        const res = await apiFetch<EmployeeDetailResponse>(`/api/admin/employees/${empId}/profile`);
        setEmpDetail(res);
        setEditPreset(res.employee.preset_role);
        setEditPerms([...res.employee.permissions]);
        setEditTitle(res.employee.job_title || '');
        setEditDept(res.employee.department || 'BAZAROOO Official');
        setEditPhone(res.employee.phone || '');
        setEditNotes(res.employee.notes || '');
        setEditApprovalGate(Boolean(res.employee.requires_content_approval));
      } catch (err: any) {
        pushToast(err?.message || 'Failed to load employee profile', 'error');
      } finally {
        setLoadingDetail(false);
      }
    },
    [pushToast]
  );

  const handleSelectPreset = (preset: EmployeeRolePreset) => {
    setEmpPreset(preset);
    const custom = roles.find((r) => r.code === preset);
    if (custom) {
      setEmpPerms([...custom.permissions]);
    } else if (EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]) {
      setEmpPerms([...EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset].permissions]);
    }
  };

  const handleSelectEditPreset = (preset: EmployeeRolePreset) => {
    setEditPreset(preset);
    const custom = roles.find((r) => r.code === preset);
    if (custom) {
      setEditPerms([...custom.permissions]);
    } else if (EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]) {
      setEditPerms([...EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset].permissions]);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingCreate) return;
    setSubmittingCreate(true);
    try {
      const assignedTasks = empTasksText
        .split(/\n|,/)
        .map((x) => x.trim())
        .filter(Boolean);
      const res = await apiFetch<{
        employee: AdminEmployeeRow;
        invitation: { invite_path: string; invite_token: string } | null;
      }>('/api/admin/employees', {
        method: 'POST',
        body: JSON.stringify({
          full_name: empName,
          email: empEmail,
          phone: empPhone,
          department: empDept,
          job_title: empTitle,
          preset_role: empPreset,
          permissions: empPerms,
          assigned_tasks: assignedTasks,
          requires_content_approval: empRequiresApproval,
          notes: empNotes,
          activation_mode: activationMode,
        }),
      });
      if (res.invitation?.invite_path) {
        setLatestInviteUrl(`${origin}${res.invitation.invite_path}`);
      }
      setEmpName('');
      setEmpEmail('');
      setEmpPhone('');
      setEmpTitle('');
      setEmpTasksText('');
      setEmpNotes('');
      setAddOpen(false);
      pushToast(
        res.invitation
          ? lang === 'ar'
            ? 'تمت إضافة الموظف وتوليد رابط الدعوة'
            : 'Employee added & invite link created'
          : lang === 'ar'
            ? 'تم تفعيل الموظف مباشرة ضمن فريق المتجر الرسمي'
            : 'Employee activated directly in Official Store Team',
        'success'
      );
      await loadAll();
    } catch (err: any) {
      pushToast(err?.message || 'Error creating employee', 'error');
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/employee-roles', {
        method: 'POST',
        body: JSON.stringify({
          name_ar: roleNameAr,
          name_en: roleNameEn,
          permissions: rolePerms,
        }),
      });
      setRoleNameAr('');
      setRoleNameEn('');
      setShowRoleCreator(false);
      pushToast(lang === 'ar' ? 'تم إنشاء الدور الوظيفي المخصص' : 'Custom role created', 'success');
      await loadAll();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to create role', 'error');
    }
  };

  const handleSaveEmployeeEdit = async () => {
    if (!empDetail || savingEmpEdit) return;
    setSavingEmpEdit(true);
    try {
      await apiFetch(`/api/admin/employees/${empDetail.employee.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          preset_role: editPreset,
          permissions: editPerms,
          job_title: editTitle,
          department: editDept,
          phone: editPhone,
          notes: editNotes,
          requires_content_approval: editApprovalGate,
        }),
      });
      pushToast(lang === 'ar' ? 'تم تحديث بيانات وصلاحيات الموظف' : 'Employee permissions & profile updated', 'success');
      await Promise.all([loadAll(), loadEmployeeProfile(empDetail.employee.id)]);
    } catch (err: any) {
      pushToast(err?.message || 'Update failed', 'error');
    } finally {
      setSavingEmpEdit(false);
    }
  };

  const handleToggleEmployeeStatus = async (emp: EmployeeProfile) => {
    try {
      const nextStatus = emp.status === 'suspended' ? 'active' : 'suspended';
      await apiFetch(`/api/admin/employees/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast(
        nextStatus === 'active'
          ? lang === 'ar'
            ? 'تم تفعيل حساب الموظف'
            : 'Employee activated'
          : lang === 'ar'
            ? 'تم تعليق حساب الموظف'
            : 'Employee suspended',
        'success'
      );
      await loadAll();
      if (selectedEmpId === emp.id) {
        await loadEmployeeProfile(emp.id);
      }
    } catch (err: any) {
      pushToast(err?.message || 'Status update failed', 'error');
    }
  };

  const handleRegenerateInvite = async (empId: string) => {
    try {
      const res = await apiFetch<{ invitation: { invite_path: string } }>(
        `/api/admin/employees/${empId}/invite`,
        { method: 'POST' }
      );
      setLatestInviteUrl(`${origin}${res.invitation.invite_path}`);
      pushToast(lang === 'ar' ? 'تم تجديد رابط الدعوة' : 'Invite regenerated', 'success');
      await loadAll();
    } catch (err: any) {
      pushToast(err?.message || 'Invite failed', 'error');
    }
  };

  const handleConfirmRemoveEmployee = async () => {
    if (!confirmRemoveEmp || removingEmp) return;
    setRemovingEmp(true);
    try {
      await apiFetch(`/api/admin/employees/${confirmRemoveEmp.id}`, { method: 'DELETE' });
      pushToast(
        lang === 'ar'
          ? 'تمت إزالة الموظف من الفريق مع الاحتفاظ بكافة المحتويات المنشورة'
          : 'Employee removed from team; all published store content preserved',
        'success'
      );
      if (selectedEmpId === confirmRemoveEmp.id) {
        setSelectedEmpId(null);
        setEmpDetail(null);
      }
      setConfirmRemoveEmp(null);
      await loadAll();
      if (onRefreshParent) await onRefreshParent();
    } catch (err: any) {
      pushToast(err?.message || 'Remove failed', 'error');
    } finally {
      setRemovingEmp(false);
    }
  };

  const handleAssignTask = async (e: React.FormEvent, targetEmpId?: string) => {
    e.preventDefault();
    const empId = targetEmpId || newTaskEmpId;
    if (!empId || !newTaskTitle.trim()) return;
    try {
      await apiFetch('/api/admin/employee-tasks', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: empId,
          title: newTaskTitle.trim(),
          description: newTaskDesc.trim(),
          priority: newTaskPriority,
          due_date: newTaskDue || null,
        }),
      });
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskDue('');
      pushToast(lang === 'ar' ? 'تم إسناد المهمة للموظف' : 'Task assigned', 'success');
      await loadAll();
      if (selectedEmpId === empId) {
        await loadEmployeeProfile(empId);
      }
    } catch (err: any) {
      pushToast(err?.message || 'Failed to assign task', 'error');
    }
  };

  const handleReviewContent = async (kind: 'reel' | 'story', id: string, action: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/admin/official-store/content-queue/${kind}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          rejection_reason: queueRejectReason[id] || '',
        }),
      });
      pushToast(
        action === 'approve'
          ? lang === 'ar'
            ? 'تم اعتماد ونشر المحتوى في المتجر الرسمي'
            : 'Content approved & published to Official Store'
          : lang === 'ar'
            ? 'تمت إعادة المحتوى كمسودة للمراجعة'
            : 'Content returned as draft',
        'success'
      );
      bumpDataVersion();
      await loadAll();
    } catch (err: any) {
      pushToast(err?.message || 'Action failed', 'error');
    }
  };

  const handleAdminInquiryAction = async (inquiryId: string, nextStatus?: CustomerInquiry['status']) => {
    try {
      await apiFetch(`/api/admin/inquiries/${inquiryId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          reply: inquiryReplyMap[inquiryId] || undefined,
          status: nextStatus || undefined,
        }),
      });
      setInquiryReplyMap((prev) => ({ ...prev, [inquiryId]: '' }));
      pushToast(lang === 'ar' ? 'تم تحديث الاستفسار' : 'Inquiry updated', 'success');
      await loadAll();
    } catch (err: any) {
      pushToast(err?.message || 'Inquiry update failed', 'error');
    }
  };

  const handleCopyInvite = async () => {
    if (!latestInviteUrl) return;
    try {
      await navigator.clipboard.writeText(latestInviteUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
      pushToast(t.share.copiedToast, 'success');
    } catch {
      pushToast(latestInviteUrl, 'info');
    }
  };

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.full_name.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        (emp.job_title || '').toLowerCase().includes(q) ||
        emp.preset_role.toLowerCase().includes(q)
      );
    });
  }, [employees, searchQuery, statusFilter]);

  const pendingReels = queueReels.filter((r) => r.approval_status === 'pending_approval');
  const pendingStories = queueStories.filter((s) => s.approval_status === 'pending_approval');

  const getRoleDisplay = (code: string) => {
    const preset = EMPLOYEE_ROLE_PRESET_PERMISSIONS[code as EmployeeRolePreset];
    if (preset) return lang === 'ar' ? preset.name_ar : lang === 'fr' ? preset.name_fr : preset.name_en;
    const custom = roles.find((r) => r.code === code);
    if (custom) return lang === 'ar' ? custom.name_ar : lang === 'fr' ? custom.name_fr : custom.name_en;
    return code;
  };

  const getEmpStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      all: { ar: 'الكل', fr: 'Tous', en: 'All' },
      active: { ar: 'نشط', fr: 'Actif', en: 'Active' },
      invited: { ar: 'مدعو', fr: 'Invité', en: 'Invited' },
      suspended: { ar: 'موقوف', fr: 'Suspendu', en: 'Suspended' },
    };
    return map[st]?.[lang] || st;
  };

  const getTaskStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      pending: { ar: 'قيد الانتظار', fr: 'En attente', en: 'Pending' },
      in_progress: { ar: 'قيد التنفيذ', fr: 'En cours', en: 'In Progress' },
      submitted_for_review: { ar: 'بانتظار المراجعة', fr: 'En révision', en: 'In Review' },
      completed: { ar: 'مكتملة', fr: 'Terminée', en: 'Completed' },
      cancelled: { ar: 'ملغاة', fr: 'Annulée', en: 'Cancelled' },
    };
    return map[st]?.[lang] || st;
  };

  const getPriorityLabel = (pr: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      low: { ar: 'منخفضة', fr: 'Basse', en: 'Low' },
      medium: { ar: 'متوسطة', fr: 'Moyenne', en: 'Medium' },
      high: { ar: 'عالية', fr: 'Haute', en: 'High' },
      urgent: { ar: 'عاجلة', fr: 'Urgente', en: 'Urgent' },
    };
    return map[pr]?.[lang] || pr;
  };

  const getInquiryStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      open: { ar: 'مفتوح', fr: 'Ouvert', en: 'Open' },
      replied: { ar: 'تم الرد', fr: 'Répondu', en: 'Replied' },
      escalated: { ar: 'مصعّد للإدارة', fr: 'Escaladé', en: 'Escalated' },
      resolved: { ar: 'محلول', fr: 'Résolu', en: 'Resolved' },
      closed: { ar: 'مغلق', fr: 'Fermé', en: 'Closed' },
    };
    return map[st]?.[lang] || st;
  };

  return (
    <div className="space-y-6" data-testid="admin-official-team-panel">
      {/* Header Banner */}
      <div className="bg-[#111111] text-white rounded-3xl p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#FF5A1F]">
            {officialStore?.name || 'BAZAROOO Official'} · OFFICIAL STORE TEAM
          </p>
          <h2 className="text-xl md:text-2xl font-extrabold">{t.officialTeam.teamDirectory}</h2>
          <p className="text-xs text-neutral-400">
            {lang === 'ar'
              ? 'إدارة فريق عمل متجر BAZAROOO الرسمي بصلاحيات دقيقة — جميع المحتويات المنشورة تُنسب للمتجر الرسمي فقط.'
              : 'Dedicated operations team for BAZAROOO Official Store. Employee-published products & Reels always belong strictly to BAZAROOO Official.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRoleCreator((v) => !v)}
            className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
          >
            {lang === 'ar' ? '+ دور مخصص' : '+ Custom Role'}
          </button>
          <button
            type="button"
            data-testid="open-add-employee-modal"
            onClick={() => setAddOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t.officialTeam.addOrInvite}</span>
          </button>
        </div>
      </div>

      {/* Invite Banner */}
      {latestInviteUrl && (
        <div
          className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2"
          data-testid="employee-invite-banner"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              <span>
                {lang === 'ar'
                  ? 'رابط تفعيل حساب الموظف (صالح 7 أيام)'
                  : 'Employee Onboarding Link (Valid 7 days)'}
              </span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedInvite ? t.common.copied : t.share.copyLink}</span>
              </button>
              <button
                type="button"
                onClick={() => setLatestInviteUrl(null)}
                className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <p
            dir="ltr"
            className="text-xs font-code bg-white border border-emerald-200 rounded-xl px-3 py-2 break-all text-emerald-950"
            data-testid="employee-invite-url"
          >
            {latestInviteUrl}
          </p>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: lang === 'ar' ? 'الإجمالي' : 'Team Total', val: summary.total, tone: 'text-[#111111]' },
          { label: lang === 'ar' ? 'نشط' : 'Active', val: summary.active, tone: 'text-emerald-600' },
          { label: lang === 'ar' ? 'بانتظار القبول' : 'Invited', val: summary.invited, tone: 'text-amber-600' },
          { label: lang === 'ar' ? 'موقوف' : 'Suspended', val: summary.suspended, tone: 'text-red-600' },
          { label: lang === 'ar' ? 'مهام مفتوحة' : 'Open Tasks', val: summary.openTasks, tone: 'text-blue-600' },
          {
            label: lang === 'ar' ? 'محتوى للمراجعة' : 'Pending Content',
            val: summary.pendingApprovals,
            tone: 'text-[#FF5A1F]',
          },
          {
            label: lang === 'ar' ? 'شكاوى مصعّدة' : 'Escalations',
            val: summary.escalatedInquiries,
            tone: 'text-purple-600',
          },
        ].map((k) => (
          <div key={k.label} className="bg-white rounded-2xl border border-neutral-200 p-3.5">
            <p className="text-[11px] font-semibold text-neutral-500">{k.label}</p>
            <p className={`text-xl font-extrabold font-mono-num mt-1 ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Custom Role Inline Panel */}
      {showRoleCreator && (
        <form
          onSubmit={handleCreateRole}
          className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#111111]">
              {lang === 'ar' ? 'إنشاء قالب دور وظيفي مخصص' : 'Create Custom Role Template'}
            </h3>
            <button
              type="button"
              onClick={() => setShowRoleCreator(false)}
              className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder={lang === 'ar' ? 'الاسم بالعربية' : 'Arabic Role Name'}
              value={roleNameAr}
              onChange={(e) => setRoleNameAr(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              required
              placeholder="English Role Name"
              value={roleNameEn}
              onChange={(e) => setRoleNameEn(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_EMPLOYEE_PERMISSIONS.map((perm) => {
              const checked = rolePerms.includes(perm);
              const lbl = EMPLOYEE_PERMISSION_LABELS[perm];
              return (
                <button
                  key={perm}
                  type="button"
                  onClick={() =>
                    setRolePerms((prev) =>
                      checked ? prev.filter((p) => p !== perm) : [...prev, perm]
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    checked ? 'bg-[#FF5A1F] text-white' : 'bg-neutral-100 text-neutral-700'
                  }`}
                >
                  {lang === 'ar' ? lbl.ar : lang === 'fr' ? lbl.fr : lbl.en}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
          >
            {t.common.save}
          </button>
        </form>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            {
              id: 'directory' as const,
              icon: Users,
              label: `${t.officialTeam.teamDirectory} (${employees.length})`,
            },
            {
              id: 'approvals' as const,
              icon: Film,
              label: `${t.officialTeam.contentApprovals} (${pendingReels.length + pendingStories.length})`,
            },
            {
              id: 'tasks' as const,
              icon: ClipboardList,
              label: `${t.officialTeam.tasksTab} (${summary.openTasks})`,
            },
            {
              id: 'inquiries' as const,
              icon: MessageSquareWarning,
              label: `${t.officialTeam.escalationsTab} (${inquiries.length})`,
            },
            {
              id: 'audit' as const,
              icon: Activity,
              label: t.officialTeam.auditTab,
            },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`admin-team-subtab-${tab.id}`}
              onClick={() => setSubTab(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                subTab === tab.id
                  ? 'bg-[#111111] text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="p-10 bg-white rounded-2xl border border-neutral-200 text-center text-xs text-neutral-500">
          {t.common.loading}
        </div>
      ) : (
        <>
          {/* SUBTAB 1: TEAM DIRECTORY */}
          {subTab === 'directory' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث بالاسم أو البريد أو الوظيفة...'
                        : 'Search by name, email, or role...'
                    }
                    className="w-full ps-9 pe-3 py-2 text-xs border border-neutral-200 rounded-xl"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {(['all', 'active', 'invited', 'suspended'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        statusFilter === st
                          ? 'bg-[#FF5A1F] text-white'
                          : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                      }`}
                    >
                      {getEmpStatusLabel(st)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                {filteredEmployees.length === 0 ? (
                  <div className="p-10 text-center text-xs text-neutral-500">
                    {lang === 'ar' ? 'لا يوجد موظفون مطابقون حالياً.' : 'No matching team employees yet.'}
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {filteredEmployees.map((emp) => (
                      <div
                        key={emp.id}
                        data-testid={`employee-row-${emp.email}`}
                        className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div className="w-11 h-11 rounded-full bg-[#111111] text-white font-extrabold text-sm flex items-center justify-center shrink-0 overflow-hidden">
                            {emp.avatar_url ? (
                              <ProductImage
                                src={emp.avatar_url}
                                alt={emp.full_name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              emp.full_name.slice(0, 2).toUpperCase()
                            )}
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => loadEmployeeProfile(emp.id)}
                                className="text-sm font-extrabold text-[#111111] hover:text-[#FF5A1F] cursor-pointer"
                              >
                                {emp.full_name}
                              </button>
                              <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-800 text-[10px] font-bold">
                                {getRoleDisplay(emp.preset_role)}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  emp.status === 'active'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : emp.status === 'invited'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {getEmpStatusLabel(emp.status)}
                              </span>
                              {emp.requires_content_approval && (
                                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                                  {lang === 'ar' ? 'يتطلب موافقة نشر' : 'Approval Gate'}
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-neutral-500 font-code truncate" dir="ltr">
                              {emp.email}
                              {emp.job_title ? ` · ${emp.job_title}` : ''}
                              {emp.last_active_at
                                ? ` · ${lang === 'ar' ? 'آخر نشاط' : 'Active'} ${emp.last_active_at.slice(0, 10)}`
                                : ''}
                            </p>

                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {emp.permissions.slice(0, 5).map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-0.5 rounded bg-orange-50 text-[#FF5A1F] text-[10px] font-semibold"
                                >
                                  {EMPLOYEE_PERMISSION_LABELS[p]?.[lang] || p}
                                </span>
                              ))}
                              {emp.permissions.length > 5 && (
                                <span className="text-[10px] text-neutral-400 font-mono-num">
                                  +{emp.permissions.length - 5}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`inspect-employee-${emp.email}`}
                            onClick={() => loadEmployeeProfile(emp.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            {lang === 'ar' ? 'الملف والصلاحيات' : 'Profile & Permissions'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenerateInvite(emp.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-[11px] font-semibold hover:bg-neutral-100 cursor-pointer"
                          >
                            {lang === 'ar' ? 'رابط دعوة' : 'Invite'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleEmployeeStatus(emp)}
                            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-[11px] font-semibold hover:bg-neutral-100 cursor-pointer"
                          >
                            {emp.status === 'suspended'
                              ? lang === 'ar'
                                ? 'تفعيل'
                                : 'Activate'
                              : lang === 'ar'
                                ? 'تعليق'
                                : 'Suspend'}
                          </button>
                          <button
                            type="button"
                            data-testid={`remove-employee-${emp.email}`}
                            onClick={() => setConfirmRemoveEmp(emp)}
                            aria-label={t.officialTeam.removeFromTeam}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 2: PENDING CONTENT APPROVAL QUEUE */}
          {subTab === 'approvals' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#FF5A1F]" />
                  <span>
                    {lang === 'ar'
                      ? `الريلز والقصص المعلّقة للمراجعة (${pendingReels.length + pendingStories.length})`
                      : `Pending Employee Reels & Stories (${pendingReels.length + pendingStories.length})`}
                  </span>
                </h3>

                {pendingReels.length === 0 && pendingStories.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-6 text-center">
                    {lang === 'ar'
                      ? 'لا توجد منشورات معلّقة حالياً.'
                      : 'No pending employee content awaiting approval.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {pendingReels.map((reel) => (
                      <div
                        key={reel.id}
                        data-testid={`pending-reel-${reel.id}`}
                        className="rounded-2xl border border-neutral-200 p-4 space-y-3 bg-neutral-50/70"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-20 aspect-[9/14] rounded-xl overflow-hidden bg-black shrink-0">
                            <ProductImage
                              src={reel.cover_url || reel.poster_url}
                              alt={reel.title_ar}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              REEL · {reel.employee?.full_name || 'Staff'}
                            </span>
                            <p className="text-sm font-bold text-[#111111] line-clamp-2">
                              {lang === 'ar' ? reel.title_ar : reel.title_en}
                            </p>
                            <p className="text-xs text-neutral-600 line-clamp-2">
                              {lang === 'ar' ? reel.description_ar : reel.description_en}
                            </p>
                            {reel.product && (
                              <p className="text-[11px] font-semibold text-[#FF5A1F]">
                                {lang === 'ar' ? 'منتج مرتبط:' : 'Linked:'}{' '}
                                {lang === 'ar' ? reel.product.title_ar : reel.product.title_en}
                              </p>
                            )}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={queueRejectReason[reel.id] || ''}
                          onChange={(e) =>
                            setQueueRejectReason((prev) => ({ ...prev, [reel.id]: e.target.value }))
                          }
                          placeholder={
                            lang === 'ar' ? 'ملاحظة عند الإرجاع (اختياري)' : 'Feedback if returning as draft'
                          }
                          className="w-full px-3 py-1.5 text-xs border border-neutral-200 rounded-xl bg-white"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid={`approve-reel-${reel.id}`}
                            onClick={() => handleReviewContent('reel', reel.id, 'approve')}
                            className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'اعتماد ونشر' : 'Approve & Publish'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewContent('reel', reel.id, 'reject')}
                            className="px-3 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold cursor-pointer"
                          >
                            {lang === 'ar' ? 'إرجاع كمسودة' : 'Return Draft'}
                          </button>
                        </div>
                      </div>
                    ))}

                    {pendingStories.map((st) => (
                      <div
                        key={st.id}
                        className="rounded-2xl border border-neutral-200 p-4 space-y-3 bg-neutral-50/70"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-20 aspect-[9/14] rounded-xl overflow-hidden bg-black shrink-0">
                            {st.media_type === 'video' ? (
                              <video src={st.media_url} muted className="w-full h-full object-cover" />
                            ) : (
                              <ProductImage
                                src={st.media_url}
                                alt={st.caption}
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              STORY · {st.employee?.full_name || 'Staff'}
                            </span>
                            <p className="text-xs text-neutral-700 line-clamp-3">{st.caption}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleReviewContent('story', st.id, 'approve')}
                            className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                          >
                            {lang === 'ar' ? 'اعتماد ونشر' : 'Approve & Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewContent('story', st.id, 'reject')}
                            className="px-3 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-bold cursor-pointer"
                          >
                            {lang === 'ar' ? 'إرجاع كمسودة' : 'Return Draft'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 3: TASKS & RESPONSIBILITIES */}
          {subTab === 'tasks' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={(e) => handleAssignTask(e)}
                className="lg:col-span-4 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-extrabold text-[#111111]">
                  {lang === 'ar' ? 'إسناد مهمة جديدة لموظف' : 'Assign Task to Team Member'}
                </h3>
                <select
                  required
                  value={newTaskEmpId}
                  onChange={(e) => setNewTaskEmpId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="">{lang === 'ar' ? 'اختر موظفاً' : 'Select employee'}</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({getRoleDisplay(e.preset_role)})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder={lang === 'ar' ? 'عنوان المهمة' : 'Task title'}
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <textarea
                  rows={2}
                  placeholder={lang === 'ar' ? 'تفاصيل المهمة' : 'Task details / instructions'}
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newTaskPriority}
                    onChange={(e) => setNewTaskPriority(e.target.value as EmployeeTaskPriority)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                  >
                    <option value="low">{getPriorityLabel('low')}</option>
                    <option value="medium">{getPriorityLabel('medium')}</option>
                    <option value="high">{getPriorityLabel('high')}</option>
                    <option value="urgent">{getPriorityLabel('urgent')}</option>
                  </select>
                  <input
                    type="date"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'إسناد المهمة' : 'Assign Task'}
                </button>
              </form>

              <div className="lg:col-span-8 bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                <div className="p-4 border-b border-neutral-100">
                  <h3 className="text-sm font-extrabold text-[#111111]">
                    {t.officialTeam.tasksTab} ({tasksList.length})
                  </h3>
                </div>
                {tasksList.length === 0 ? (
                  <p className="p-8 text-center text-xs text-neutral-500">
                    {lang === 'ar' ? 'لا توجد مهام مسجلة حالياً.' : 'No tasks assigned yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {tasksList.map((task) => (
                      <div key={task.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111111]">{task.title}</span>
                            <span className="px-2 py-0.5 rounded bg-neutral-100 text-[10px] font-bold">
                              {getPriorityLabel(task.priority)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                task.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : task.status === 'submitted_for_review'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {getTaskStatusLabel(task.status)}
                            </span>
                          </div>
                          {task.description && <p className="text-xs text-neutral-600">{task.description}</p>}
                          <p className="text-[11px] text-neutral-500">
                            {task.employee?.full_name || task.employee_id}
                            {task.due_date ? ` · Due ${task.due_date.slice(0, 10)}` : ''}
                          </p>
                          {task.employee_note && (
                            <p className="text-[11px] text-blue-700 bg-blue-50 rounded-lg px-2.5 py-1 mt-1">
                              {lang === 'ar' ? 'ملاحظة الموظف:' : 'Staff note:'} {task.employee_note}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <select
                            value={task.status}
                            onChange={async (e) => {
                              try {
                                await apiFetch(`/api/admin/employee-tasks/${task.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: e.target.value as EmployeeTaskStatus }),
                                });
                                await loadAll();
                              } catch (err: any) {
                                pushToast(err.message, 'error');
                              }
                            }}
                            className="px-2 py-1 text-[11px] border border-neutral-200 rounded-lg bg-white"
                          >
                            <option value="pending">{getTaskStatusLabel('pending')}</option>
                            <option value="in_progress">{getTaskStatusLabel('in_progress')}</option>
                            <option value="submitted_for_review">{getTaskStatusLabel('submitted_for_review')}</option>
                            <option value="completed">{getTaskStatusLabel('completed')}</option>
                            <option value="cancelled">{getTaskStatusLabel('cancelled')}</option>
                          </select>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/api/admin/employee-tasks/${task.id}`, { method: 'DELETE' });
                                await loadAll();
                              } catch (err: any) {
                                pushToast(err.message, 'error');
                              }
                            }}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 4: ESCALATED INQUIRIES */}
          {subTab === 'inquiries' && (
            <div className="space-y-3">
              {inquiries.length === 0 ? (
                <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-xs text-neutral-500">
                  {lang === 'ar'
                    ? 'لا توجد استفسارات عملاء حالياً.'
                    : 'No Official Store support inquiries yet.'}
                </div>
              ) : (
                inquiries.map((iq) => (
                  <div
                    key={iq.id}
                    data-testid={`admin-inquiry-${iq.id}`}
                    className={`bg-white rounded-2xl border p-5 space-y-3 ${
                      iq.status === 'escalated' ? 'border-purple-300 bg-purple-50/20' : 'border-neutral-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-[#111111]">{iq.subject}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              iq.status === 'escalated'
                                ? 'bg-purple-100 text-purple-800'
                                : iq.status === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {getInquiryStatusLabel(iq.status)}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {iq.customer_name} {iq.customer_email ? `(${iq.customer_email})` : ''} ·{' '}
                          {iq.created_at.slice(0, 16).replace('T', ' ')}
                        </p>
                      </div>
                      {iq.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={() => handleAdminInquiryAction(iq.id, 'resolved')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {lang === 'ar' ? 'إغلاق كمحلول' : 'Mark Resolved'}
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-neutral-800 bg-neutral-50 rounded-xl p-3">{iq.message}</p>

                    {iq.escalated_to_admin && iq.escalation_reason && (
                      <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-950">
                        <strong>
                          {lang === 'ar' ? 'سبب التصعيد:' : 'Escalated by staff:'}{' '}
                          {iq.escalated_by?.full_name || 'Support'}:
                        </strong>{' '}
                        {iq.escalation_reason}
                      </div>
                    )}

                    {iq.replies.length > 0 && (
                      <div className="space-y-1.5 ps-3 border-s-2 border-neutral-200">
                        {iq.replies.map((rep) => (
                          <div key={rep.id} className="text-xs bg-neutral-50 rounded-lg p-2.5">
                            <span className="font-bold text-[#111111]">
                              {rep.author_name} ({rep.author_role})
                            </span>
                            <p className="text-neutral-700 mt-0.5">{rep.message}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={inquiryReplyMap[iq.id] || ''}
                        onChange={(e) =>
                          setInquiryReplyMap((prev) => ({ ...prev, [iq.id]: e.target.value }))
                        }
                        placeholder={
                          lang === 'ar' ? 'اكتب رد الإدارة وحلّ المشكلة...' : 'Write Admin resolution reply...'
                        }
                        className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => handleAdminInquiryAction(iq.id, 'resolved')}
                        className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'رد وإغلاق' : 'Reply & Resolve'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* SUBTAB 5: ACTIVITY AUDIT */}
          {subTab === 'audit' && (
            <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
              <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#111111]">
                  {t.officialTeam.auditTab} ({logs.length})
                </h3>
              </div>
              <div className="overflow-x-auto max-h-[460px]">
                <table className="w-full text-xs text-start">
                  <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                    <tr>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الموظف' : 'Employee'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الهدف' : 'Target'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'التاريخ' : 'Timestamp'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="p-3 font-code">{l.employee_email}</td>
                        <td className="p-3 font-bold text-[#111111]">{l.action}</td>
                        <td className="p-3 font-mono-num text-neutral-600">
                          {l.target_type} {l.target_id ? `· ${l.target_id.slice(0, 8)}` : ''}
                        </td>
                        <td className="p-3 font-mono-num text-neutral-500">
                          {l.created_at.slice(0, 16).replace('T', ' ')}
                        </td>
                      </tr>
                    ))}
                    {logs.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-8 text-center text-neutral-500">
                          {t.common.noResults}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ADD / INVITE EMPLOYEE MODAL */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateEmployee}
            data-testid="add-employee-modal"
            className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h3 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#FF5A1F]" />
                <span>{t.officialTeam.addOrInvite}</span>
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-neutral-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActivationMode('invite')}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  activationMode === 'invite' ? 'bg-white text-[#111111] shadow-xs' : 'text-neutral-600'
                }`}
              >
                {lang === 'ar' ? 'إرسال دعوة تفعيل' : 'Invite via Link'}
              </button>
              <button
                type="button"
                onClick={() => setActivationMode('direct_existing')}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  activationMode === 'direct_existing'
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-neutral-600'
                }`}
              >
                {lang === 'ar' ? 'إضافة حساب مسجل مباشرة' : 'Add Existing Account'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                data-testid="emp-name-input"
                className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
              <input
                type="email"
                required
                dir="ltr"
                placeholder="staff@bazarooo.com"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
                data-testid="emp-email-input"
                className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
              />
              <input
                type="text"
                dir="ltr"
                placeholder="+2126..."
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
                className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
              />
              <input
                type="text"
                placeholder={lang === 'ar' ? 'المسمى الوظيفي' : 'Position / Job Title'}
                value={empTitle}
                onChange={(e) => setEmpTitle(e.target.value)}
                className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1">
                  {lang === 'ar' ? 'الدور الوظيفي' : 'Assigned Role'}
                </label>
                <select
                  value={empPreset}
                  onChange={(e) => handleSelectPreset(e.target.value as EmployeeRolePreset)}
                  data-testid="emp-preset-select"
                  className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                >
                  {Object.entries(EMPLOYEE_ROLE_PRESET_PERMISSIONS).map(([code, def]) => (
                    <option key={code} value={code}>
                      {lang === 'ar' ? def.name_ar : lang === 'fr' ? def.name_fr : def.name_en}
                    </option>
                  ))}
                  {roles
                    .filter((r) => !r.is_system)
                    .map((r) => (
                      <option key={r.code} value={r.code}>
                        {lang === 'ar' ? r.name_ar : r.name_en}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={empRequiresApproval}
                    onChange={(e) => setEmpRequiresApproval(e.target.checked)}
                    data-testid="emp-requires-approval-checkbox"
                    className="rounded border-neutral-300"
                  />
                  <span>
                    {lang === 'ar'
                      ? 'يتطلب موافقة الإدارة قبل نشر الريلز والقصص'
                      : 'Require Admin Approval before publishing Reels/Stories'}
                  </span>
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-neutral-600">
                {lang === 'ar' ? 'الصلاحيات الدقيقة' : 'Granular Permissions'}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto p-3 rounded-xl border border-neutral-200 bg-neutral-50">
                {ALL_EMPLOYEE_PERMISSIONS.map((perm) => {
                  const checked = empPerms.includes(perm);
                  const lbl = EMPLOYEE_PERMISSION_LABELS[perm];
                  return (
                    <label key={perm} className="flex items-center gap-2 text-[11px] font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEmpPerms((prev) =>
                            checked ? prev.filter((p) => p !== perm) : [...prev, perm]
                          )
                        }
                        className="rounded border-neutral-300"
                      />
                      <span>{lang === 'ar' ? lbl.ar : lang === 'fr' ? lbl.fr : lbl.en}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <textarea
              rows={2}
              placeholder={lang === 'ar' ? 'مهام أولية (سطر لكل مهمة)' : 'Initial responsibilities (one per line)'}
              value={empTasksText}
              onChange={(e) => setEmpTasksText(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              placeholder={lang === 'ar' ? 'ملاحظات إدارية داخلية' : 'Internal admin notes (optional)'}
              value={empNotes}
              onChange={(e) => setEmpNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 text-xs font-bold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={submittingCreate}
                data-testid="emp-create-submit"
                className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {activationMode === 'direct_existing'
                  ? lang === 'ar'
                    ? 'إضافة وتفعيل الموظف'
                    : 'Add & Activate Employee'
                  : lang === 'ar'
                    ? 'إنشاء الموظف وتوليد الدعوة'
                    : 'Create Employee & Generate Invite'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EMPLOYEE PROFILE INSPECTION & EDIT DRAWER */}
      {selectedEmpId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div
            data-testid="employee-profile-drawer"
            className="w-full max-w-2xl bg-white h-full overflow-y-auto p-6 space-y-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
              <h3 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#FF5A1F]" />
                <span>{lang === 'ar' ? 'ملف الموظف وصلاحياته' : 'Employee Profile & Controls'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedEmpId(null);
                  setEmpDetail(null);
                }}
                className="p-2 rounded-lg hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingDetail || !empDetail ? (
              <div className="py-12 text-center text-xs text-neutral-500">{t.common.loading}</div>
            ) : (
              <>
                {/* Profile Header */}
                <div className="bg-neutral-50 rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-14 h-14 rounded-full bg-[#111111] text-white font-extrabold flex items-center justify-center overflow-hidden">
                      {empDetail.employee.avatar_url ? (
                        <ProductImage
                          src={empDetail.employee.avatar_url}
                          alt={empDetail.employee.full_name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        empDetail.employee.full_name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-base font-extrabold text-[#111111]">
                          {empDetail.employee.full_name}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            empDetail.employee.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : empDetail.employee.status === 'invited'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {getEmpStatusLabel(empDetail.employee.status)}
                        </span>
                      </div>
                      <p className="text-xs font-code text-neutral-600" dir="ltr">
                        {empDetail.employee.email}
                      </p>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        {lang === 'ar' ? 'أضيف:' : 'Added:'} {empDetail.employee.created_at.slice(0, 10)}
                        {empDetail.employee.last_active_at
                          ? ` · ${lang === 'ar' ? 'آخر نشاط:' : 'Last Active:'} ${empDetail.employee.last_active_at
                              .slice(0, 16)
                              .replace('T', ' ')}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleEmployeeStatus(empDetail.employee)}
                      className="px-3 py-1.5 rounded-xl border border-neutral-300 bg-white text-xs font-bold cursor-pointer"
                    >
                      {empDetail.employee.status === 'suspended'
                        ? lang === 'ar'
                          ? 'إعادة التفعيل'
                          : 'Activate'
                        : lang === 'ar'
                          ? 'إيقاف الحساب'
                          : 'Suspend'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveEmp(empDetail.employee)}
                      className="px-3 py-1.5 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
                    >
                      {t.officialTeam.removeFromTeam}
                    </button>
                  </div>
                </div>

                {/* Authored Official Store Stats */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-neutral-200 p-3 text-center">
                    <p className="text-[11px] text-neutral-500">{lang === 'ar' ? 'منتجات أنشأها' : 'Products Created'}</p>
                    <p className="text-lg font-extrabold font-mono-num mt-0.5">
                      {empDetail.authoredCounts.products}
                    </p>
                  </div>
                  <div className="rounded-xl border border-neutral-200 p-3 text-center">
                    <p className="text-[11px] text-neutral-500">{lang === 'ar' ? 'ريلز نشرها' : 'Reels Published'}</p>
                    <p className="text-lg font-extrabold font-mono-num mt-0.5">
                      {empDetail.authoredCounts.reels}
                    </p>
                  </div>
                  <div className="rounded-xl border border-neutral-200 p-3 text-center">
                    <p className="text-[11px] text-neutral-500">{lang === 'ar' ? 'قصص نشرها' : 'Stories Published'}</p>
                    <p className="text-lg font-extrabold font-mono-num mt-0.5">
                      {empDetail.authoredCounts.stories}
                    </p>
                  </div>
                </div>

                {/* Edit Role & Permissions */}
                <div className="rounded-2xl border border-neutral-200 p-4 space-y-3">
                  <h4 className="text-sm font-extrabold text-[#111111]">
                    {lang === 'ar' ? 'تعديل الدور والصلاحيات' : 'Edit Role, Position & Permissions'}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'المسمى الوظيفي' : 'Job Title'}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'الهاتف' : 'Phone'}
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                    />
                  </div>
                  <select
                    value={editPreset}
                    onChange={(e) => handleSelectEditPreset(e.target.value as EmployeeRolePreset)}
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                  >
                    {Object.entries(EMPLOYEE_ROLE_PRESET_PERMISSIONS).map(([code, def]) => (
                      <option key={code} value={code}>
                        {lang === 'ar' ? def.name_ar : lang === 'fr' ? def.name_fr : def.name_en}
                      </option>
                    ))}
                    {roles
                      .filter((r) => !r.is_system)
                      .map((r) => (
                        <option key={r.code} value={r.code}>
                          {lang === 'ar' ? r.name_ar : r.name_en}
                        </option>
                      ))}
                  </select>

                  <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editApprovalGate}
                      onChange={(e) => setEditApprovalGate(e.target.checked)}
                    />
                    <span>
                      {lang === 'ar'
                        ? 'يتطلب موافقة الإدارة قبل نشر الريلز والقصص'
                        : 'Require Admin Approval before publishing Reels/Stories'}
                    </span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    {ALL_EMPLOYEE_PERMISSIONS.map((perm) => {
                      const checked = editPerms.includes(perm);
                      const lbl = EMPLOYEE_PERMISSION_LABELS[perm];
                      return (
                        <label key={perm} className="flex items-center gap-2 text-[11px] font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setEditPerms((prev) =>
                                checked ? prev.filter((p) => p !== perm) : [...prev, perm]
                              )
                            }
                          />
                          <span>{lang === 'ar' ? lbl.ar : lang === 'fr' ? lbl.fr : lbl.en}</span>
                        </label>
                      );
                    })}
                  </div>

                  <textarea
                    rows={2}
                    placeholder={lang === 'ar' ? 'ملاحظات إدارية' : 'Admin notes'}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />

                  <button
                    type="button"
                    disabled={savingEmpEdit}
                    onClick={handleSaveEmployeeEdit}
                    data-testid="save-employee-profile-btn"
                    className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingEmpEdit ? t.common.loading : t.common.save}
                  </button>
                </div>

                {/* Employee Tasks + Quick Assign */}
                <div className="rounded-2xl border border-neutral-200 p-4 space-y-3">
                  <h4 className="text-sm font-extrabold text-[#111111]">
                    {t.officialTeam.tasksTab} ({empDetail.tasks.length})
                  </h4>
                  <form onSubmit={(e) => handleAssignTask(e, empDetail.employee.id)} className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder={lang === 'ar' ? 'مهمة جديدة سريعة...' : 'Quick assign task...'}
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                    >
                      {lang === 'ar' ? 'إسناد' : 'Assign'}
                    </button>
                  </form>
                  <div className="space-y-1.5">
                    {empDetail.tasks.map((tk) => (
                      <div
                        key={tk.id}
                        className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-100 flex items-center justify-between text-xs"
                      >
                        <span className="font-semibold text-[#111111]">{tk.title}</span>
                        <span className="px-2 py-0.5 rounded bg-white border border-neutral-200 text-[10px]">
                          {getTaskStatusLabel(tk.status)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recent Actions Timeline */}
                <div className="rounded-2xl border border-neutral-200 p-4 space-y-2">
                  <h4 className="text-sm font-extrabold text-[#111111]">
                    {lang === 'ar' ? 'سجل الإجراءات الأخيرة' : 'Recent Actions'}
                  </h4>
                  {empDetail.activityLogs.length === 0 ? (
                    <p className="text-xs text-neutral-500">{t.common.noResults}</p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {empDetail.activityLogs.map((l) => (
                        <div
                          key={l.id}
                          className="p-2.5 rounded-xl bg-neutral-50 flex items-center justify-between text-xs"
                        >
                          <span className="font-bold text-[#111111]">{l.action}</span>
                          <span className="font-mono-num text-neutral-500">
                            {l.created_at.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* REMOVE FROM TEAM CONFIRMATION MODAL */}
      {confirmRemoveEmp && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            data-testid="confirm-remove-employee-modal"
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-3 text-red-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-extrabold text-[#111111]">
                {t.officialTeam.removeFromTeam}: {confirmRemoveEmp.full_name}
              </h3>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">{t.officialTeam.preserveNotice}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRemoveEmp(null)}
                className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-bold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={removingEmp}
                data-testid="confirm-remove-employee-btn"
                onClick={handleConfirmRemoveEmployee}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {removingEmp ? t.common.loading : t.officialTeam.removeFromTeam}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
