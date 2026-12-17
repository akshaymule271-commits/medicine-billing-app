import { db } from './db.ts';

export function buildReportData(fromDate: string, toDate: string) {
  const today = new Date().toISOString().slice(0, 10);

  const salesSummary = db.prepare(`
    SELECT COUNT(*) AS invoice_count,
           ROUND(COALESCE(SUM(subtotal), 0), 2) AS gross_sales,
           ROUND(COALESCE(SUM(item_discount_total + bill_discount_amount), 0), 2) AS total_discounts,
           ROUND(COALESCE(SUM(cgst_amount), 0), 2) AS cgst_total,
           ROUND(COALESCE(SUM(sgst_amount), 0), 2) AS sgst_total,
           ROUND(COALESCE(SUM(igst_amount), 0), 2) AS igst_total,
           ROUND(COALESCE(SUM(total_gst), 0), 2) AS total_gst,
           ROUND(COALESCE(SUM(grand_total), 0), 2) AS net_sales,
           ROUND(COALESCE(SUM(paid_amount), 0), 2) AS collected_amount,
           ROUND(COALESCE(SUM(due_amount), 0), 2) AS pending_amount
    FROM sales
    WHERE status = 'COMPLETED'
      AND substr(sale_date, 1, 10) >= ?
      AND substr(sale_date, 1, 10) <= ?
  `).get(fromDate, toDate);

  const dailySales = db.prepare(`
    SELECT substr(sale_date, 1, 10) AS period,
           COUNT(*) AS bills,
           ROUND(SUM(grand_total), 2) AS revenue,
           ROUND(SUM(total_gst), 2) AS gst
    FROM sales
    WHERE status = 'COMPLETED' AND substr(sale_date, 1, 10) >= ? AND substr(sale_date, 1, 10) <= ?
    GROUP BY substr(sale_date, 1, 10)
    ORDER BY period ASC
  `).all(fromDate, toDate);

  const weeklySales = db.prepare(`
    SELECT strftime('%Y-W%W', substr(sale_date, 1, 10)) AS period,
           COUNT(*) AS bills,
           ROUND(SUM(grand_total), 2) AS revenue
    FROM sales
    WHERE status = 'COMPLETED' AND substr(sale_date, 1, 10) >= ? AND substr(sale_date, 1, 10) <= ?
    GROUP BY strftime('%Y-W%W', substr(sale_date, 1, 10))
    ORDER BY period ASC
  `).all(fromDate, toDate);

  const monthlySales = db.prepare(`
    SELECT substr(sale_date, 1, 7) AS period,
           COUNT(*) AS bills,
           ROUND(SUM(grand_total), 2) AS revenue,
           ROUND(SUM(total_gst), 2) AS gst
    FROM sales
    WHERE status = 'COMPLETED'
    GROUP BY substr(sale_date, 1, 7)
    ORDER BY period ASC
  `).all();

  const yearlySales = db.prepare(`
    SELECT substr(sale_date, 1, 4) AS period,
           COUNT(*) AS bills,
           ROUND(SUM(grand_total), 2) AS revenue
    FROM sales
    WHERE status = 'COMPLETED'
    GROUP BY substr(sale_date, 1, 4)
    ORDER BY period ASC
  `).all();

  const profitReport = db.prepare(`
    SELECT ROUND(COALESCE(SUM(si.taxable_amount), 0), 2) AS revenue_ex_gst,
           ROUND(COALESCE(SUM(si.quantity * si.purchase_price), 0), 2) AS cost_of_goods,
           ROUND(COALESCE(SUM(si.taxable_amount - (si.quantity * si.purchase_price)), 0), 2) AS gross_profit
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'COMPLETED' AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
  `).get(fromDate, toDate) as { revenue_ex_gst: number; cost_of_goods: number; gross_profit: number };

  const expenseRow = db.prepare(`
    SELECT ROUND(COALESCE(SUM(amount), 0), 2) AS total_expenses
    FROM expenses
    WHERE expense_date >= ? AND expense_date <= ?
  `).get(fromDate, toDate) as { total_expenses: number };

  const gstBreakdown = db.prepare(`
    SELECT m.hsn_code, si.gst_percentage,
           SUM(si.quantity) AS total_qty,
           ROUND(SUM(si.taxable_amount), 2) AS taxable_value,
           ROUND(SUM(si.cgst_amount), 2) AS cgst,
           ROUND(SUM(si.sgst_amount), 2) AS sgst,
           ROUND(SUM(si.igst_amount), 2) AS igst,
           ROUND(SUM(si.total_amount), 2) AS invoice_value
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    JOIN medicines m ON m.id = si.medicine_id
    WHERE s.status = 'COMPLETED' AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
    GROUP BY m.hsn_code, si.gst_percentage
    ORDER BY si.gst_percentage ASC
  `).all(fromDate, toDate);

  const bestSelling = db.prepare(`
    SELECT m.id, m.medicine_code, m.name, m.brand_name, c.name AS category_name,
           SUM(si.quantity) AS qty_sold,
           ROUND(SUM(si.total_amount), 2) AS revenue,
           ROUND(SUM(si.taxable_amount - (si.quantity * si.purchase_price)), 2) AS profit
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    JOIN medicines m ON m.id = si.medicine_id
    JOIN categories c ON c.id = m.category_id
    WHERE s.status = 'COMPLETED' AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
    GROUP BY m.id
    ORDER BY qty_sold DESC
  `).all(fromDate, toDate);

  const slowMoving = db.prepare(`
    SELECT m.id, m.medicine_code, m.name, m.brand_name, c.name AS category_name,
           COALESCE((SELECT SUM(b.available_qty) FROM medicine_batches b WHERE b.medicine_id = m.id AND b.expiry_date > ?), 0) AS current_stock,
           COALESCE((
             SELECT SUM(si.quantity) FROM sale_items si
             JOIN sales s ON s.id = si.sale_id
             WHERE si.medicine_id = m.id AND s.status = 'COMPLETED'
               AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
           ), 0) AS qty_sold
    FROM medicines m
    JOIN categories c ON c.id = m.category_id
    WHERE m.is_active = 1
    ORDER BY qty_sold ASC, current_stock DESC
  `).all(today, fromDate, toDate);

  const categorySales = db.prepare(`
    SELECT c.name AS category_name,
           COALESCE(SUM(si.quantity), 0) AS units_sold,
           ROUND(COALESCE(SUM(si.total_amount), 0), 2) AS revenue
    FROM categories c
    LEFT JOIN medicines m ON m.category_id = c.id
    LEFT JOIN sale_items si ON si.medicine_id = m.id
    LEFT JOIN sales s ON s.id = si.sale_id AND s.status = 'COMPLETED'
      AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
    GROUP BY c.id
    ORDER BY revenue DESC
  `).all(fromDate, toDate);

  const customerSales = db.prepare(`
    SELECT c.id, c.customer_code, c.full_name, c.mobile, c.outstanding_balance,
           COUNT(s.id) AS invoice_count,
           ROUND(COALESCE(SUM(s.grand_total), 0), 2) AS total_sales
    FROM customers c
    LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'COMPLETED'
      AND substr(s.sale_date, 1, 10) >= ? AND substr(s.sale_date, 1, 10) <= ?
    GROUP BY c.id
    ORDER BY total_sales DESC
  `).all(fromDate, toDate);

  const supplierPurchases = db.prepare(`
    SELECT sup.id, sup.company_name, sup.gstin, sup.outstanding_balance,
           COUNT(p.id) AS purchase_count,
           ROUND(COALESCE(SUM(p.total_amount), 0), 2) AS total_purchased,
           ROUND(COALESCE(SUM(p.paid_amount), 0), 2) AS total_paid
    FROM suppliers sup
    LEFT JOIN purchases p ON p.supplier_id = sup.id
      AND p.purchase_date >= ? AND p.purchase_date <= ?
    GROUP BY sup.id
    ORDER BY total_purchased DESC
  `).all(fromDate, toDate);

  const paymentReport = db.prepare(`
    SELECT payment_method, direction,
           COUNT(*) AS tx_count,
           ROUND(SUM(amount), 2) AS total_amount
    FROM payments
    WHERE substr(payment_date, 1, 10) >= ? AND substr(payment_date, 1, 10) <= ?
    GROUP BY payment_method, direction
    ORDER BY total_amount DESC
  `).all(fromDate, toDate);

  const stockValuation = db.prepare(`
    SELECT m.name AS medicine_name, b.batch_number, b.expiry_date, b.available_qty,
           b.purchase_price, b.selling_price, b.mrp,
           ROUND(b.available_qty * b.purchase_price, 2) AS cost_value,
           ROUND(b.available_qty * b.selling_price, 2) AS retail_value
    FROM medicine_batches b
    JOIN medicines m ON m.id = b.medicine_id
    WHERE b.available_qty > 0
    ORDER BY b.expiry_date ASC
  `).all();

  return {
    range: { fromDate, toDate },
    salesSummary,
    profitSummary: {
      ...profitReport,
      total_expenses: expenseRow.total_expenses,
      net_profit: Number((profitReport.gross_profit - expenseRow.total_expenses).toFixed(2)),
    },
    dailySales,
    weeklySales,
    monthlySales,
    yearlySales,
    gstBreakdown,
    bestSelling,
    slowMoving,
    categorySales,
    customerSales,
    supplierPurchases,
    paymentReport,
    stockValuation,
  };
}
