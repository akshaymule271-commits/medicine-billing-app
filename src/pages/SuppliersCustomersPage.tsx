import React, { useEffect, useState } from 'react';
import { BookOpen, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { formatDate, formatDateTime, formatINR, generateInvoicePdf } from '../lib/utils';
import {
  Button,
  Card,
  ConfirmDialog,
  FieldLabel,
  Input,
  Modal,
  PageLoader,
  StatusLabel,
} from '../components/ui/primitives';

export const SuppliersPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [ledger, setLedger] = useState<any>(null);
  const [form, setForm] = useState({
    companyName: '',
    contactPerson: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
  });

  const canCreate = hasModuleAccess(user, 'suppliers', 'create');
  const canEdit = hasModuleAccess(user, 'suppliers', 'edit');

  const loadSuppliers = async () => {
    setLoading(true);
    try {
      setSuppliers(await apiRequest('/api/suppliers'));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
        toast.success('Supplier updated');
      } else {
        await apiRequest('/api/suppliers', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Supplier added');
      }
      setFormOpen(false);
      loadSuppliers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openLedger = async (id: number) => {
    try {
      setLedger(await apiRequest(`/api/suppliers/${id}/ledger`));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <PageLoader label="Loading suppliers..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Suppliers & Wholesale Ledger</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage distributors, GSTIN details, purchase history, and outstanding payable balances.
          </p>
        </div>
        {canCreate && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setForm({ companyName: '', contactPerson: '', phone: '', email: '', gstin: '', address: '' });
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" /> Add Supplier
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Company & Contact</th>
                <th className="text-left px-4 py-3 font-medium">Phone / Email</th>
                <th className="text-left px-4 py-3 font-medium">GSTIN</th>
                <th className="text-right px-4 py-3 font-medium">Purchases</th>
                <th className="text-right px-4 py-3 font-medium">Outstanding</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{s.company_name}</div>
                    <div className="text-xs text-slate-400">{s.contact_person || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-mono">{s.phone}</div>
                    <div className="text-slate-400">{s.email || '-'}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{s.gstin || '-'}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs">
                    {formatINR(s.total_purchased)} ({s.purchase_count})
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-amber-600 dark:text-amber-400">
                    {formatINR(s.outstanding_balance)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => openLedger(s.id)}>
                        <BookOpen className="w-3.5 h-3.5" /> Ledger
                      </Button>
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditing(s);
                            setForm({
                              companyName: s.company_name,
                              contactPerson: s.contact_person || '',
                              phone: s.phone,
                              email: s.email || '',
                              gstin: s.gstin || '',
                              address: s.address || '',
                            });
                            setFormOpen(true);
                          }}
                        >
                          <Pencil className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit Supplier' : 'Add Supplier'} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <FieldLabel required>Company Name</FieldLabel>
            <Input required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Contact Person</FieldLabel>
              <Input value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Phone</FieldLabel>
              <Input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Email</FieldLabel>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <FieldLabel>GSTIN</FieldLabel>
              <Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
            </div>
          </div>
          <div>
            <FieldLabel>Address</FieldLabel>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">Save Supplier</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(ledger)}
        onClose={() => setLedger(null)}
        title={`Supplier Ledger — ${ledger?.supplier?.company_name || ''}`}
        subtitle={`Outstanding Payable: ${formatINR(ledger?.supplier?.outstanding_balance)}`}
        maxWidth="max-w-3xl"
      >
        {ledger && (
          <div className="space-y-5">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Purchase History</h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="text-left px-3 py-2">Purchase #</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-right px-3 py-2">Total</th>
                      <th className="text-right px-3 py-2">Paid</th>
                      <th className="text-left px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ledger.purchases.map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-mono">{p.purchase_number}</td>
                        <td className="px-3 py-2 font-mono">{formatDate(p.purchase_date)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(p.total_amount)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(p.paid_amount)}</td>
                        <td className="px-3 py-2">{p.payment_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Payments Made</h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="text-left px-3 py-2">Ref #</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Mode</th>
                      <th className="text-right px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ledger.payments.map((pay: any) => (
                      <tr key={pay.id}>
                        <td className="px-3 py-2 font-mono">{pay.reference_number}</td>
                        <td className="px-3 py-2 font-mono">{formatDateTime(pay.payment_date)}</td>
                        <td className="px-3 py-2">{pay.payment_method}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(pay.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export const CustomersPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [ledger, setLedger] = useState<any>(null);
  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    email: '',
    address: '',
    gstin: '',
    whatsappOptIn: false,
  });

  const canCreate = hasModuleAccess(user, 'customers', 'create');
  const canEdit = hasModuleAccess(user, 'customers', 'edit');
  const canDelete = hasModuleAccess(user, 'customers', 'delete');

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      setCustomers(await apiRequest(`/api/customers${qs}`));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/customers/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
        toast.success('Customer updated');
      } else {
        await apiRequest('/api/customers', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Customer registered');
      }
      setFormOpen(false);
      loadCustomers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/customers/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Customer deleted');
      setDeleteTarget(null);
      loadCustomers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openLedger = async (id: number) => {
    try {
      setLedger(await apiRequest(`/api/customers/${id}/ledger`));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const downloadInvoicePdf = async (saleId: number) => {
    try {
      const data = await apiRequest(`/api/sales/${saleId}`);
      generateInvoicePdf({ ...data, format: 'A4' });
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Customers & Patient Ledger</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track patient profiles, purchase history, pending balances, WhatsApp consent, and invoice downloads.
          </p>
        </div>
        {canCreate && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setForm({ fullName: '', mobile: '', email: '', address: '', gstin: '', whatsappOptIn: true });
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" /> Add Customer
          </Button>
        )}
      </div>

      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadCustomers();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input className="pl-9" placeholder="Search customer name, mobile, email..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">Search</Button>
        </form>
      </Card>

      {loading ? (
        <PageLoader />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Mobile / Email</th>
                  <th className="text-left px-4 py-3 font-medium">Registered</th>
                  <th className="text-right px-4 py-3 font-medium">Total Sales</th>
                  <th className="text-right px-4 py-3 font-medium">Pending Due</th>
                  <th className="text-right px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{c.full_name}</span>
                        {Boolean(c.whatsapp_opt_in) && <StatusLabel tone="emerald">WA Opt-In</StatusLabel>}
                      </div>
                      <div className="text-xs font-mono text-slate-400">{c.customer_code}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono">{c.mobile === '0000000000' ? 'Walk-in Counter' : c.mobile}</div>
                      <div className="text-slate-400">{c.email || '-'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDate(c.created_at)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {formatINR(c.total_spent)} ({c.bill_count})
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {c.outstanding_balance > 0 ? formatINR(c.outstanding_balance) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => openLedger(c.id)}>
                          <BookOpen className="w-3.5 h-3.5" /> Ledger
                        </Button>
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditing(c);
                              setForm({
                                fullName: c.full_name,
                                mobile: c.mobile,
                                email: c.email || '',
                                address: c.address || '',
                                gstin: c.gstin || '',
                                whatsappOptIn: Boolean(c.whatsapp_opt_in),
                              });
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                        )}
                        {canDelete && c.mobile !== '0000000000' && (
                          <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit Customer' : 'Register Customer'} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <FieldLabel required>Full Name</FieldLabel>
            <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>Mobile Number</FieldLabel>
              <Input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Email</FieldLabel>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <div>
            <FieldLabel>Address</FieldLabel>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 pt-1">
            <input type="checkbox" checked={form.whatsappOptIn} onChange={(e) => setForm({ ...form, whatsappOptIn: e.target.checked })} />
            Customer consents to WhatsApp promotional & reminder alerts
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(ledger)}
        onClose={() => setLedger(null)}
        title={`Customer Ledger — ${ledger?.customer?.full_name || ''}`}
        subtitle={`Pending Balance: ${formatINR(ledger?.customer?.outstanding_balance)}`}
        maxWidth="max-w-3xl"
      >
        {ledger && (
          <div className="space-y-5">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Invoices & Purchase History</h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="text-left px-3 py-2">Invoice #</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-right px-3 py-2">Total</th>
                      <th className="text-right px-3 py-2">Due</th>
                      <th className="text-right px-3 py-2">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ledger.sales.map((s: any) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2 font-mono">{s.invoice_number}</td>
                        <td className="px-3 py-2 font-mono">{formatDateTime(s.sale_date)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(s.grand_total)}</td>
                        <td className="px-3 py-2 text-right font-mono text-amber-600">{formatINR(s.due_amount)}</td>
                        <td className="px-3 py-2 text-right">
                          <Button size="sm" variant="ghost" onClick={() => downloadInvoicePdf(s.id)}>
                            <FileText className="w-3.5 h-3.5" /> A4
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Payment Receipts</h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="text-left px-3 py-2">Ref #</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Method</th>
                      <th className="text-right px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ledger.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-mono">{p.reference_number}</td>
                        <td className="px-3 py-2 font-mono">{formatDateTime(p.payment_date)}</td>
                        <td className="px-3 py-2">{p.payment_method}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Customer"
        message={`Remove customer "${deleteTarget?.full_name}"? Customers with existing invoices or balances cannot be deleted.`}
        confirmLabel="Delete"
      />
    </div>
  );
};
