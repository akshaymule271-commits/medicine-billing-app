import React, { useEffect, useState } from 'react';
import { Eye, FileText, MessageCircle, Printer, RotateCcw, Search, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { formatDateTime, formatINR, generateInvoicePdf } from '../lib/utils';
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

export const InvoicesPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selected, setSelected] = useState<any>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [returnOpen, setReturnOpen] = useState(false);
  const [returnForm, setReturnForm] = useState({
    saleItemId: '',
    quantity: '1',
    condition: 'GOOD',
    refundMethod: 'CASH',
    reason: '',
  });

  const canEdit = hasModuleAccess(user, 'billing', 'edit');

  const loadInvoices = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (search) qs.set('search', search);
      const rows = await apiRequest(`/api/sales?${qs.toString()}`);
      setInvoices(rows);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
  }, [statusFilter]);

  const openInvoice = async (id: number) => {
    try {
      const data = await apiRequest(`/api/sales/${id}`);
      setSelected(data);
      if (data.items?.length > 0) {
        setReturnForm((f) => ({ ...f, saleItemId: String(data.items[0].id) }));
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCancelInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected?.sale?.id) return;
    try {
      await apiRequest(`/api/sales/${selected.sale.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      toast.success('Invoice cancelled and stock restored');
      setCancelOpen(false);
      setCancelReason('');
      openInvoice(selected.sale.id);
      loadInvoices();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleProcessReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected?.sale?.id) return;
    try {
      await apiRequest('/api/returns', {
        method: 'POST',
        body: JSON.stringify({
          saleId: selected.sale.id,
          saleItemId: Number(returnForm.saleItemId),
          quantity: Number(returnForm.quantity),
          condition: returnForm.condition,
          refundMethod: returnForm.refundMethod,
          reason: returnForm.reason,
        }),
      });
      toast.success('Sales return & refund recorded');
      setReturnOpen(false);
      setReturnForm({ ...returnForm, quantity: '1', reason: '' });
      openInvoice(selected.sale.id);
      loadInvoices();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleWhatsApp = async () => {
    if (!selected?.sale) return;
    const { sale, store } = selected;
    const phone = sale.customer_mobile && sale.customer_mobile !== '0000000000' ? sale.customer_mobile : '';
    if (!phone) {
      toast.error('No mobile number on file for this customer');
      return;
    }
    const msg = `Invoice ${sale.invoice_number} from ${store?.store_name || 'Pharmacy'}: Total ${formatINR(sale.grand_total)}, Paid ${formatINR(sale.paid_amount)}, Due ${formatINR(sale.due_amount)}.`;
    const res = await apiRequest('/api/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify({ customerId: sale.customer_id, phone, message: msg, messageType: 'INVOICE' }),
    });
    if (res.fallbackUrl) {
      const a = document.createElement('a');
      a.href = res.fallbackUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } else {
      toast.success('Sent via WhatsApp Cloud API');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Invoices, Cancellations & Refunds</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Reprint thermal/A4 invoices, cancel bills with stock restoration, and process sales returns.
          </p>
        </div>
      </div>

      <Card className="p-4 flex flex-wrap gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadInvoices();
          }}
          className="flex gap-2 flex-1 min-w-[240px]"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input className="pl-9" placeholder="Search invoice #, customer name, mobile..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">Search</Button>
        </form>
        <Select className="w-48" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </Select>
      </Card>

      {loading ? (
        <PageLoader />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Invoice #</th>
                  <th className="text-left px-4 py-3 font-medium">Date</th>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Payment</th>
                  <th className="text-right px-4 py-3 font-medium">GST</th>
                  <th className="text-right px-4 py-3 font-medium">Total</th>
                  <th className="text-right px-4 py-3 font-medium">Due</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-right px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{inv.invoice_number}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">{formatDateTime(inv.sale_date)}</td>
                    <td className="px-4 py-3">{inv.customer_name}</td>
                    <td className="px-4 py-3 text-xs">{inv.payment_method}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(inv.total_gst)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{formatINR(inv.grand_total)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-amber-600 dark:text-amber-400">
                      {inv.due_amount > 0 ? formatINR(inv.due_amount) : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel tone={inv.status === 'CANCELLED' ? 'red' : inv.payment_status === 'PAID' ? 'emerald' : 'amber'}>
                        {inv.status === 'CANCELLED' ? 'Cancelled' : inv.payment_status}
                      </StatusLabel>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => openInvoice(inv.id)}>
                        <Eye className="w-3.5 h-3.5" /> Open
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Invoice Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Invoice ${selected.sale.invoice_number}` : ''}
        subtitle={selected ? `${selected.sale.customer_name} · ${formatDateTime(selected.sale.sale_date)}` : ''}
        maxWidth="max-w-3xl"
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => generateInvoicePdf({ ...selected, format: 'A4' })}>
                <FileText className="w-3.5 h-3.5" /> A4 PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => generateInvoicePdf({ ...selected, format: '80mm' })}>
                <Printer className="w-3.5 h-3.5" /> 80mm PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => generateInvoicePdf({ ...selected, format: '58mm' })}>
                <Printer className="w-3.5 h-3.5" /> 58mm PDF
              </Button>
              <Button size="sm" variant="emerald" onClick={handleWhatsApp}>
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </Button>
              {canEdit && selected.sale.status === 'COMPLETED' && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setReturnOpen(true)}>
                    <RotateCcw className="w-3.5 h-3.5" /> Return / Refund
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}>
                    <XCircle className="w-3.5 h-3.5" /> Cancel Invoice
                  </Button>
                </>
              )}
            </div>

            {selected.sale.status === 'CANCELLED' && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                Cancelled: {selected.sale.cancel_reason} ({formatDateTime(selected.sale.cancelled_at)})
              </div>
            )}

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2">Medicine</th>
                    <th className="text-left px-3 py-2">Batch</th>
                    <th className="text-right px-3 py-2">Qty</th>
                    <th className="text-right px-3 py-2">Returned</th>
                    <th className="text-right px-3 py-2">Rate</th>
                    <th className="text-right px-3 py-2">GST</th>
                    <th className="text-right px-3 py-2">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selected.items.map((it: any) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.medicine_name}</td>
                      <td className="px-3 py-2 font-mono">{it.batch_number}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.quantity}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-600">{it.returned_qty || 0}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatINR(it.unit_price)}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.gst_percentage}%</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(it.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-between items-start gap-4 text-xs bg-slate-50 dark:bg-slate-800/40 p-4 rounded-lg">
              <div className="space-y-1 font-mono">
                <div>CGST: {formatINR(selected.sale.cgst_amount)} · SGST: {formatINR(selected.sale.sgst_amount)} · IGST: {formatINR(selected.sale.igst_amount)}</div>
                <div>Paid: {formatINR(selected.sale.paid_amount)} · Due: {formatINR(selected.sale.due_amount)}</div>
              </div>
              <div className="text-right">
                <span className="text-slate-500">Grand Total: </span>
                <span className="text-lg font-bold font-mono">{formatINR(selected.sale.grand_total)}</span>
              </div>
            </div>

            {selected.returns?.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Processed Returns</h4>
                <div className="space-y-1.5 text-xs">
                  {selected.returns.map((r: any) => (
                    <div key={r.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex justify-between">
                      <span>{r.return_number} · {r.medicine_name} x{r.quantity} ({r.condition})</span>
                      <span className="font-mono font-semibold">Refund {formatINR(r.refund_amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Cancel Invoice Modal */}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Invoice" maxWidth="max-w-md">
        <form onSubmit={handleCancelInvoice} className="space-y-4">
          <p className="text-xs text-slate-500">
            Cancelling keeps this invoice in transaction history with CANCELLED status, restores unreturned batch stock, and writes an audit record.
          </p>
          <div>
            <FieldLabel required>Cancellation Reason</FieldLabel>
            <Input required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Wrong dosage billed / customer cancelled" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCancelOpen(false)}>Back</Button>
            <Button type="submit" variant="danger">Confirm Cancellation</Button>
          </div>
        </form>
      </Modal>

      {/* Process Sales Return Modal */}
      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title="Process Sales Return & Refund" maxWidth="max-w-md">
        <form onSubmit={handleProcessReturn} className="space-y-3">
          <div>
            <FieldLabel required>Select Medicine Item</FieldLabel>
            <Select value={returnForm.saleItemId} onChange={(e) => setReturnForm({ ...returnForm, saleItemId: e.target.value })}>
              {selected?.items?.map((it: any) => (
                <option key={it.id} value={it.id}>
                  {it.medicine_name} (Returnable: {it.quantity - it.returned_qty})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>Return Qty</FieldLabel>
              <Input type="number" min={1} required value={returnForm.quantity} onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Condition</FieldLabel>
              <Select value={returnForm.condition} onChange={(e) => setReturnForm({ ...returnForm, condition: e.target.value })}>
                <option value="GOOD">GOOD (Restock to Batch)</option>
                <option value="DAMAGED">DAMAGED (No Restock)</option>
                <option value="EXPIRED">EXPIRED (No Restock)</option>
              </Select>
            </div>
          </div>
          <div>
            <FieldLabel required>Refund Mode</FieldLabel>
            <Select value={returnForm.refundMethod} onChange={(e) => setReturnForm({ ...returnForm, refundMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <FieldLabel required>Return Reason</FieldLabel>
            <Input required value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setReturnOpen(false)}>Cancel</Button>
            <Button type="submit">Process Refund</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
