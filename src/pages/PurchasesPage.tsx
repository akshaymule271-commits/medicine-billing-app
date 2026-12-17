import React, { useEffect, useState } from 'react';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { formatDate, formatINR } from '../lib/utils';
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

interface PurchaseDraftItem {
  medicineId: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  quantity: string;
  freeQuantity: string;
  purchasePrice: string;
  sellingPrice: string;
  mrp: string;
  gstPercentage: string;
}

export const PurchasesPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [purchases, setPurchases] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [medicines, setMedicines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<any>(null);

  const [form, setForm] = useState({
    supplierId: '',
    invoiceRef: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    discountAmount: '0',
    paidAmount: '0',
    paymentMethod: 'BANK_TRANSFER',
    notes: '',
  });
  const [items, setItems] = useState<PurchaseDraftItem[]>([]);

  const canCreate = hasModuleAccess(user, 'purchases', 'create');
  const canEdit = hasModuleAccess(user, 'purchases', 'edit');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [purs, sups, meds] = await Promise.all([
        apiRequest('/api/purchases'),
        apiRequest('/api/suppliers'),
        apiRequest('/api/medicines'),
      ]);
      setPurchases(purs);
      setSuppliers(sups);
      setMedicines(meds);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const emptyItem = (): PurchaseDraftItem => {
    const first = medicines[0];
    return {
      medicineId: first ? String(first.id) : '',
      batchNumber: '',
      mfgDate: new Date().toISOString().slice(0, 10),
      expiryDate: new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
      quantity: '10',
      freeQuantity: '0',
      purchasePrice: '',
      sellingPrice: '',
      mrp: '',
      gstPercentage: first ? String(first.gst_percentage) : '12',
    };
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({
      supplierId: suppliers[0]?.id ? String(suppliers[0].id) : '',
      invoiceRef: '',
      purchaseDate: new Date().toISOString().slice(0, 10),
      discountAmount: '0',
      paidAmount: '0',
      paymentMethod: 'BANK_TRANSFER',
      notes: '',
    });
    setItems([emptyItem()]);
    setFormOpen(true);
  };

  const openEdit = async (id: number) => {
    try {
      const res = await apiRequest(`/api/purchases/${id}`);
      const p = res.purchase;
      setEditingId(id);
      setForm({
        supplierId: String(p.supplier_id),
        invoiceRef: p.invoice_ref || '',
        purchaseDate: p.purchase_date,
        discountAmount: String(p.discount_amount || 0),
        paidAmount: String(p.paid_amount || 0),
        paymentMethod: 'BANK_TRANSFER',
        notes: p.notes || '',
      });
      setItems(
        res.items.map((it: any) => ({
          medicineId: String(it.medicine_id),
          batchNumber: it.batch_number,
          mfgDate: it.mfg_date,
          expiryDate: it.expiry_date,
          quantity: String(it.quantity),
          freeQuantity: String(it.free_quantity || 0),
          purchasePrice: String(it.purchase_price),
          sellingPrice: String(it.selling_price),
          mrp: String(it.mrp),
          gstPercentage: String(it.gst_percentage),
        }))
      );
      setFormOpen(true);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await apiRequest(`/api/purchases/${id}`);
      setDetailData(res);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const calcTotal = () => {
    let sub = 0, gst = 0;
    items.forEach((it) => {
      const base = (Number(it.quantity) || 0) * (Number(it.purchasePrice) || 0);
      const g = (base * (Number(it.gstPercentage) || 0)) / 100;
      sub += base;
      gst += g;
    });
    return {
      subtotal: sub,
      gst,
      total: Math.max(0, sub + gst - (Number(form.discountAmount) || 0)),
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        supplierId: Number(form.supplierId),
        invoiceRef: form.invoiceRef,
        purchaseDate: form.purchaseDate,
        discountAmount: Number(form.discountAmount || 0),
        paidAmount: Number(form.paidAmount || 0),
        paymentMethod: form.paymentMethod,
        notes: form.notes,
        items: items.map((it) => ({
          medicineId: Number(it.medicineId),
          batchNumber: it.batchNumber,
          mfgDate: it.mfgDate,
          expiryDate: it.expiryDate,
          quantity: Number(it.quantity),
          freeQuantity: Number(it.freeQuantity || 0),
          purchasePrice: Number(it.purchasePrice),
          sellingPrice: Number(it.sellingPrice),
          mrp: Number(it.mrp),
          gstPercentage: Number(it.gstPercentage),
        })),
      };
      if (editingId) {
        await apiRequest(`/api/purchases/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Purchase updated and batch stock reconciled');
      } else {
        await apiRequest('/api/purchases', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Purchase recorded and batch stock increased');
      }
      setFormOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <PageLoader label="Loading purchase invoices..." />;

  const summary = calcTotal();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Purchase Management & Stock Inward</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Record supplier purchases, create/replenish medicine batches, track pending dues, and reconcile stock on edits.
          </p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={openCreate}>
            <Plus className="w-4 h-4" /> New Purchase Invoice
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Purchase #</th>
                <th className="text-left px-4 py-3 font-medium">Supplier</th>
                <th className="text-left px-4 py-3 font-medium">Bill Ref / Date</th>
                <th className="text-right px-4 py-3 font-medium">GST</th>
                <th className="text-right px-4 py-3 font-medium">Total</th>
                <th className="text-right px-4 py-3 font-medium">Paid</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">{p.purchase_number}</td>
                  <td className="px-4 py-3 font-medium">{p.supplier_name}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    <div>{p.invoice_ref || '-'}</div>
                    <div className="font-mono">{formatDate(p.purchase_date)}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(p.gst_amount)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{formatINR(p.total_amount)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(p.paid_amount)}</td>
                  <td className="px-4 py-3">
                    <StatusLabel tone={p.payment_status === 'PAID' ? 'emerald' : p.payment_status === 'PARTIAL' ? 'amber' : 'red'}>
                      {p.payment_status}
                    </StatusLabel>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => openDetail(p.id)}>
                        <Eye className="w-4 h-4" />
                      </Button>
                      {canEdit && (
                        <Button size="sm" variant="ghost" onClick={() => openEdit(p.id)} title="Edit & reconcile stock">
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

      {/* New / Edit Purchase Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit & Reconcile Purchase Invoice' : 'Record New Purchase Invoice'}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <FieldLabel required>Supplier</FieldLabel>
              <Select required value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
              </Select>
            </div>
            <div>
              <FieldLabel>Supplier Invoice Ref</FieldLabel>
              <Input value={form.invoiceRef} onChange={(e) => setForm({ ...form, invoiceRef: e.target.value })} placeholder="MPD/26/..." />
            </div>
            <div>
              <FieldLabel required>Purchase Date</FieldLabel>
              <Input type="date" required value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Purchased Line Items</h4>
              <Button type="button" size="sm" variant="outline" onClick={() => setItems([...items, emptyItem()])}>
                <Plus className="w-3.5 h-3.5" /> Add Item Row
              </Button>
            </div>

            {items.map((it, idx) => (
              <div key={idx} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2 items-end">
                <div className="col-span-2 sm:col-span-2">
                  <FieldLabel required>Medicine</FieldLabel>
                  <Select
                    value={it.medicineId}
                    onChange={(e) => {
                      const med = medicines.find((m) => String(m.id) === e.target.value);
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, medicineId: e.target.value, gstPercentage: med ? String(med.gst_percentage) : row.gstPercentage }
                            : row
                        )
                      );
                    }}
                  >
                    {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                </div>
                <div>
                  <FieldLabel required>Batch #</FieldLabel>
                  <Input required value={it.batchNumber} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, batchNumber: e.target.value } : r)))} />
                </div>
                <div>
                  <FieldLabel required>Mfg</FieldLabel>
                  <Input type="date" required value={it.mfgDate} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, mfgDate: e.target.value } : r)))} />
                </div>
                <div>
                  <FieldLabel required>Expiry</FieldLabel>
                  <Input type="date" required value={it.expiryDate} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)))} />
                </div>
                <div>
                  <FieldLabel required>Qty (+Free)</FieldLabel>
                  <div className="flex gap-1">
                    <Input type="number" min={1} required value={it.quantity} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))} />
                    <Input type="number" min={0} placeholder="Free" value={it.freeQuantity} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, freeQuantity: e.target.value } : r)))} />
                  </div>
                </div>
                <div>
                  <FieldLabel required>Buy Rate</FieldLabel>
                  <Input type="number" step="0.01" min={0} required value={it.purchasePrice} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, purchasePrice: e.target.value } : r)))} />
                </div>
                <div>
                  <FieldLabel required>Sell Rate</FieldLabel>
                  <Input type="number" step="0.01" min={0} required value={it.sellingPrice} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, sellingPrice: e.target.value } : r)))} />
                </div>
                <div>
                  <FieldLabel required>MRP</FieldLabel>
                  <Input type="number" step="0.01" min={0} required value={it.mrp} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, mrp: e.target.value } : r)))} />
                </div>
                <div className="flex items-center gap-1">
                  <div className="flex-1">
                    <FieldLabel>GST%</FieldLabel>
                    <Input type="number" min={0} max={28} value={it.gstPercentage} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, gstPercentage: e.target.value } : r)))} />
                  </div>
                  {items.length > 1 && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setItems((p) => p.filter((_, i) => i !== idx))}>
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              <FieldLabel>Discount (Rs.)</FieldLabel>
              <Input type="number" min={0} step="0.01" value={form.discountAmount} onChange={(e) => setForm({ ...form, discountAmount: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Amount Paid Now (Rs.)</FieldLabel>
              <Input type="number" min={0} step="0.01" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Payment Mode</FieldLabel>
              <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
              </Select>
            </div>
            <div className="text-right flex flex-col justify-end">
              <span className="text-xs text-slate-500">Subtotal {formatINR(summary.subtotal)} + GST {formatINR(summary.gst)}</span>
              <span className="text-lg font-bold font-mono">{formatINR(summary.total)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">{editingId ? 'Save & Reconcile Stock' : 'Record Purchase'}</Button>
          </div>
        </form>
      </Modal>

      {/* Purchase Detail Modal */}
      <Modal
        open={Boolean(detailData)}
        onClose={() => setDetailData(null)}
        title={detailData?.purchase?.purchase_number || 'Purchase Details'}
        subtitle={detailData ? `${detailData.purchase.supplier_name} · Ref ${detailData.purchase.invoice_ref || '-'}` : ''}
        maxWidth="max-w-3xl"
      >
        {detailData && (
          <div className="space-y-4">
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2">Medicine</th>
                    <th className="text-left px-3 py-2">Batch</th>
                    <th className="text-left px-3 py-2">Expiry</th>
                    <th className="text-right px-3 py-2">Qty (+Free)</th>
                    <th className="text-right px-3 py-2">Buy Rate</th>
                    <th className="text-right px-3 py-2">GST</th>
                    <th className="text-right px-3 py-2">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailData.items.map((it: any) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.medicine_name}</td>
                      <td className="px-3 py-2 font-mono">{it.batch_number}</td>
                      <td className="px-3 py-2 font-mono">{it.expiry_date}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.quantity} (+{it.free_quantity})</td>
                      <td className="px-3 py-2 text-right font-mono">{formatINR(it.purchase_price)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatINR(it.gst_amount)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(it.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-between text-xs font-mono">
              <span>Paid: {formatINR(detailData.purchase.paid_amount)}</span>
              <span className="font-bold text-sm">Grand Total: {formatINR(detailData.purchase.total_amount)}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
