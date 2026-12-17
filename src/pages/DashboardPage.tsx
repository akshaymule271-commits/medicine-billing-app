import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, AlertTriangle, PackageX, Receipt, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/utils';
import { Button, Card, PageLoader, StatusLabel } from '../components/ui/primitives';

const CHART_COLORS = ['#0284C7', '#059669', '#0EA5E9', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#64748B'];

export const DashboardPage: React.FC<{
  onNavigate: (page: string) => void;
}> = ({ onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/dashboard');
      setData(res);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading || !data) return <PageLoader label="Aggregating pharmacy metrics..." />;

  const { kpis, charts, recentTransactions, lowStockAlerts } = data;

  const primaryStats = [
    { label: "Today's Sales", value: formatINR(kpis.todaySales), meta: `${kpis.todayBills} bills today`, tone: 'sky' },
    { label: 'Monthly Revenue', value: formatINR(kpis.monthlyRevenue), meta: 'Current month completed sales', tone: 'emerald' },
    { label: 'Total Purchases', value: formatINR(kpis.totalPurchases), meta: 'Supplier procurements', tone: 'slate' },
    { label: 'Estimated Gross Profit', value: formatINR(kpis.estimatedGrossProfit), meta: 'Net of COGS & discounts', tone: 'emerald' },
  ];

  const secondaryStats = [
    { label: 'Total Medicines', value: String(kpis.totalMedicines), page: 'medicines' },
    { label: 'Available Stock', value: `${kpis.availableStock} units`, page: 'inventory' },
    { label: 'Low-Stock Medicines', value: String(kpis.lowStockCount), alert: kpis.lowStockCount > 0, page: 'inventory' },
    { label: 'Expired Batches', value: String(kpis.expiredCount), danger: kpis.expiredCount > 0, page: 'expiry' },
    { label: 'Near-Expiry (30d)', value: String(kpis.nearExpiryCount), alert: kpis.nearExpiryCount > 0, page: 'expiry' },
    { label: 'Total Customers', value: String(kpis.totalCustomers), page: 'customers' },
    { label: 'Pending Payments', value: formatINR(kpis.pendingCustomerPayments + kpis.pendingSupplierPayments), meta: `Recv ${formatINR(kpis.pendingCustomerPayments)} · Pay ${formatINR(kpis.pendingSupplierPayments)}`, page: 'payments' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Pharmacy Operations Overview</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live revenue, FEFO stock health, expiry exposure, and receivables from the database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadDashboard}>
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
          <Button variant="emerald" size="sm" onClick={() => onNavigate('billing')}>
            <Receipt className="w-3.5 h-3.5" />
            New POS Bill
          </Button>
        </div>
      </div>

      {/* Primary Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {primaryStats.map((st) => (
          <Card key={st.label} className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{st.label}</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
              {st.value}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{st.meta}</p>
          </Card>
        ))}
      </div>

      {/* Operational Inventory & Credit Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {secondaryStats.map((st) => (
          <button
            key={st.label}
            type="button"
            onClick={() => onNavigate(st.page)}
            className="text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-400 dark:hover:border-sky-600 transition-colors cursor-pointer"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{st.label}</p>
            <p
              className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                st.danger
                  ? 'text-red-600 dark:text-red-400'
                  : st.alert
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {st.value}
            </p>
            {st.meta && <p className="text-[11px] text-slate-400 mt-1 truncate">{st.meta}</p>}
          </button>
        ))}
      </div>

      {/* Charts Row 1: Daily Sales & Purchase vs Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Daily Sales Trend (30 Days)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Completed invoice totals & GST collected</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.dailySalesChart}>
                <defs>
                  <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0284C7" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#0284C7" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Area type="monotone" dataKey="sales" name="Sales" stroke="#0284C7" strokeWidth={2} fill="url(#salesGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Purchases vs Sales</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Monthly procurement outflow vs retail billing</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.purchaseVsSalesChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Legend />
                <Bar dataKey="sales" name="Sales" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchases" fill="#0284C7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Charts Row 2: Monthly Revenue & Profit Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Monthly Revenue</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Net billed value grouped by calendar month</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.monthlyRevenueChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Bar dataKey="revenue" name="Revenue" fill="#0284C7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Profit Analysis</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Taxable revenue vs purchase cost vs gross profit</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.profitAnalysisChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Legend />
                <Line type="monotone" dataKey="revenue" name="Revenue" stroke="#0284C7" strokeWidth={2} />
                <Line type="monotone" dataKey="cost" name="COGS" stroke="#64748B" strokeWidth={2} />
                <Line type="monotone" dataKey="profit" name="Gross Profit" stroke="#059669" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Charts Row 3: Top-Selling Medicines & Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top-Selling Medicines</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Ranked by dispensed units</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.topSellingMedicines} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis dataKey="brand_name" type="category" width={110} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="units_sold" name="Units Sold" fill="#059669" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Medicine Category Distribution</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Current stock units across therapeutic categories</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.categoryDistribution}
                  dataKey="total_units"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={88}
                  paddingAngle={2}
                >
                  {charts.categoryDistribution.map((_: any, idx: number) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom Tables: Recent Transactions & Low-Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              View All Invoices <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Invoice</th>
                  <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                  <th className="text-left px-4 py-2.5 font-medium">Date</th>
                  <th className="text-left px-4 py-2.5 font-medium">Payment</th>
                  <th className="text-right px-4 py-2.5 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentTransactions.map((tx: any) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                      {tx.invoice_number}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">{tx.customer_name}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{formatDateTime(tx.sale_date)}</td>
                    <td className="px-4 py-2.5">
                      <StatusLabel tone={tx.status === 'CANCELLED' ? 'red' : tx.payment_status === 'PAID' ? 'emerald' : 'amber'}>
                        {tx.status === 'CANCELLED' ? 'Cancelled' : `${tx.payment_method} · ${tx.payment_status}`}
                      </StatusLabel>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatINR(tx.grand_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Low-Stock Alerts</h3>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Manage Stock
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {lowStockAlerts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">All medicines are above minimum stock levels.</div>
            ) : (
              lowStockAlerts.map((item: any) => (
                <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Min threshold: <span className="font-mono tabular-nums">{item.min_stock_qty}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.sellable_qty === 0 ? (
                      <PackageX className="w-4 h-4 text-red-500" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    )}
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.sellable_qty}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
