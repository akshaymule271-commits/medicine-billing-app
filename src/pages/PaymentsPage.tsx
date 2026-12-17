import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { formatDate, formatDateTime, formatINR } from '../lib/utils';
import {
  Button,
  Card,
  FieldLabel,
  Input,
  Modal,
  PageLoader,
  Select,
  StatusLabel,
} from '../components/ui/primitives';

export const PaymentsPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<any>(null);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history' | 'expenses'>('pending');

  const [payModal, setPayModal] = useState<any>(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'UPI', referenceNote: '' });

  const [expModal, setExpModal] = useState(false);
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'Utilities',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'UPI',
    notes: '',
  });

  const canCreate = hasModuleAccess(user, 'payments', 'create');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [payData, expData] = await Promise.all([apiRequest('/api/payments'), apiRequest('/api/expenses')]);
      setData(payData);
      setExpenses(expData);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    try {
      await apiRequest('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          partyType: payModal.partyType,
          partyId: payModal.partyId,
          saleId: payModal.saleId || null,
          purchaseId: payModal.purchaseId || null,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          referenceNote: payForm.referenceNote,
        }),
      });
      toast.success('Payment recorded and balance updated');
      setPayModal(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({ ...expForm, amount: Number(expForm.amount) }),
      });
      toast.success('Expense logged');
      setExpModal(false);
      setExpForm({
        title: '',
        category: 'Utilities',
        amount: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'UPI',
        notes: '',
      });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading || !data) return <PageLoader label="Loading payments & ledgers..." />;

  const totalReceivable = data.pendingSales.reduce((s: number, r: any) => s + r.due_amount, 0);
  const totalPayable = data.pendingPurchases.reduce((s: number, r: any) => s + r.due_amount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Payments, Dues & Store Expenses</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track Cash, UPI, Card, Bank Transfer, refunds, customer receivables, supplier payables, and expenses.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {[
            { id: 'pending', label: 'Pending Dues' },
            { id: 'history', label: 'Transaction History' },
            { id: 'expenses', label: 'Expenses' },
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
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Customer Receivables (Pending)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 mt-1">{formatINR(totalReceivable)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Supplier Payables (Pending)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1">{formatINR(totalPayable)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Recorded Store Expenses</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatINR(expenses.reduce((s, e) => s + e.amount, 0))}
          </p>
        </Card>
      </div>

      {tab === 'pending' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Pending Customer Invoices</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.pendingSales.map((s: any) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{s.customer_name}</p>
                    <p className="text-xs font-mono text-slate-400">
                      {s.invoice_number} · Total {formatINR(s.grand_total)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-amber-600">{formatINR(s.due_amount)}</span>
                    {canCreate && (
                      <Button
                        size="sm"
                        variant="emerald"
                        onClick={() => {
                          setPayModal({
                            title: `Collect Due — ${s.invoice_number}`,
                            partyType: 'CUSTOMER',
                            partyId: s.customer_id,
                            saleId: s.id,
                            maxAmount: s.due_amount,
                          });
                          setPayForm({ amount: String(s.due_amount), paymentMethod: 'UPI', referenceNote: '' });
                        }}
                      >
                        Collect
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {data.pendingSales.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">All customer invoices are settled.</div>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Pending Supplier Balances</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.pendingPurchases.map((p: any) => (
                <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{p.supplier_name}</p>
                    <p className="text-xs font-mono text-slate-400">
                      {p.purchase_number} · Total {formatINR(p.total_amount)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-red-600">{formatINR(p.due_amount)}</span>
                    {canCreate && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setPayModal({
                            title: `Pay Supplier — ${p.purchase_number}`,
                            partyType: 'SUPPLIER',
                            partyId: p.supplier_id,
                            purchaseId: p.id,
                            maxAmount: p.due_amount,
                          });
                          setPayForm({ amount: String(p.due_amount), paymentMethod: 'BANK_TRANSFER', referenceNote: '' });
                        }}
                      >
                        Pay
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {data.pendingPurchases.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">No outstanding supplier invoices.</div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'history' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Reference #</th>
                  <th className="text-left px-4 py-3 font-medium">Date</th>
                  <th className="text-left px-4 py-3 font-medium">Party</th>
                  <th className="text-left px-4 py-3 font-medium">Method</th>
                  <th className="text-left px-4 py-3 font-medium">Direction</th>
                  <th className="text-right px-4 py-3 font-medium">Amount</th>
                  <th className="text-left px-4 py-3 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.payments.map((p: any) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs">{p.reference_number}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">{formatDateTime(p.payment_date)}</td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{p.party_name}</span>
                      <span className="text-xs text-slate-400 ml-1.5">({p.party_type})</span>
                    </td>
                    <td className="px-4 py-3 text-xs">{p.payment_method}</td>
                    <td className="px-4 py-3">
                      <StatusLabel tone={p.direction === 'IN' ? 'emerald' : 'amber'}>
                        {p.direction === 'IN' ? <ArrowDownLeft className="w-3 h-3 mr-1" /> : <ArrowUpRight className="w-3 h-3 mr-1" />}
                        {p.direction === 'IN' ? 'Received' : 'Paid / Refund'}
                      </StatusLabel>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{formatINR(p.amount)}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{p.reference_note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'expenses' && (
        <div className="space-y-4">
          {canCreate && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setExpModal(true)}>
                <Plus className="w-4 h-4" /> Log Expense
              </Button>
            </div>
          )}
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Title</th>
                    <th className="text-left px-4 py-3 font-medium">Category</th>
                    <th className="text-left px-4 py-3 font-medium">Date</th>
                    <th className="text-left px-4 py-3 font-medium">Method</th>
                    <th className="text-right px-4 py-3 font-medium">Amount</th>
                    <th className="text-left px-4 py-3 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-4 py-3 font-medium">{ex.title}</td>
                      <td className="px-4 py-3 text-xs">{ex.category}</td>
                      <td className="px-4 py-3 font-mono text-xs">{formatDate(ex.expense_date)}</td>
                      <td className="px-4 py-3 text-xs">{ex.payment_method}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatINR(ex.amount)}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{ex.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={payModal?.title || 'Record Payment'} maxWidth="max-w-md">
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div>
            <FieldLabel required>Amount (Max {formatINR(payModal?.maxAmount)})</FieldLabel>
            <Input type="number" step="0.01" min="0.01" max={payModal?.maxAmount} required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
          </div>
          <div>
            <FieldLabel required>Payment Method</FieldLabel>
            <Select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <FieldLabel>Reference Note</FieldLabel>
            <Input value={payForm.referenceNote} onChange={(e) => setPayForm({ ...payForm, referenceNote: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayModal(null)}>Cancel</Button>
            <Button type="submit">Save Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={expModal} onClose={() => setExpModal(false)} title="Record Store Expense" maxWidth="max-w-md">
        <form onSubmit={handleSaveExpense} className="space-y-3">
          <div>
            <FieldLabel required>Expense Title</FieldLabel>
            <Input required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>Category</FieldLabel>
              <Select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
                <option value="Rent">Rent</option>
                <option value="Utilities">Utilities</option>
                <option value="Staff Salary">Staff Salary</option>
                <option value="Supplies">Supplies</option>
                <option value="Maintenance">Maintenance</option>
              </Select>
            </div>
            <div>
              <FieldLabel required>Amount</FieldLabel>
              <Input type="number" step="0.01" min={0} required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Date</FieldLabel>
              <Input type="date" required value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Method</FieldLabel>
              <Select value={expForm.paymentMethod} onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })}>
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </Select>
            </div>
          </div>
          <div>
            <FieldLabel>Notes</FieldLabel>
            <Input value={expForm.notes} onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExpModal(false)}>Cancel</Button>
            <Button type="submit">Save Expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
