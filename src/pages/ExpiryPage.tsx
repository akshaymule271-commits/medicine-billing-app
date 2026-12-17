import React, { useEffect, useState } from 'react';
import { RotateCcw, ShieldAlert } from 'lucide-react';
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

export const ExpiryPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<any>(null);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'expired' | '30' | '60' | '90' | 'returns'>('expired');

  const [returnTarget, setReturnTarget] = useState<any>(null);
  const [returnForm, setReturnForm] = useState({ supplierId: '', quantity: '1', reason: 'Expired / near-expiry return' });

  const canEdit = hasModuleAccess(user, 'expiry', 'edit');

  const loadData = async () => {
    setLoading(true);
    try {
      const [exp, sups] = await Promise.all([apiRequest('/api/expiry'), apiRequest('/api/suppliers')]);
      setData(exp);
      setSuppliers(sups);
      if (sups[0]) setReturnForm((f) => ({ ...f, supplierId: String(sups[0].id) }));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleWriteOff = async (batch: any) => {
    try {
      await apiRequest('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          batchId: batch.id,
          adjustmentType: 'EXPIRED_WRITE_OFF',
          quantity: batch.available_qty,
          reason: `Expired stock write-off (Exp ${batch.expiry_date})`,
        }),
      });
      toast.success(`Wrote off ${batch.available_qty} expired units of ${batch.medicine_name}`);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleReturnSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    try {
      await apiRequest('/api/expiry/return-to-supplier', {
        method: 'POST',
        body: JSON.stringify({
          batchId: returnTarget.id,
          supplierId: Number(returnForm.supplierId),
          quantity: Number(returnForm.quantity),
          reason: returnForm.reason,
        }),
      });
      toast.success('Batch returned to supplier & ledger updated');
      setReturnTarget(null);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading || !data) return <PageLoader label="Checking batch expiry windows..." />;

  const activeRows =
    tab === 'expired' ? data.expired : tab === '30' ? data.within30 : tab === '60' ? data.within60 : data.within90;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Expiry Tracking & Return-to-Supplier</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Expired batches are automatically blocked at POS billing. Track 30/60/90-day exposure and process supplier returns.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Expired Batches (Blocked)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-600 mt-1">{data.expired.length}</p>
          <p className="text-xs text-slate-500 mt-1">Stock value: {formatINR(data.expiredValue)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Expiring in 30 Days</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1">{data.within30.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Expiring in 31–60 Days</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">{data.within60.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Near-Expiry Value (90d)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-sky-600 mt-1">{formatINR(data.nearExpiryValue)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'expired', label: `Expired (${data.expired.length})` },
          { id: '30', label: `Within 30 Days (${data.within30.length})` },
          { id: '60', label: `31–60 Days (${data.within60.length})` },
          { id: '90', label: `61–90 Days (${data.within90.length})` },
          { id: 'returns', label: `Supplier Returns (${data.supplierReturns.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              tab === t.id
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'returns' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Return #</th>
                  <th className="text-left px-4 py-3 font-medium">Supplier</th>
                  <th className="text-left px-4 py-3 font-medium">Medicine / Batch</th>
                  <th className="text-right px-4 py-3 font-medium">Qty</th>
                  <th className="text-right px-4 py-3 font-medium">Credit Value</th>
                  <th className="text-left px-4 py-3 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.supplierReturns.map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono text-xs">{r.return_number}</td>
                    <td className="px-4 py-3">{r.supplier_name}</td>
                    <td className="px-4 py-3">
                      {r.medicine_name} <span className="font-mono text-xs text-slate-400">({r.batch_number})</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{r.quantity}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{formatINR(r.refund_amount)}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{r.reason}</td>
                  </tr>
                ))}
                {data.supplierReturns.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">No supplier returns recorded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium">Batch</th>
                  <th className="text-left px-4 py-3 font-medium">Expiry Date</th>
                  <th className="text-right px-4 py-3 font-medium">Qty</th>
                  <th className="text-right px-4 py-3 font-medium">Cost Value</th>
                  <th className="text-left px-4 py-3 font-medium">Billing Status</th>
                  <th className="text-right px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeRows.map((b: any) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-medium">{b.medicine_name}</td>
                    <td className="px-4 py-3 font-mono text-xs">{b.batch_number}</td>
                    <td className="px-4 py-3 font-mono text-xs">{formatDate(b.expiry_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{b.available_qty}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(b.available_qty * b.purchase_price)}</td>
                    <td className="px-4 py-3">
                      {tab === 'expired' ? (
                        <StatusLabel tone="red">Blocked from Billing</StatusLabel>
                      ) : (
                        <StatusLabel tone="amber">Near Expiry</StatusLabel>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <div className="inline-flex gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReturnTarget(b);
                              setReturnForm((f) => ({ ...f, quantity: String(b.available_qty) }));
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Return to Supplier
                          </Button>
                          {tab === 'expired' && (
                            <Button size="sm" variant="danger" onClick={() => handleWriteOff(b)}>
                              <ShieldAlert className="w-3.5 h-3.5" /> Write Off
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {activeRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">No batches in this expiry window.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title={`Return Batch ${returnTarget?.batch_number || ''} to Supplier`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReturnSupplier} className="space-y-4">
          <div>
            <FieldLabel required>Supplier</FieldLabel>
            <Select value={returnForm.supplierId} onChange={(e) => setReturnForm({ ...returnForm, supplierId: e.target.value })}>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel required>Return Quantity (Max {returnTarget?.available_qty})</FieldLabel>
            <Input type="number" min={1} max={returnTarget?.available_qty} required value={returnForm.quantity} onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })} />
          </div>
          <div>
            <FieldLabel required>Reason</FieldLabel>
            <Input required value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReturnTarget(null)}>Cancel</Button>
            <Button type="submit">Confirm Return</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
