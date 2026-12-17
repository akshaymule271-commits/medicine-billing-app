import React, { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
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

export const InventoryPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [batches, setBatches] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [adjustTarget, setAdjustTarget] = useState<any>(null);
  const [adjustForm, setAdjustForm] = useState({
    adjustmentType: 'PHYSICAL_VERIFICATION',
    quantity: '0',
    reason: '',
  });

  const canEdit = hasModuleAccess(user, 'inventory', 'edit');

  const loadData = async () => {
    setLoading(true);
    try {
      const [inv, mov] = await Promise.all([
        apiRequest(`/api/inventory?status=${statusFilter}`),
        apiRequest('/api/inventory/movements'),
      ]);
      setBatches(inv);
      setMovements(mov);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      await apiRequest('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          batchId: adjustTarget.id,
          adjustmentType: adjustForm.adjustmentType,
          quantity: Number(adjustForm.quantity),
          reason: adjustForm.reason,
        }),
      });
      toast.success('Inventory stock adjusted & logged');
      setAdjustTarget(null);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const toneForStatus = (s: string) => {
    if (s === 'AVAILABLE') return 'emerald';
    if (s === 'LOW_STOCK' || s === 'NEAR_EXPIRY') return 'amber';
    return 'red';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">FEFO Inventory & Stock Ledger</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Batch-wise stock status, damaged medicine tracking, physical verification, and movement audit trail.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'stock' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Batch-Wise Stock
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'movements' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Stock Movement History
          </button>
        </div>
      </div>

      {tab === 'stock' && (
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'AVAILABLE', 'LOW_STOCK', 'NEAR_EXPIRY', 'EXPIRED', 'OUT_OF_STOCK'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                statusFilter === st
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <PageLoader />
      ) : tab === 'stock' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium">Batch No</th>
                  <th className="text-left px-4 py-3 font-medium">Expiry</th>
                  <th className="text-right px-4 py-3 font-medium">Opening</th>
                  <th className="text-right px-4 py-3 font-medium">Damaged</th>
                  <th className="text-right px-4 py-3 font-medium">Available</th>
                  <th className="text-right px-4 py-3 font-medium">Stock Value</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-right px-4 py-3 font-medium">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{b.medicine_name}</div>
                      <div className="text-xs text-slate-400">{b.category_name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{b.batch_number}</td>
                    <td className="px-4 py-3 font-mono text-xs">{formatDate(b.expiry_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">{b.opening_qty}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-red-500">{b.damaged_qty}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{b.available_qty}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(b.stock_value)}</td>
                    <td className="px-4 py-3">
                      <StatusLabel tone={toneForStatus(b.computed_status)}>{b.computed_status.replace(/_/g, ' ')}</StatusLabel>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAdjustTarget(b);
                            setAdjustForm({ adjustmentType: 'PHYSICAL_VERIFICATION', quantity: String(b.available_qty), reason: '' });
                          }}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" /> Adjust
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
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
                  <th className="text-left px-4 py-3 font-medium">Timestamp</th>
                  <th className="text-left px-4 py-3 font-medium">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium">Batch</th>
                  <th className="text-left px-4 py-3 font-medium">Type</th>
                  <th className="text-right px-4 py-3 font-medium">Change</th>
                  <th className="text-right px-4 py-3 font-medium">Balance</th>
                  <th className="text-left px-4 py-3 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{formatDateTime(m.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{m.medicine_name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{m.batch_number}</td>
                    <td className="px-4 py-2.5 text-xs font-mono">{m.movement_type}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${m.quantity_change >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{m.balance_after}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{m.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust Stock — ${adjustTarget?.medicine_name || ''}`}
        subtitle={adjustTarget ? `Batch ${adjustTarget.batch_number} · Current Available: ${adjustTarget.available_qty}` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <div>
            <FieldLabel required>Adjustment Operation</FieldLabel>
            <Select value={adjustForm.adjustmentType} onChange={(e) => setAdjustForm({ ...adjustForm, adjustmentType: e.target.value })}>
              <option value="PHYSICAL_VERIFICATION">Physical Stock Verification (Set Exact Qty)</option>
              <option value="STOCK_IN">Stock In (Add Units)</option>
              <option value="STOCK_OUT">Stock Out (Deduct Units)</option>
              <option value="DAMAGED">Record Damaged Units</option>
              <option value="EXPIRED_WRITE_OFF">Expired Write-Off</option>
            </Select>
          </div>
          <div>
            <FieldLabel required>
              {adjustForm.adjustmentType === 'PHYSICAL_VERIFICATION' ? 'Verified Physical Count' : 'Quantity'}
            </FieldLabel>
            <Input
              type="number"
              min={adjustForm.adjustmentType === 'PHYSICAL_VERIFICATION' ? 0 : 1}
              required
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
            />
          </div>
          <div>
            <FieldLabel required>Reason / Verification Note</FieldLabel>
            <Input required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="e.g. Monthly physical audit / broken vial" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdjustTarget(null)}>Cancel</Button>
            <Button type="submit">Apply Adjustment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
