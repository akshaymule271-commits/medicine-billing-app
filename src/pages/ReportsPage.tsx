import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { exportToCsv, exportToExcel, formatINR } from '../lib/utils';
import { Button, Card, Input, PageLoader } from '../components/ui/primitives';

export const ReportsPage: React.FC = () => {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(thirtyAgo);
  const [toDate, setToDate] = useState(today);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<
    'sales' | 'profit' | 'gst' | 'medicines' | 'parties' | 'stock'
  >('sales');

  const loadReports = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/reports?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`);
      setReport(res);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const exportCurrentTab = (format: 'csv' | 'xls' | 'pdf') => {
    if (!report) return;
    let title = 'Pharmacy Report';
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];

    if (activeTab === 'sales') {
      title = 'Daily Sales Report';
      headers = ['Date', 'Bills', 'Revenue', 'GST'];
      rows = report.dailySales.map((r: any) => [r.period, r.bills, r.revenue, r.gst]);
    } else if (activeTab === 'gst') {
      title = 'GST HSN Summary Report';
      headers = ['HSN Code', 'GST%', 'Qty', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Invoice Value'];
      rows = report.gstBreakdown.map((r: any) => [r.hsn_code, r.gst_percentage, r.total_qty, r.taxable_value, r.cgst, r.sgst, r.igst, r.invoice_value]);
    } else if (activeTab === 'medicines') {
      title = 'Best Selling Medicines';
      headers = ['Code', 'Medicine', 'Category', 'Qty Sold', 'Revenue', 'Profit'];
      rows = report.bestSelling.map((r: any) => [r.medicine_code, r.name, r.category_name, r.qty_sold, r.revenue, r.profit]);
    } else if (activeTab === 'parties') {
      title = 'Customer & Supplier Report';
      headers = ['Customer', 'Mobile', 'Invoices', 'Total Sales', 'Pending Balance'];
      rows = report.customerSales.map((r: any) => [r.full_name, r.mobile, r.invoice_count, r.total_sales, r.outstanding_balance]);
    } else if (activeTab === 'stock') {
      title = 'Stock Valuation Report';
      headers = ['Medicine', 'Batch', 'Expiry', 'Qty', 'Cost Value', 'Retail Value'];
      rows = report.stockValuation.map((r: any) => [r.medicine_name, r.batch_number, r.expiry_date, r.available_qty, r.cost_value, r.retail_value]);
    } else {
      title = 'Profit & Expense Summary';
      headers = ['Metric', 'Amount'];
      rows = [
        ['Revenue (Ex-GST)', report.profitSummary.revenue_ex_gst],
        ['Cost of Goods Sold', report.profitSummary.cost_of_goods],
        ['Gross Profit', report.profitSummary.gross_profit],
        ['Operating Expenses', report.profitSummary.total_expenses],
        ['Net Profit', report.profitSummary.net_profit],
      ];
    }

    if (format === 'csv') exportToCsv(`report-${activeTab}.csv`, headers, rows);
    else if (format === 'xls') exportToExcel(`report-${activeTab}.xls`, title, headers, rows);
    else {
      const doc = new jsPDF();
      doc.setFontSize(14);
      doc.text(`${title} (${fromDate} to ${toDate})`, 14, 16);
      doc.setFontSize(9);
      let y = 26;
      doc.text(headers.join('  |  '), 14, y);
      y += 6;
      rows.slice(0, 40).forEach((r) => {
        if (y > 275) {
          doc.addPage();
          y = 18;
        }
        doc.text(r.map((c) => String(c)).join('  |  '), 14, y);
        y += 5.5;
      });
      doc.save(`report-${activeTab}.pdf`);
    }
  };

  if (loading || !report) return <PageLoader label="Building database analytics reports..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Reports & Financial Analytics</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sales, profit, GST HSN slabs, stock valuation, slow-moving items, and party statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" className="w-36" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <Input type="date" className="w-36" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <Button size="sm" onClick={loadReports}>Apply</Button>
          <Button size="sm" variant="outline" onClick={() => exportCurrentTab('csv')}>
            <Download className="w-3.5 h-3.5" /> CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => exportCurrentTab('xls')}>
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </Button>
          <Button size="sm" variant="outline" onClick={() => exportCurrentTab('pdf')}>
            <FileText className="w-3.5 h-3.5" /> PDF
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="w-3.5 h-3.5" /> Print
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 no-print">
        {[
          { id: 'sales', label: 'Daily / Weekly / Monthly Sales' },
          { id: 'profit', label: 'Profit & Payments' },
          { id: 'gst', label: 'GST & HSN Report' },
          { id: 'medicines', label: 'Best & Slow Moving' },
          { id: 'parties', label: 'Customer & Supplier' },
          { id: 'stock', label: 'Stock Valuation' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as any)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              activeTab === t.id
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'sales' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Invoices</p>
              <p className="text-xl font-bold font-mono mt-1">{report.salesSummary.invoice_count}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net Sales</p>
              <p className="text-xl font-bold font-mono mt-1">{formatINR(report.salesSummary.net_sales)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total GST</p>
              <p className="text-xl font-bold font-mono mt-1">{formatINR(report.salesSummary.total_gst)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Pending Dues</p>
              <p className="text-xl font-bold font-mono text-amber-600 mt-1">{formatINR(report.salesSummary.pending_amount)}</p>
            </Card>
          </div>

          <Card className="p-5">
            <h3 className="text-sm font-semibold mb-3">Sales by Period</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.dailySales}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0284C7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              { title: 'Weekly Sales', rows: report.weeklySales },
              { title: 'Monthly Sales', rows: report.monthlySales },
              { title: 'Yearly Sales', rows: report.yearlySales },
            ].map((grp) => (
              <Card key={grp.title} className="overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">{grp.title}</div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {grp.rows.map((r: any) => (
                      <tr key={r.period}>
                        <td className="px-4 py-2 font-mono">{r.period}</td>
                        <td className="px-4 py-2 text-slate-500">{r.bills} bills</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold">{formatINR(r.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'profit' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Revenue (Ex-GST)</p>
              <p className="text-lg font-bold font-mono mt-1">{formatINR(report.profitSummary.revenue_ex_gst)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">COGS</p>
              <p className="text-lg font-bold font-mono mt-1">{formatINR(report.profitSummary.cost_of_goods)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Gross Profit</p>
              <p className="text-lg font-bold font-mono text-emerald-600 mt-1">{formatINR(report.profitSummary.gross_profit)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Expenses</p>
              <p className="text-lg font-bold font-mono text-red-600 mt-1">{formatINR(report.profitSummary.total_expenses)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net Profit</p>
              <p className="text-lg font-bold font-mono text-sky-600 mt-1">{formatINR(report.profitSummary.net_profit)}</p>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Payment Method Breakdown</div>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5">Payment Mode</th>
                  <th className="text-left px-4 py-2.5">Direction</th>
                  <th className="text-right px-4 py-2.5">Transactions</th>
                  <th className="text-right px-4 py-2.5">Total Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.paymentReport.map((p: any, i: number) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5 font-medium">{p.payment_method}</td>
                    <td className="px-4 py-2.5 text-xs">{p.direction === 'IN' ? 'Inflow' : 'Outflow / Refund'}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{p.tx_count}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">{formatINR(p.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {activeTab === 'gst' && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">HSN & GST Slab Report</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
                <tr>
                  <th className="text-left px-4 py-3">HSN Code</th>
                  <th className="text-right px-4 py-3">GST %</th>
                  <th className="text-right px-4 py-3">Qty</th>
                  <th className="text-right px-4 py-3">Taxable</th>
                  <th className="text-right px-4 py-3">CGST</th>
                  <th className="text-right px-4 py-3">SGST</th>
                  <th className="text-right px-4 py-3">IGST</th>
                  <th className="text-right px-4 py-3">Invoice Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.gstBreakdown.map((g: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-mono">{g.hsn_code}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{g.gst_percentage}%</td>
                    <td className="px-4 py-2.5 text-right font-mono">{g.total_qty}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatINR(g.taxable_value)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatINR(g.cgst)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatINR(g.sgst)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatINR(g.igst)}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">{formatINR(g.invoice_value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {activeTab === 'medicines' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Best-Selling Medicines</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-3 py-2">Medicine</th>
                  <th className="text-right px-3 py-2">Units Sold</th>
                  <th className="text-right px-3 py-2">Revenue</th>
                  <th className="text-right px-3 py-2">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.bestSelling.map((m: any) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-medium">{m.name}</td>
                    <td className="px-3 py-2 text-right font-mono">{m.qty_sold}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatINR(m.revenue)}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-600">{formatINR(m.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Slow-Moving & Category Sales</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-3 py-2">Medicine</th>
                  <th className="text-right px-3 py-2">In Stock</th>
                  <th className="text-right px-3 py-2">Sold in Period</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.slowMoving.map((m: any) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-medium">{m.name}</td>
                    <td className="px-3 py-2 text-right font-mono">{m.current_stock}</td>
                    <td className="px-3 py-2 text-right font-mono">{m.qty_sold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {activeTab === 'parties' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Customer-Wise Sales</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-3 py-2">Customer</th>
                  <th className="text-right px-3 py-2">Bills</th>
                  <th className="text-right px-3 py-2">Total Sales</th>
                  <th className="text-right px-3 py-2">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.customerSales.map((c: any) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-medium">{c.full_name}</td>
                    <td className="px-3 py-2 text-right font-mono">{c.invoice_count}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatINR(c.total_sales)}</td>
                    <td className="px-3 py-2 text-right font-mono text-amber-600">{formatINR(c.outstanding_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Supplier-Wise Purchases</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-3 py-2">Supplier</th>
                  <th className="text-right px-3 py-2">Orders</th>
                  <th className="text-right px-3 py-2">Purchased</th>
                  <th className="text-right px-3 py-2">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.supplierPurchases.map((s: any) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-medium">{s.company_name}</td>
                    <td className="px-3 py-2 text-right font-mono">{s.purchase_count}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatINR(s.total_purchased)}</td>
                    <td className="px-3 py-2 text-right font-mono text-red-600">{formatINR(s.outstanding_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {activeTab === 'stock' && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Batch-Wise Stock Valuation</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5">Medicine</th>
                  <th className="text-left px-4 py-2.5">Batch</th>
                  <th className="text-left px-4 py-2.5">Expiry</th>
                  <th className="text-right px-4 py-2.5">Qty</th>
                  <th className="text-right px-4 py-2.5">Cost Value</th>
                  <th className="text-right px-4 py-2.5">Retail Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.stockValuation.map((s: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-4 py-2 font-medium">{s.medicine_name}</td>
                    <td className="px-4 py-2 font-mono">{s.batch_number}</td>
                    <td className="px-4 py-2 font-mono">{s.expiry_date}</td>
                    <td className="px-4 py-2 text-right font-mono">{s.available_qty}</td>
                    <td className="px-4 py-2 text-right font-mono">{formatINR(s.cost_value)}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{formatINR(s.retail_value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
