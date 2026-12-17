import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  DatabaseBackup,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/utils';
import {
  Button,
  Card,
  FieldLabel,
  Input,
  Modal,
  PageLoader,
  Select,
  StatusLabel,
  Textarea,
} from '../components/ui/primitives';

export const WhatsAppPage: React.FC = () => {
  const [settings, setSettings] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [customerId, setCustomerId] = useState('');
  const [phone, setPhone] = useState('');
  const [messageType, setMessageType] = useState<'INVOICE' | 'PAYMENT_CONFIRM' | 'REMINDER' | 'ORDER' | 'PROMO' | 'DAILY_SUMMARY'>('REMINDER');
  const [message, setMessage] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');

  useEffect(() => {
    Promise.all([apiRequest('/api/settings'), apiRequest('/api/customers'), apiRequest('/api/dashboard')])
      .then(([st, custs, dash]) => {
        setSettings(st);
        setCustomers(custs);
        setDashboard(dash);
        const firstNamed = custs.find((c: any) => c.mobile !== '0000000000') || custs[0];
        if (firstNamed) {
          setCustomerId(String(firstNamed.id));
          setPhone(firstNamed.mobile);
          setMessage(`Dear ${firstNamed.full_name}, friendly reminder from ${st.store_name}: pending balance is ${formatINR(firstNamed.outstanding_balance)}.`);
        }
      })
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, []);

  const applyTemplate = (type: typeof messageType) => {
    setMessageType(type);
    const cust = customers.find((c) => String(c.id) === customerId);
    if (type === 'DAILY_SUMMARY' && dashboard) {
      setMessage(
        `Daily Pharmacy Summary (${new Date().toISOString().slice(0, 10)}): Today's Sales ${formatINR(dashboard.kpis.todaySales)} (${dashboard.kpis.todayBills} bills), Monthly Revenue ${formatINR(dashboard.kpis.monthlyRevenue)}, Pending Receivables ${formatINR(dashboard.kpis.pendingCustomerPayments)}.`
      );
      return;
    }
    if (cust && settings) {
      if (type === 'REMINDER') {
        setMessage(`Dear ${cust.full_name}, friendly reminder from ${settings.store_name}: your pending balance is ${formatINR(cust.outstanding_balance)}.`);
      } else if (type === 'PAYMENT_CONFIRM') {
        setMessage(`Thank you ${cust.full_name}! Your payment at ${settings.store_name} has been received and updated in your ledger.`);
      } else if (type === 'ORDER') {
        setMessage(`Hello ${cust.full_name}, your medicine order is ready for pickup at ${settings.store_name}.`);
      } else if (type === 'PROMO') {
        setMessage(`Wellness Update from ${settings.store_name}: Seasonal preventive health check & supplement combos are available this week.`);
      }
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFallbackUrl('');
    try {
      const res = await apiRequest('/api/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId ? Number(customerId) : undefined,
          phone,
          message,
          messageType,
        }),
      });
      if (res.mode === 'CLOUD_API') {
        toast.success('Message delivered via WhatsApp Business Cloud API');
      } else {
        setFallbackUrl(res.fallbackUrl);
        toast.info('API token not set on server — Click-to-Chat link generated below');
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <PageLoader label="Loading WhatsApp console..." />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">WhatsApp Business Communication</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Send invoices, payment confirmations, due reminders, order alerts, and admin daily summaries.
        </p>
      </div>

      {!settings?.whatsappEnvConfigured && (
        <Card className="p-4 bg-sky-50/60 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900">
          <p className="text-xs font-semibold text-sky-900 dark:text-sky-200">
            WhatsApp Cloud API Credentials Not Set — Click-to-Chat Fallback Active
          </p>
          <p className="text-xs text-sky-800 dark:text-sky-300 mt-1">
            To send automated server-side messages via Meta WhatsApp Cloud API, set <code className="font-mono">WHATSAPP_API_TOKEN</code> and <code className="font-mono">WHATSAPP_PHONE_NUMBER_ID</code> in environment secrets. Until then, every dispatch generates a verified Click-to-Chat link.
          </p>
        </Card>
      )}

      <Card className="p-6 max-w-2xl">
        <form onSubmit={handleSend} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel>Recipient Customer</FieldLabel>
              <Select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  const c = customers.find((x) => String(x.id) === e.target.value);
                  if (c) setPhone(c.mobile);
                }}
              >
                {customers.filter((c) => c.mobile !== '0000000000').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.mobile}) {c.whatsapp_opt_in ? '· Opted In' : '· No Promo Consent'}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel required>WhatsApp Number</FieldLabel>
              <Input required value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>

          <div>
            <FieldLabel>Message Template</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'REMINDER', label: 'Payment Reminder' },
                { id: 'PAYMENT_CONFIRM', label: 'Payment Confirm' },
                { id: 'ORDER', label: 'Order Ready' },
                { id: 'DAILY_SUMMARY', label: 'Admin Daily Summary' },
                { id: 'PROMO', label: 'Promo (Opt-in Only)' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyTemplate(t.id as any)}
                  className={`px-3 py-1.5 text-xs rounded-lg border cursor-pointer ${
                    messageType === t.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel required>Message Body</FieldLabel>
            <Textarea rows={4} required value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>

          <Button type="submit" variant="emerald">
            <MessageCircle className="w-4 h-4" /> Send WhatsApp Message
          </Button>
        </form>

        {fallbackUrl && (
          <div className="mt-4 p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-between gap-3">
            <span className="text-xs text-emerald-800 dark:text-emerald-300">Click-to-Chat link ready:</span>
            <a
              href={fallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
            >
              Open in WhatsApp
            </a>
          </div>
        )}
      </Card>
    </div>
  );
};

export const NotificationsPage: React.FC<{ onCountChanged?: () => void }> = ({ onCountChanged }) => {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/notifications');
      setList(res.notifications);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markRead = async (id?: number) => {
    await apiRequest('/api/notifications/mark-read', { method: 'POST', body: JSON.stringify(id ? { id } : {}) });
    await load();
    onCountChanged?.();
  };

  const refreshAlerts = async () => {
    await apiRequest('/api/notifications/refresh', { method: 'POST' });
    await load();
    onCountChanged?.();
    toast.success('Recalculated stock, expiry, and payment alerts');
  };

  if (loading) return <PageLoader label="Loading notifications..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Notifications & Compliance Alerts</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time alerts for low stock, expired batches, near-expiry stock, and pending payments.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={refreshAlerts}>
            <RefreshCw className="w-3.5 h-3.5" /> Scan Alerts
          </Button>
          <Button size="sm" variant="outline" onClick={() => markRead()}>
            <Check className="w-3.5 h-3.5" /> Mark All Read
          </Button>
        </div>
      </div>

      <Card className="divide-y divide-slate-100 dark:divide-slate-800">
        {list.map((n) => (
          <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.is_read ? 'opacity-65' : ''}`}>
            <div className="flex items-start gap-3">
              <Bell className={`w-4 h-4 mt-0.5 shrink-0 ${n.severity === 'CRITICAL' ? 'text-red-500' : n.severity === 'WARNING' ? 'text-amber-500' : 'text-sky-500'}`} />
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                  <StatusLabel tone={n.severity === 'CRITICAL' ? 'red' : n.severity === 'WARNING' ? 'amber' : 'sky'}>
                    {n.type.replace(/_/g, ' ')}
                  </StatusLabel>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{n.message}</p>
                <p className="text-[11px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</p>
              </div>
            </div>
            {!n.is_read && (
              <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>Mark Read</Button>
            )}
          </div>
        ))}
        {list.length === 0 && <div className="p-10 text-center text-sm text-slate-500">No active notifications.</div>}
      </Card>
    </div>
  );
};

export const UsersRolesPage: React.FC = () => {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'users' | 'roles' | 'audit'>('users');
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [userForm, setUserForm] = useState({ fullName: '', email: '', phone: '', roleId: '', password: '', isActive: true });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [u, r, a] = await Promise.all([
        apiRequest('/api/users'),
        apiRequest('/api/roles'),
        apiRequest('/api/audit-logs'),
      ]);
      setUsers(u);
      setRoles(r);
      setAuditLogs(a);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: userForm.fullName,
            phone: userForm.phone,
            roleId: Number(userForm.roleId),
            isActive: userForm.isActive,
            password: userForm.password,
          }),
        });
        toast.success('Staff account updated');
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: userForm.fullName,
            email: userForm.email,
            phone: userForm.phone,
            roleId: Number(userForm.roleId),
            password: userForm.password,
          }),
        });
        toast.success('Staff account created');
      }
      setUserModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const togglePermission = async (role: any, permIdx: number, field: 'can_view' | 'can_create' | 'can_edit' | 'can_delete') => {
    const updated = role.permissions.map((p: any, i: number) =>
      i === permIdx ? { ...p, [field]: p[field] ? 0 : 1 } : p
    );
    try {
      await apiRequest(`/api/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({
          permissions: updated.map((p: any) => ({
            module: p.module,
            can_view: Boolean(p.can_view),
            can_create: Boolean(p.can_create),
            can_edit: Boolean(p.can_edit),
            can_delete: Boolean(p.can_delete),
          })),
        }),
      });
      setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, permissions: updated } : r)));
      toast.success('Permission updated');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <PageLoader label="Loading users, roles & audit trail..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Users, RBAC Roles & Audit Logs</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage staff credentials, fine-grained module permissions, and immutable security audit logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'users', label: 'Staff Users' },
              { id: 'roles', label: 'Role Matrix' },
              { id: 'audit', label: 'Audit Logs' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tab === t.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'users' && (
            <Button
              size="sm"
              onClick={() => {
                setEditingUser(null);
                setUserForm({ fullName: '', email: '', phone: '', roleId: String(roles[1]?.id || roles[0]?.id || ''), password: '', isActive: true });
                setUserModalOpen(true);
              }}
            >
              <Plus className="w-4 h-4" /> Add Staff User
            </Button>
          )}
        </div>
      </div>

      {tab === 'users' && (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left px-4 py-3">Name</th>
                <th className="text-left px-4 py-3">Email</th>
                <th className="text-left px-4 py-3">Role</th>
                <th className="text-left px-4 py-3">Last Login</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-medium">{u.full_name}</td>
                  <td className="px-4 py-3 text-xs">{u.email}</td>
                  <td className="px-4 py-3">
                    <StatusLabel tone="sky">{u.role_name}</StatusLabel>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(u.last_login_at)}</td>
                  <td className="px-4 py-3">
                    <StatusLabel tone={u.is_active ? 'emerald' : 'red'}>{u.is_active ? 'Active' : 'Disabled'}</StatusLabel>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingUser(u);
                        setUserForm({
                          fullName: u.full_name,
                          email: u.email,
                          phone: u.phone || '',
                          roleId: String(u.role_id),
                          password: '',
                          isActive: Boolean(u.is_active),
                        });
                        setUserModalOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'roles' && (
        <div className="space-y-6">
          {roles.map((r) => (
            <Card key={r.id} className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Shield className="w-4 h-4 text-sky-600" /> {r.name}
                  </h3>
                  <p className="text-xs text-slate-500">{r.description}</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <tr>
                      <th className="text-left px-4 py-2">Module</th>
                      <th className="text-center px-4 py-2">View</th>
                      <th className="text-center px-4 py-2">Create</th>
                      <th className="text-center px-4 py-2">Edit</th>
                      <th className="text-center px-4 py-2">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {r.permissions.map((p: any, idx: number) => (
                      <tr key={p.module}>
                        <td className="px-4 py-2 font-medium capitalize">{p.module}</td>
                        {(['can_view', 'can_create', 'can_edit', 'can_delete'] as const).map((field) => (
                          <td key={field} className="px-4 py-2 text-center">
                            <input
                              type="checkbox"
                              disabled={r.name === 'ADMIN'}
                              checked={Boolean(p[field])}
                              onChange={() => togglePermission(r, idx, field)}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3">Timestamp</th>
                  <th className="text-left px-4 py-3">User</th>
                  <th className="text-left px-4 py-3">Action</th>
                  <th className="text-left px-4 py-3">Entity</th>
                  <th className="text-left px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{formatDateTime(log.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{log.user_name}</td>
                    <td className="px-4 py-2.5 font-mono">{log.action}</td>
                    <td className="px-4 py-2.5">{log.entity_type}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={userModalOpen} onClose={() => setUserModalOpen(false)} title={editingUser ? 'Edit Staff User' : 'Create Staff Account'} maxWidth="max-w-md">
        <form onSubmit={handleSaveUser} className="space-y-3">
          <div>
            <FieldLabel required>Full Name</FieldLabel>
            <Input required value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} />
          </div>
          {!editingUser && (
            <div>
              <FieldLabel required>Email</FieldLabel>
              <Input type="email" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} />
            </div>
          )}
          <div>
            <FieldLabel>Phone</FieldLabel>
            <Input value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} />
          </div>
          <div>
            <FieldLabel required>Role</FieldLabel>
            <Select value={userForm.roleId} onChange={(e) => setUserForm({ ...userForm, roleId: e.target.value })}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel required={!editingUser}>{editingUser ? 'New Password (leave blank to keep)' : 'Password (min 8 chars)'}</FieldLabel>
            <Input type="password" required={!editingUser} minLength={editingUser ? 0 : 8} value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
          </div>
          {editingUser && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={userForm.isActive} onChange={(e) => setUserForm({ ...userForm, isActive: e.target.checked })} />
              Account Active
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setUserModalOpen(false)}>Cancel</Button>
            <Button type="submit">{editingUser ? 'Save Changes' : 'Create User'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const SettingsPage: React.FC<{
  darkMode: boolean;
  onToggleDark: () => void;
}> = ({ darkMode, onToggleDark }) => {
  const [form, setForm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest('/api/settings')
      .then((s) => {
        setForm({
          storeName: s.store_name || '',
          logoData: s.logo_data || '',
          address: s.address || '',
          phone: s.phone || '',
          email: s.email || '',
          gstin: s.gstin || '',
          drugLicenseNo: s.drug_license_no || '',
          stateCode: s.state_code || '27',
          invoicePrefix: s.invoice_prefix || 'INV',
          thermalWidth: s.thermal_width || '80mm',
          defaultGst: String(s.default_gst ?? 12),
          whatsappProvider: s.whatsapp_provider || 'META_CLOUD_API',
          whatsappApiUrl: s.whatsapp_api_url || '',
          whatsappPhoneId: s.whatsapp_phone_id || '',
          whatsappTemplateInvoice: s.whatsapp_template_invoice || '',
          whatsappTemplateReminder: s.whatsapp_template_reminder || '',
          whatsappTemplateSummary: s.whatsapp_template_summary || '',
          lowStockAlertEnabled: Boolean(s.low_stock_alert_enabled),
          expiryAlertDays: String(s.expiry_alert_days ?? 90),
        });
      })
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          defaultGst: Number(form.defaultGst),
          expiryAlertDays: Number(form.expiryAlertDays),
        }),
      });
      toast.success('Store settings saved');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const snap = await apiRequest('/api/backup/export');
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('Database JSON backup downloaded');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRestoreBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        await apiRequest('/api/backup/restore', { method: 'POST', body: JSON.stringify(parsed) });
        toast.success('Backup verified and settings restored');
      } catch (err: any) {
        toast.error(err.message || 'Invalid backup file');
      }
    };
    reader.readAsText(file);
  };

  if (loading || !form) return <PageLoader label="Loading store settings..." />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Store Settings, GST & Database Backup</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure pharmacy identity, Drug Licence, GSTIN, thermal printer size, WhatsApp templates, theme, and backups.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">Medical Store & Regulatory Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Medical Store Name</FieldLabel>
              <Input required value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Phone Number</FieldLabel>
              <Input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Store Email</FieldLabel>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <FieldLabel>GSTIN</FieldLabel>
              <Input className="font-mono" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Drug Licence Number (Form 20/21)</FieldLabel>
              <Input className="font-mono" value={form.drugLicenseNo} onChange={(e) => setForm({ ...form, drugLicenseNo: e.target.value })} />
            </div>
            <div>
              <FieldLabel>State Code</FieldLabel>
              <Input className="font-mono" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <FieldLabel required>Store Address</FieldLabel>
              <Input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">Invoice, GST & Alert Preferences</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <FieldLabel>Invoice Prefix</FieldLabel>
              <Input className="font-mono" value={form.invoicePrefix} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Default Thermal Width</FieldLabel>
              <Select value={form.thermalWidth} onChange={(e) => setForm({ ...form, thermalWidth: e.target.value })}>
                <option value="80mm">80mm Thermal</option>
                <option value="58mm">58mm Thermal</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Default GST %</FieldLabel>
              <Select value={form.defaultGst} onChange={(e) => setForm({ ...form, defaultGst: e.target.value })}>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Expiry Alert Window (Days)</FieldLabel>
              <Input type="number" min={15} max={365} value={form.expiryAlertDays} onChange={(e) => setForm({ ...form, expiryAlertDays: e.target.value })} />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">WhatsApp Templates</h3>
          <div>
            <FieldLabel>Invoice Template</FieldLabel>
            <Input value={form.whatsappTemplateInvoice} onChange={(e) => setForm({ ...form, whatsappTemplateInvoice: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Payment Reminder Template</FieldLabel>
            <Input value={form.whatsappTemplateReminder} onChange={(e) => setForm({ ...form, whatsappTemplateReminder: e.target.value })} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Configuration'}</Button>
          </div>
        </Card>
      </form>

      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold">Theme & Database Backup / Restore</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Switch between clinical light & dark surfaces or download/restore a JSON database snapshot.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onToggleDark}>
            Theme: {darkMode ? 'Dark Mode' : 'Light Mode'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleDownloadBackup}>
            <DatabaseBackup className="w-4 h-4" /> Export Backup
          </Button>
          <label className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload className="w-3.5 h-3.5" /> Restore Backup
            <input type="file" accept="application/json" onChange={handleRestoreBackup} className="hidden" />
          </label>
        </div>
      </Card>
    </div>
  );
};
