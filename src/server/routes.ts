import { Router, type Response } from 'express';
import { z } from 'zod';
import { db, syncAutomatedNotifications, withTransaction } from './db.ts';
import {
  type AuthenticatedRequest,
  hashPassword,
  loadUserContext,
  rateLimit,
  requireAuth,
  requirePermission,
  requireRoles,
  signAuthToken,
  verifyPassword,
  writeAuditLog,
} from './auth.ts';
import { buildReportData } from './reports.ts';

export const apiRouter = Router();

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function handleZodError(res: Response, err: unknown): void {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: err.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; '),
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  const status = (err as { status?: number })?.status || 500;
  res.status(status).json({ error: message });
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ============================================================================
// 1. AUTHENTICATION & BOOTSTRAP
// ============================================================================

apiRouter.get('/auth/bootstrap-status', (_req, res) => {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  const settings = db.prepare('SELECT store_name FROM store_settings LIMIT 1').get() as { store_name: string } | undefined;
  res.json({
    needsSetup: cnt.cnt === 0,
    storeName: settings?.store_name || 'MedLedger Care Pharmacy',
  });
});

const bootstrapSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().max(25).optional().default(''),
  password: z.string().min(8).max(128),
});

apiRouter.post('/auth/bootstrap', rateLimit('auth', 60_000, 10), (req, res) => {
  try {
    const parsed = bootstrapSchema.parse(req.body);
    const result = withTransaction(() => {
      const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
      if (cnt.cnt > 0) {
        throw new HttpError(409, 'Administrator account is already configured. Please sign in.');
      }
      const adminRole = db.prepare("SELECT id, name FROM roles WHERE name = 'ADMIN'").get() as { id: number; name: string };
      const passwordHash = hashPassword(parsed.password);
      const insert = db.prepare(`
        INSERT INTO users (full_name, email, phone, password_hash, role_id, is_active, last_login_at)
        VALUES (?, ?, ?, ?, ?, 1, datetime('now'))
      `).run(parsed.fullName.trim(), parsed.email.trim().toLowerCase(), parsed.phone || null, passwordHash, adminRole.id);
      const userId = Number(insert.lastInsertRowid);
      db.prepare(`
        INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, details)
        VALUES (?, ?, 'ADMIN_BOOTSTRAP', 'USER', ?, 'Claimed initial system administrator account')
      `).run(userId, parsed.fullName.trim(), userId);
      return userId;
    });

    const ctx = loadUserContext(result)!;
    const token = signAuthToken({
      userId: ctx.id,
      email: ctx.email,
      roleId: ctx.roleId,
      roleName: ctx.roleName,
    });
    res.status(201).json({ token, user: ctx });
  } catch (err) {
    handleZodError(res, err);
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/login', rateLimit('auth', 60_000, 20), (req, res) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const userRow = db.prepare(`
      SELECT u.id, u.full_name, u.email, u.password_hash, u.role_id, u.is_active, r.name AS role_name
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE lower(u.email) = lower(?)
    `).get(parsed.email.trim()) as {
      id: number;
      full_name: string;
      email: string;
      password_hash: string;
      role_id: number;
      is_active: number;
      role_name: string;
    } | undefined;

    if (!userRow || !verifyPassword(parsed.password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    if (!userRow.is_active) {
      res.status(403).json({ error: 'This user account has been deactivated by an administrator' });
      return;
    }

    db.prepare("UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(userRow.id);
    const ctx = loadUserContext(userRow.id)!;
    const token = signAuthToken({
      userId: ctx.id,
      email: ctx.email,
      roleId: ctx.roleId,
      roleName: ctx.roleName,
    });

    db.prepare(`
      INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, details, ip_address)
      VALUES (?, ?, 'USER_LOGIN', 'USER', ?, 'Signed in to MedLedger', ?)
    `).run(ctx.id, ctx.fullName, ctx.id, req.ip || null);

    res.json({ token, user: ctx });
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

// ============================================================================
// 2. DASHBOARD ANALYTICS (100% REAL DATABASE QUERIES)
// ============================================================================

apiRouter.get('/dashboard', requireAuth, (_req, res) => {
  const today = todayIso();
  const in30 = addDaysIso(30);
  const monthStart = `${today.slice(0, 7)}-01`;

  const todaySalesRow = db.prepare(`
    SELECT COALESCE(SUM(grand_total), 0) AS total, COUNT(*) AS count
    FROM sales
    WHERE status = 'COMPLETED' AND substr(sale_date, 1, 10) = ?
  `).get(today) as { total: number; count: number };

  const monthlyRevenueRow = db.prepare(`
    SELECT COALESCE(SUM(grand_total), 0) AS total, COUNT(*) AS count
    FROM sales
    WHERE status = 'COMPLETED' AND substr(sale_date, 1, 10) >= ?
  `).get(monthStart) as { total: number; count: number };

  const totalPurchasesRow = db.prepare(`
    SELECT COALESCE(SUM(total_amount), 0) AS total, COUNT(*) AS count
    FROM purchases
  `).get() as { total: number; count: number };

  const profitRow = db.prepare(`
    SELECT
      COALESCE(SUM(si.taxable_amount), 0) AS revenue_ex_gst,
      COALESCE(SUM(si.quantity * si.purchase_price), 0) AS cogs
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'COMPLETED'
  `).get() as { revenue_ex_gst: number; cogs: number };

  const billDiscountsRow = db.prepare(`
    SELECT COALESCE(SUM(bill_discount_amount), 0) AS disc
    FROM sales WHERE status = 'COMPLETED'
  `).get() as { disc: number };

  const estimatedGrossProfit = Number((profitRow.revenue_ex_gst - profitRow.cogs - billDiscountsRow.disc).toFixed(2));

  const medCounts = db.prepare(`
    SELECT COUNT(*) AS total_medicines
    FROM medicines WHERE is_active = 1
  `).get() as { total_medicines: number };

  const stockCounts = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN expiry_date > ? THEN available_qty ELSE 0 END), 0) AS available_stock,
      COALESCE(SUM(CASE WHEN available_qty > 0 AND expiry_date <= ? THEN 1 ELSE 0 END), 0) AS expired_batches,
      COALESCE(SUM(CASE WHEN available_qty > 0 AND expiry_date > ? AND expiry_date <= ? THEN 1 ELSE 0 END), 0) AS near_expiry_batches
    FROM medicine_batches
  `).get(today, today, today, in30) as {
    available_stock: number;
    expired_batches: number;
    near_expiry_batches: number;
  };

  const lowStockRows = db.prepare(`
    SELECT m.id, m.name, m.brand_name, m.min_stock_qty,
           COALESCE(SUM(CASE WHEN b.expiry_date > ? THEN b.available_qty ELSE 0 END), 0) AS sellable_qty
    FROM medicines m
    LEFT JOIN medicine_batches b ON b.medicine_id = m.id
    WHERE m.is_active = 1
    GROUP BY m.id
    HAVING sellable_qty <= m.min_stock_qty
    ORDER BY sellable_qty ASC
  `).all(today) as Array<{ id: number; name: string; brand_name: string; min_stock_qty: number; sellable_qty: number }>;

  const customerStats = db.prepare(`
    SELECT COUNT(*) AS total_customers, COALESCE(SUM(outstanding_balance), 0) AS pending_customer_payments
    FROM customers WHERE mobile != '0000000000'
  `).get() as { total_customers: number; pending_customer_payments: number };

  const supplierPending = db.prepare(`
    SELECT COALESCE(SUM(outstanding_balance), 0) AS pending_supplier_payments
    FROM suppliers
  `).get() as { pending_supplier_payments: number };

  const dailySalesChart = db.prepare(`
    SELECT substr(sale_date, 1, 10) AS date,
           ROUND(COALESCE(SUM(grand_total), 0), 2) AS sales,
           ROUND(COALESCE(SUM(total_gst), 0), 2) AS gst,
           COUNT(*) AS bills
    FROM sales
    WHERE status = 'COMPLETED' AND substr(sale_date, 1, 10) >= ?
    GROUP BY substr(sale_date, 1, 10)
    ORDER BY date ASC
  `).all(addDaysIso(-29));

  const monthlyRevenueChart = db.prepare(`
    SELECT substr(sale_date, 1, 7) AS month,
           ROUND(COALESCE(SUM(grand_total), 0), 2) AS revenue
    FROM sales
    WHERE status = 'COMPLETED'
    GROUP BY substr(sale_date, 1, 7)
    ORDER BY month ASC
  `).all();

  const purchaseVsSalesChart = db.prepare(`
    SELECT m.month,
           ROUND(COALESCE((SELECT SUM(s.grand_total) FROM sales s WHERE s.status = 'COMPLETED' AND substr(s.sale_date, 1, 7) = m.month), 0), 2) AS sales,
           ROUND(COALESCE((SELECT SUM(p.total_amount) FROM purchases p WHERE substr(p.purchase_date, 1, 7) = m.month), 0), 2) AS purchases
    FROM (
      SELECT substr(sale_date, 1, 7) AS month FROM sales
      UNION
      SELECT substr(purchase_date, 1, 7) AS month FROM purchases
    ) m
    ORDER BY m.month ASC
  `).all();

  const profitAnalysisChart = db.prepare(`
    SELECT substr(s.sale_date, 1, 10) AS date,
           ROUND(SUM(si.taxable_amount), 2) AS revenue,
           ROUND(SUM(si.quantity * si.purchase_price), 2) AS cost,
           ROUND(SUM(si.taxable_amount - (si.quantity * si.purchase_price)), 2) AS profit
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'COMPLETED'
    GROUP BY substr(s.sale_date, 1, 10)
    ORDER BY date ASC
    LIMIT 14
  `).all();

  const topSellingMedicines = db.prepare(`
    SELECT m.id, m.name, m.brand_name,
           SUM(si.quantity) AS units_sold,
           ROUND(SUM(si.total_amount), 2) AS total_revenue
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    JOIN medicines m ON m.id = si.medicine_id
    WHERE s.status = 'COMPLETED'
    GROUP BY m.id
    ORDER BY units_sold DESC
    LIMIT 6
  `).all();

  const categoryDistribution = db.prepare(`
    SELECT c.name AS category,
           COUNT(DISTINCT m.id) AS medicine_count,
           COALESCE(SUM(b.available_qty), 0) AS total_units
    FROM categories c
    LEFT JOIN medicines m ON m.category_id = c.id AND m.is_active = 1
    LEFT JOIN medicine_batches b ON b.medicine_id = m.id
    GROUP BY c.id
    ORDER BY total_units DESC
  `).all();

  const recentTransactions = db.prepare(`
    SELECT s.id, s.invoice_number, s.sale_date, s.grand_total, s.paid_amount, s.due_amount,
           s.payment_method, s.payment_status, s.status,
           COALESCE(c.full_name, 'Walk-in Customer') AS customer_name
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    ORDER BY s.sale_date DESC, s.id DESC
    LIMIT 8
  `).all();

  res.json({
    kpis: {
      todaySales: Number(todaySalesRow.total.toFixed(2)),
      todayBills: todaySalesRow.count,
      monthlyRevenue: Number(monthlyRevenueRow.total.toFixed(2)),
      totalPurchases: Number(totalPurchasesRow.total.toFixed(2)),
      estimatedGrossProfit,
      totalMedicines: medCounts.total_medicines,
      availableStock: stockCounts.available_stock,
      lowStockCount: lowStockRows.length,
      expiredCount: stockCounts.expired_batches,
      nearExpiryCount: stockCounts.near_expiry_batches,
      totalCustomers: customerStats.total_customers,
      pendingCustomerPayments: Number(customerStats.pending_customer_payments.toFixed(2)),
      pendingSupplierPayments: Number(supplierPending.pending_supplier_payments.toFixed(2)),
    },
    charts: {
      dailySalesChart,
      monthlyRevenueChart,
      purchaseVsSalesChart,
      profitAnalysisChart,
      topSellingMedicines,
      categoryDistribution,
    },
    recentTransactions,
    lowStockAlerts: lowStockRows.slice(0, 8),
  });
});

// ============================================================================
// 3. CATEGORIES & MANUFACTURERS
// ============================================================================

apiRouter.get('/categories', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM categories ORDER BY name ASC').all());
});

apiRouter.post('/categories', requireAuth, requirePermission('medicines', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({ name: z.string().min(2).max(100), description: z.string().max(400).optional().default('') });
    const parsed = schema.parse(req.body);
    const info = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(parsed.name.trim(), parsed.description);
    writeAuditLog(req, 'CREATE_CATEGORY', 'CATEGORY', Number(info.lastInsertRowid), `Created category ${parsed.name}`);
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/categories/:id', requireAuth, requirePermission('medicines', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const schema = z.object({ name: z.string().min(2).max(100), description: z.string().max(400).optional().default('') });
    const parsed = schema.parse(req.body);
    db.prepare("UPDATE categories SET name = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(parsed.name.trim(), parsed.description, id);
    res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.delete('/categories/:id', requireAuth, requirePermission('medicines', 'delete'), (req, res) => {
  const id = Number(req.params['id']);
  const used = db.prepare('SELECT COUNT(*) AS cnt FROM medicines WHERE category_id = ?').get(id) as { cnt: number };
  if (used.cnt > 0) {
    res.status(400).json({ error: 'Cannot delete category assigned to existing medicines' });
    return;
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ ok: true });
});

apiRouter.get('/manufacturers', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM manufacturers ORDER BY name ASC').all());
});

apiRouter.post('/manufacturers', requireAuth, requirePermission('medicines', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(150),
      contactInfo: z.string().max(250).optional().default(''),
      country: z.string().max(80).optional().default('India'),
    });
    const parsed = schema.parse(req.body);
    const info = db.prepare('INSERT INTO manufacturers (name, contact_info, country) VALUES (?, ?, ?)').run(parsed.name.trim(), parsed.contactInfo, parsed.country);
    res.status(201).json(db.prepare('SELECT * FROM manufacturers WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 4. MEDICINES & BATCHES
// ============================================================================

apiRouter.get('/medicines', requireAuth, (req, res) => {
  const search = String(req.query['search'] || '').trim().toLowerCase();
  const categoryId = req.query['categoryId'] ? Number(req.query['categoryId']) : null;
  const manufacturerId = req.query['manufacturerId'] ? Number(req.query['manufacturerId']) : null;
  const today = todayIso();
  const in90 = addDaysIso(90);

  let sql = `
    SELECT m.*, c.name AS category_name, mf.name AS manufacturer_name,
           COALESCE(SUM(CASE WHEN b.expiry_date > ? THEN b.available_qty ELSE 0 END), 0) AS sellable_qty,
           COALESCE(SUM(b.available_qty), 0) AS total_qty,
           COALESCE(SUM(CASE WHEN b.available_qty > 0 AND b.expiry_date <= ? THEN b.available_qty ELSE 0 END), 0) AS expired_qty,
           COALESCE(SUM(CASE WHEN b.available_qty > 0 AND b.expiry_date > ? AND b.expiry_date <= ? THEN b.available_qty ELSE 0 END), 0) AS near_expiry_qty,
           MIN(CASE WHEN b.available_qty > 0 AND b.expiry_date > ? THEN b.expiry_date ELSE NULL END) AS nearest_expiry,
           COUNT(DISTINCT b.id) AS batch_count
    FROM medicines m
    JOIN categories c ON c.id = m.category_id
    JOIN manufacturers mf ON mf.id = m.manufacturer_id
    LEFT JOIN medicine_batches b ON b.medicine_id = m.id
    WHERE m.is_active = 1
  `;
  const params: Array<string | number> = [today, today, today, in90, today];

  if (categoryId) {
    sql += ' AND m.category_id = ?';
    params.push(categoryId);
  }
  if (manufacturerId) {
    sql += ' AND m.manufacturer_id = ?';
    params.push(manufacturerId);
  }
  if (search) {
    sql += ` AND (
      lower(m.name) LIKE ? OR lower(m.brand_name) LIKE ? OR lower(m.generic_name) LIKE ?
      OR lower(m.composition) LIKE ? OR lower(m.barcode) LIKE ? OR lower(m.medicine_code) LIKE ?
    )`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like);
  }

  sql += ' GROUP BY m.id ORDER BY m.name ASC';
  const rows = db.prepare(sql).all(...params) as Array<any>;

  // Attach sellable FEFO batches for quick POS usage
  const batchStmt = db.prepare(`
    SELECT * FROM medicine_batches
    WHERE medicine_id = ?
    ORDER BY expiry_date ASC
  `);
  const enriched = rows.map((r) => {
    const batches = batchStmt.all(r.id) as Array<any>;
    let stockStatus = 'AVAILABLE';
    if (r.sellable_qty === 0 && r.expired_qty > 0) stockStatus = 'EXPIRED';
    else if (r.sellable_qty === 0) stockStatus = 'OUT_OF_STOCK';
    else if (r.sellable_qty <= r.min_stock_qty) stockStatus = 'LOW_STOCK';
    else if (r.near_expiry_qty > 0) stockStatus = 'NEAR_EXPIRY';
    return { ...r, stock_status: stockStatus, batches };
  });

  res.json(enriched);
});

apiRouter.get('/medicines/barcode/:barcode', requireAuth, (req, res) => {
  const barcode = String(req.params['barcode'] || '').trim();
  const today = todayIso();
  const med = db.prepare(`
    SELECT m.*, c.name AS category_name, mf.name AS manufacturer_name
    FROM medicines m
    JOIN categories c ON c.id = m.category_id
    JOIN manufacturers mf ON mf.id = m.manufacturer_id
    WHERE (m.barcode = ? OR m.medicine_code = ?) AND m.is_active = 1
  `).get(barcode, barcode) as any;

  if (!med) {
    res.status(404).json({ error: `No medicine found for barcode "${barcode}"` });
    return;
  }

  const batches = db.prepare(`
    SELECT * FROM medicine_batches
    WHERE medicine_id = ? AND available_qty > 0 AND expiry_date > ?
    ORDER BY expiry_date ASC
  `).all(med.id, today);

  const expiredCount = (db.prepare(`
    SELECT COUNT(*) AS cnt FROM medicine_batches
    WHERE medicine_id = ? AND available_qty > 0 AND expiry_date <= ?
  `).get(med.id, today) as { cnt: number }).cnt;

  res.json({ medicine: med, fefoBatches: batches, hasExpiredStock: expiredCount > 0 });
});

apiRouter.get('/medicines/:id', requireAuth, (req, res) => {
  const id = Number(req.params['id']);
  const med = db.prepare(`
    SELECT m.*, c.name AS category_name, mf.name AS manufacturer_name
    FROM medicines m
    JOIN categories c ON c.id = m.category_id
    JOIN manufacturers mf ON mf.id = m.manufacturer_id
    WHERE m.id = ?
  `).get(id);

  if (!med) {
    res.status(404).json({ error: 'Medicine not found' });
    return;
  }

  const batches = db.prepare('SELECT * FROM medicine_batches WHERE medicine_id = ? ORDER BY expiry_date ASC').all(id);
  const salesHistory = db.prepare(`
    SELECT si.*, s.invoice_number, s.sale_date, s.status AS invoice_status,
           COALESCE(c.full_name, 'Walk-in Customer') AS customer_name
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    LEFT JOIN customers c ON c.id = s.customer_id
    WHERE si.medicine_id = ?
    ORDER BY s.sale_date DESC
    LIMIT 25
  `).all(id);

  const movements = db.prepare(`
    SELECT sm.*, b.batch_number
    FROM stock_movements sm
    JOIN medicine_batches b ON b.id = sm.batch_id
    WHERE sm.medicine_id = ?
    ORDER BY sm.created_at DESC, sm.id DESC
    LIMIT 30
  `).all(id);

  res.json({ medicine: med, batches, salesHistory, movements });
});

const medicineSchema = z.object({
  medicineCode: z.string().min(2).max(40).optional(),
  name: z.string().min(2).max(160),
  brandName: z.string().min(1).max(120),
  genericName: z.string().min(1).max(160),
  composition: z.string().min(1).max(400),
  categoryId: z.coerce.number().int().positive(),
  manufacturerId: z.coerce.number().int().positive(),
  gstPercentage: z.coerce.number().min(0).max(28),
  hsnCode: z.string().min(4).max(20),
  minStockQty: z.coerce.number().int().min(0),
  barcode: z.string().min(4).max(64).optional(),
  prescriptionRequired: z.boolean().default(false),
  description: z.string().max(1000).optional().default(''),
  initialBatch: z.object({
    batchNumber: z.string().min(1).max(64),
    mfgDate: z.string().min(10),
    expiryDate: z.string().min(10),
    purchasePrice: z.coerce.number().min(0),
    sellingPrice: z.coerce.number().min(0),
    mrp: z.coerce.number().min(0),
    availableQty: z.coerce.number().int().min(0),
  }).optional(),
});

apiRouter.post('/medicines', requireAuth, requirePermission('medicines', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = medicineSchema.parse(req.body);
    const medId = withTransaction(() => {
      const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM medicines').get() as { m: number }).m) + 1001;
      const code = parsed.medicineCode?.trim() || `MED-${nextNum}`;
      const barcode = parsed.barcode?.trim() || `89012345${String(nextNum).padStart(5, '0')}`;

      const info = db.prepare(`
        INSERT INTO medicines (
          medicine_code, name, brand_name, generic_name, composition,
          category_id, manufacturer_id, gst_percentage, hsn_code, min_stock_qty,
          barcode, prescription_required, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        code, parsed.name.trim(), parsed.brandName.trim(), parsed.genericName.trim(), parsed.composition.trim(),
        parsed.categoryId, parsed.manufacturerId, parsed.gstPercentage, parsed.hsnCode.trim(),
        parsed.minStockQty, barcode, parsed.prescriptionRequired ? 1 : 0, parsed.description
      );
      const id = Number(info.lastInsertRowid);

      if (parsed.initialBatch) {
        const b = parsed.initialBatch;
        const status = b.expiryDate <= todayIso() ? 'EXPIRED' : 'ACTIVE';
        const batchInfo = db.prepare(`
          INSERT INTO medicine_batches (
            medicine_id, batch_number, mfg_date, expiry_date, purchase_price,
            selling_price, mrp, available_qty, opening_qty, damaged_qty, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `).run(id, b.batchNumber.trim(), b.mfgDate, b.expiryDate, b.purchasePrice, b.sellingPrice, b.mrp, b.availableQty, b.availableQty, status);

        if (b.availableQty > 0) {
          db.prepare(`
            INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
            VALUES (?, ?, 'OPENING', ?, ?, 'BATCH', ?, 'Initial batch stock entry', ?)
          `).run(id, Number(batchInfo.lastInsertRowid), b.availableQty, b.availableQty, Number(batchInfo.lastInsertRowid), req.authUser!.id);
        }
      }

      writeAuditLog(req, 'CREATE_MEDICINE', 'MEDICINE', id, `Added medicine ${parsed.name}`);
      return id;
    });

    syncAutomatedNotifications();
    res.status(201).json(db.prepare('SELECT * FROM medicines WHERE id = ?').get(medId));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/medicines/:id', requireAuth, requirePermission('medicines', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const parsed = medicineSchema.omit({ initialBatch: true }).parse(req.body);
    db.prepare(`
      UPDATE medicines SET
        name = ?, brand_name = ?, generic_name = ?, composition = ?,
        category_id = ?, manufacturer_id = ?, gst_percentage = ?, hsn_code = ?,
        min_stock_qty = ?, barcode = COALESCE(?, barcode), prescription_required = ?,
        description = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      parsed.name.trim(), parsed.brandName.trim(), parsed.genericName.trim(), parsed.composition.trim(),
      parsed.categoryId, parsed.manufacturerId, parsed.gstPercentage, parsed.hsnCode.trim(),
      parsed.minStockQty, parsed.barcode?.trim() || null, parsed.prescriptionRequired ? 1 : 0,
      parsed.description, id
    );
    writeAuditLog(req, 'UPDATE_MEDICINE', 'MEDICINE', id, `Updated medicine ${parsed.name}`);
    syncAutomatedNotifications();
    res.json(db.prepare('SELECT * FROM medicines WHERE id = ?').get(id));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.delete('/medicines/:id', requireAuth, requirePermission('medicines', 'delete'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params['id']);
  const saleUsage = db.prepare('SELECT COUNT(*) AS cnt FROM sale_items WHERE medicine_id = ?').get(id) as { cnt: number };
  const stockSum = db.prepare('SELECT COALESCE(SUM(available_qty), 0) AS qty FROM medicine_batches WHERE medicine_id = ?').get(id) as { qty: number };

  if (stockSum.qty > 0) {
    res.status(400).json({ error: `Cannot delete medicine while ${stockSum.qty} units remain in stock. Adjust stock to 0 first.` });
    return;
  }
  if (saleUsage.cnt > 0) {
    // Archive cleanly to preserve historical invoice integrity
    db.prepare("UPDATE medicines SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    writeAuditLog(req, 'ARCHIVE_MEDICINE', 'MEDICINE', id, 'Archived medicine with historical invoices');
    res.json({ ok: true, archived: true });
    return;
  }
  db.prepare('DELETE FROM medicine_batches WHERE medicine_id = ?').run(id);
  db.prepare('DELETE FROM medicines WHERE id = ?').run(id);
  writeAuditLog(req, 'DELETE_MEDICINE', 'MEDICINE', id, 'Deleted unused medicine');
  res.json({ ok: true });
});

const batchSchema = z.object({
  batchNumber: z.string().min(1).max(64),
  mfgDate: z.string().min(10),
  expiryDate: z.string().min(10),
  purchasePrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  mrp: z.coerce.number().min(0),
  availableQty: z.coerce.number().int().min(0),
});

apiRouter.post('/medicines/:id/batches', requireAuth, requirePermission('medicines', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const medicineId = Number(req.params['id']);
    const b = batchSchema.parse(req.body);
    const batchId = withTransaction(() => {
      const status = b.expiryDate <= todayIso() ? 'EXPIRED' : 'ACTIVE';
      const info = db.prepare(`
        INSERT INTO medicine_batches (
          medicine_id, batch_number, mfg_date, expiry_date, purchase_price, selling_price, mrp, available_qty, opening_qty, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(medicineId, b.batchNumber.trim(), b.mfgDate, b.expiryDate, b.purchasePrice, b.sellingPrice, b.mrp, b.availableQty, b.availableQty, status);
      const id = Number(info.lastInsertRowid);
      if (b.availableQty > 0) {
        db.prepare(`
          INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
          VALUES (?, ?, 'STOCK_IN', ?, ?, 'BATCH', ?, 'Manual batch added', ?)
        `).run(medicineId, id, b.availableQty, b.availableQty, id, req.authUser!.id);
      }
      writeAuditLog(req, 'ADD_BATCH', 'BATCH', id, `Added batch ${b.batchNumber} for medicine #${medicineId}`);
      return id;
    });
    syncAutomatedNotifications();
    res.status(201).json(db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(batchId));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.post('/medicines/bulk-import', requireAuth, requirePermission('medicines', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const rowSchema = z.object({
      name: z.string().min(2),
      brandName: z.string().min(1),
      genericName: z.string().min(1),
      composition: z.string().default('Standard'),
      categoryName: z.string().min(1),
      manufacturerName: z.string().min(1),
      gstPercentage: z.coerce.number().min(0).max(28).default(12),
      hsnCode: z.string().default('30049099'),
      minStockQty: z.coerce.number().int().min(0).default(10),
      barcode: z.string().optional(),
      prescriptionRequired: z.boolean().default(false),
      batchNumber: z.string().optional(),
      mfgDate: z.string().optional(),
      expiryDate: z.string().optional(),
      purchasePrice: z.coerce.number().min(0).optional(),
      sellingPrice: z.coerce.number().min(0).optional(),
      mrp: z.coerce.number().min(0).optional(),
      qty: z.coerce.number().int().min(0).optional(),
    });
    const payload = z.object({ rows: z.array(rowSchema).min(1).max(500) }).parse(req.body);

    const imported = withTransaction(() => {
      let count = 0;
      for (const item of payload.rows) {
        let cat = db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?)').get(item.categoryName.trim()) as { id: number } | undefined;
        if (!cat) {
          const cRes = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(item.categoryName.trim(), 'Imported category');
          cat = { id: Number(cRes.lastInsertRowid) };
        }
        let mfg = db.prepare('SELECT id FROM manufacturers WHERE lower(name) = lower(?)').get(item.manufacturerName.trim()) as { id: number } | undefined;
        if (!mfg) {
          const mRes = db.prepare('INSERT INTO manufacturers (name) VALUES (?)').run(item.manufacturerName.trim());
          mfg = { id: Number(mRes.lastInsertRowid) };
        }
        const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM medicines').get() as { m: number }).m) + 1001;
        const code = `MED-${nextNum}`;
        const barcode = item.barcode?.trim() || `89012345${String(nextNum).padStart(5, '0')}`;
        const medRes = db.prepare(`
          INSERT INTO medicines (
            medicine_code, name, brand_name, generic_name, composition,
            category_id, manufacturer_id, gst_percentage, hsn_code, min_stock_qty,
            barcode, prescription_required
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          code, item.name.trim(), item.brandName.trim(), item.genericName.trim(), item.composition,
          cat.id, mfg.id, item.gstPercentage, item.hsnCode, item.minStockQty,
          barcode, item.prescriptionRequired ? 1 : 0
        );
        const medId = Number(medRes.lastInsertRowid);
        if (item.batchNumber && item.expiryDate) {
          const qty = item.qty ?? 0;
          const bRes = db.prepare(`
            INSERT INTO medicine_batches (
              medicine_id, batch_number, mfg_date, expiry_date, purchase_price, selling_price, mrp, available_qty, opening_qty, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            medId, item.batchNumber.trim(), item.mfgDate || todayIso(), item.expiryDate,
            item.purchasePrice ?? 0, item.sellingPrice ?? 0, item.mrp ?? item.sellingPrice ?? 0,
            qty, qty, item.expiryDate <= todayIso() ? 'EXPIRED' : 'ACTIVE'
          );
          if (qty > 0) {
            db.prepare(`
              INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
              VALUES (?, ?, 'OPENING', ?, ?, 'IMPORT', ?, 'Bulk CSV import', ?)
            `).run(medId, Number(bRes.lastInsertRowid), qty, qty, medId, req.authUser!.id);
          }
        }
        count++;
      }
      writeAuditLog(req, 'BULK_IMPORT_MEDICINES', 'MEDICINE', null, `Imported ${count} medicines via CSV`);
      return count;
    });
    syncAutomatedNotifications();
    res.status(201).json({ imported });
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 5. INVENTORY & EXPIRY MANAGEMENT
// ============================================================================

apiRouter.get('/inventory', requireAuth, (req, res) => {
  const statusFilter = String(req.query['status'] || 'ALL').toUpperCase();
  const today = todayIso();
  const in90 = addDaysIso(90);

  const batches = db.prepare(`
    SELECT b.*, m.name AS medicine_name, m.brand_name, m.generic_name, m.medicine_code,
           m.barcode, m.min_stock_qty, m.gst_percentage, m.hsn_code, m.prescription_required,
           c.name AS category_name, mf.name AS manufacturer_name
    FROM medicine_batches b
    JOIN medicines m ON m.id = b.medicine_id
    JOIN categories c ON c.id = m.category_id
    JOIN manufacturers mf ON mf.id = m.manufacturer_id
    WHERE m.is_active = 1
    ORDER BY b.expiry_date ASC, m.name ASC
  `).all() as Array<any>;

  const enriched = batches.map((b) => {
    let computedStatus = 'AVAILABLE';
    if (b.available_qty === 0) computedStatus = 'OUT_OF_STOCK';
    else if (b.expiry_date <= today) computedStatus = 'EXPIRED';
    else if (b.expiry_date <= in90) computedStatus = 'NEAR_EXPIRY';
    else if (b.available_qty <= b.min_stock_qty) computedStatus = 'LOW_STOCK';
    return { ...b, computed_status: computedStatus, stock_value: Number((b.available_qty * b.purchase_price).toFixed(2)) };
  });

  const filtered = statusFilter === 'ALL' ? enriched : enriched.filter((b) => b.computed_status === statusFilter);
  res.json(filtered);
});

apiRouter.get('/inventory/movements', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT sm.*, m.name AS medicine_name, b.batch_number, u.full_name AS actor_name
    FROM stock_movements sm
    JOIN medicines m ON m.id = sm.medicine_id
    JOIN medicine_batches b ON b.id = sm.batch_id
    LEFT JOIN users u ON u.id = sm.created_by
    ORDER BY sm.created_at DESC, sm.id DESC
    LIMIT 200
  `).all();
  res.json(rows);
});

const adjustSchema = z.object({
  batchId: z.coerce.number().int().positive(),
  adjustmentType: z.enum(['STOCK_IN', 'STOCK_OUT', 'DAMAGED', 'EXPIRED_WRITE_OFF', 'PHYSICAL_VERIFICATION']),
  quantity: z.coerce.number().int().min(0),
  reason: z.string().min(2).max(300),
});

apiRouter.post('/inventory/adjust', requireAuth, requirePermission('inventory', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = adjustSchema.parse(req.body);
    const updated = withTransaction(() => {
      const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(parsed.batchId) as any;
      if (!batch) throw new HttpError(404, 'Batch not found');

      let delta = 0;
      let newQty = batch.available_qty;
      let newDamaged = batch.damaged_qty;

      if (parsed.adjustmentType === 'STOCK_IN') {
        if (parsed.quantity <= 0) throw new HttpError(400, 'Quantity must be positive');
        delta = parsed.quantity;
        newQty += parsed.quantity;
      } else if (parsed.adjustmentType === 'PHYSICAL_VERIFICATION') {
        delta = parsed.quantity - batch.available_qty;
        newQty = parsed.quantity;
      } else {
        if (parsed.quantity <= 0) throw new HttpError(400, 'Quantity must be positive');
        if (parsed.quantity > batch.available_qty) {
          throw new HttpError(400, `Cannot deduct ${parsed.quantity} units; only ${batch.available_qty} available`);
        }
        delta = -parsed.quantity;
        newQty -= parsed.quantity;
        if (parsed.adjustmentType === 'DAMAGED') newDamaged += parsed.quantity;
      }

      if (newQty < 0) throw new HttpError(400, 'Stock quantity cannot become negative');

      db.prepare(`
        UPDATE medicine_batches
        SET available_qty = ?, damaged_qty = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(newQty, newDamaged, batch.id);

      db.prepare(`
        INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
        VALUES (?, ?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?)
      `).run(batch.medicine_id, batch.id, parsed.adjustmentType, delta, newQty, batch.id, parsed.reason.trim(), req.authUser!.id);

      writeAuditLog(req, 'STOCK_ADJUSTMENT', 'BATCH', batch.id, `${parsed.adjustmentType} (${delta >= 0 ? '+' : ''}${delta}): ${parsed.reason}`);
      return db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(batch.id);
    });
    syncAutomatedNotifications();
    res.json(updated);
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/expiry', requireAuth, (_req, res) => {
  const today = todayIso();
  const in30 = addDaysIso(30);
  const in60 = addDaysIso(60);
  const in90 = addDaysIso(90);

  const allBatches = db.prepare(`
    SELECT b.*, m.name AS medicine_name, m.brand_name, m.medicine_code, c.name AS category_name, mf.name AS manufacturer_name
    FROM medicine_batches b
    JOIN medicines m ON m.id = b.medicine_id
    JOIN categories c ON c.id = m.category_id
    JOIN manufacturers mf ON mf.id = m.manufacturer_id
    WHERE b.available_qty > 0
    ORDER BY b.expiry_date ASC
  `).all() as Array<any>;

  const expired = allBatches.filter((b) => b.expiry_date <= today);
  const within30 = allBatches.filter((b) => b.expiry_date > today && b.expiry_date <= in30);
  const within60 = allBatches.filter((b) => b.expiry_date > in30 && b.expiry_date <= in60);
  const within90 = allBatches.filter((b) => b.expiry_date > in60 && b.expiry_date <= in90);

  const expiredValue = Number(expired.reduce((sum, b) => sum + b.available_qty * b.purchase_price, 0).toFixed(2));
  const nearExpiryValue = Number([...within30, ...within60, ...within90].reduce((sum, b) => sum + b.available_qty * b.purchase_price, 0).toFixed(2));

  const supplierReturns = db.prepare(`
    SELECT r.*, s.company_name AS supplier_name, m.name AS medicine_name, b.batch_number
    FROM returns r
    JOIN medicines m ON m.id = r.medicine_id
    JOIN medicine_batches b ON b.id = r.batch_id
    LEFT JOIN suppliers s ON s.id = r.supplier_id
    WHERE r.return_type = 'PURCHASE_RETURN'
    ORDER BY r.created_at DESC
  `).all();

  res.json({
    expired,
    within30,
    within60,
    within90,
    expiredValue,
    nearExpiryValue,
    supplierReturns,
  });
});

apiRouter.post('/expiry/return-to-supplier', requireAuth, requirePermission('expiry', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      batchId: z.coerce.number().int().positive(),
      supplierId: z.coerce.number().int().positive(),
      quantity: z.coerce.number().int().positive(),
      reason: z.string().min(2).max(300),
    });
    const parsed = schema.parse(req.body);

    const ret = withTransaction(() => {
      const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(parsed.batchId) as any;
      if (!batch) throw new HttpError(404, 'Batch not found');
      if (parsed.quantity > batch.available_qty) throw new HttpError(400, 'Return quantity exceeds available batch stock');

      const newQty = batch.available_qty - parsed.quantity;
      const creditAmount = Number((parsed.quantity * batch.purchase_price).toFixed(2));
      const retNumber = `PRET-${Date.now().toString().slice(-6)}`;

      db.prepare("UPDATE medicine_batches SET available_qty = ?, status = CASE WHEN ? = 0 THEN 'RETURNED' ELSE status END, updated_at = datetime('now') WHERE id = ?")
        .run(newQty, newQty, batch.id);

      const retRes = db.prepare(`
        INSERT INTO returns (return_number, return_type, supplier_id, medicine_id, batch_id, quantity, refund_amount, condition, restocked, reason, created_by)
        VALUES (?, 'PURCHASE_RETURN', ?, ?, ?, ?, ?, 'EXPIRED_OR_NEAR', 0, ?, ?)
      `).run(retNumber, parsed.supplierId, batch.medicine_id, batch.id, parsed.quantity, creditAmount, parsed.reason.trim(), req.authUser!.id);

      db.prepare("UPDATE suppliers SET outstanding_balance = MAX(0, outstanding_balance - ?), updated_at = datetime('now') WHERE id = ?")
        .run(creditAmount, parsed.supplierId);

      db.prepare(`
        INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
        VALUES (?, ?, 'RETURN_TO_SUPPLIER', ?, ?, 'RETURN', ?, ?, ?)
      `).run(batch.medicine_id, batch.id, -parsed.quantity, newQty, Number(retRes.lastInsertRowid), parsed.reason.trim(), req.authUser!.id);

      writeAuditLog(req, 'RETURN_TO_SUPPLIER', 'RETURN', Number(retRes.lastInsertRowid), `Returned ${parsed.quantity} units of batch ${batch.batch_number} to supplier #${parsed.supplierId}`);
      return db.prepare('SELECT * FROM returns WHERE id = ?').get(retRes.lastInsertRowid);
    });
    syncAutomatedNotifications();
    res.status(201).json(ret);
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 6. BILLING, POS, INVOICE CANCELLATION & SALES RETURNS
// ============================================================================

apiRouter.get('/sales', requireAuth, (req, res) => {
  const status = String(req.query['status'] || '').trim();
  const search = String(req.query['search'] || '').trim().toLowerCase();

  let sql = `
    SELECT s.*, COALESCE(c.full_name, 'Walk-in Customer') AS customer_name, c.mobile AS customer_mobile,
           u.full_name AS billed_by,
           (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN users u ON u.id = s.created_by
    WHERE 1=1
  `;
  const params: Array<string> = [];
  if (status && status !== 'ALL') {
    sql += ' AND s.status = ?';
    params.push(status);
  }
  if (search) {
    sql += ' AND (lower(s.invoice_number) LIKE ? OR lower(COALESCE(c.full_name, \'\')) LIKE ? OR lower(COALESCE(c.mobile, \'\')) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY s.sale_date DESC, s.id DESC LIMIT 200';
  res.json(db.prepare(sql).all(...params));
});

apiRouter.get('/sales/:id', requireAuth, (req, res) => {
  const id = Number(req.params['id']);
  const sale = db.prepare(`
    SELECT s.*, COALESCE(c.full_name, 'Walk-in Customer') AS customer_name,
           c.mobile AS customer_mobile, c.address AS customer_address, c.email AS customer_email, c.gstin AS customer_gstin,
           u.full_name AS billed_by,
           p.prescription_number, p.doctor_name, p.status AS prescription_status
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN users u ON u.id = s.created_by
    LEFT JOIN prescriptions p ON p.id = s.prescription_id
    WHERE s.id = ?
  `).get(id);

  if (!sale) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }

  const items = db.prepare(`
    SELECT si.*, m.name AS medicine_name, m.brand_name, m.generic_name, m.hsn_code, m.barcode,
           b.expiry_date, b.mrp
    FROM sale_items si
    JOIN medicines m ON m.id = si.medicine_id
    JOIN medicine_batches b ON b.id = si.batch_id
    WHERE si.sale_id = ?
  `).all(id);

  const payments = db.prepare('SELECT * FROM payments WHERE sale_id = ? ORDER BY payment_date DESC').all(id);
  const returns = db.prepare(`
    SELECT r.*, m.name AS medicine_name, b.batch_number
    FROM returns r
    JOIN medicines m ON m.id = r.medicine_id
    JOIN medicine_batches b ON b.id = r.batch_id
    WHERE r.sale_id = ?
  `).all(id);
  const store = db.prepare('SELECT * FROM store_settings LIMIT 1').get();

  res.json({ sale, items, payments, returns, store });
});

const createSaleSchema = z.object({
  customerId: z.coerce.number().int().positive().nullable().optional(),
  walkInCustomer: z.object({
    fullName: z.string().min(2).max(120),
    mobile: z.string().min(8).max(20),
    address: z.string().max(300).optional().default(''),
  }).optional(),
  prescriptionId: z.coerce.number().int().positive().nullable().optional(),
  billDiscountAmount: z.coerce.number().min(0).default(0),
  isInterstate: z.boolean().default(false),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'PARTIAL']),
  paidAmount: z.coerce.number().min(0).optional(),
  paymentReference: z.string().max(120).optional().default(''),
  items: z.array(z.object({
    medicineId: z.coerce.number().int().positive(),
    batchId: z.coerce.number().int().positive().optional(), // optional: auto-FEFO if omitted
    quantity: z.coerce.number().int().positive(),
    discountPercent: z.coerce.number().min(0).max(100).default(0),
  })).min(1),
});

apiRouter.post('/sales', requireAuth, requirePermission('billing', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = createSaleSchema.parse(req.body);
    const today = todayIso();

    const saleId = withTransaction(() => {
      let customerId = parsed.customerId || null;
      if (!customerId && parsed.walkInCustomer) {
        const existing = db.prepare('SELECT id FROM customers WHERE mobile = ?').get(parsed.walkInCustomer.mobile.trim()) as { id: number } | undefined;
        if (existing) {
          customerId = existing.id;
        } else {
          const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM customers').get() as { m: number }).m) + 1;
          const custRes = db.prepare(`
            INSERT INTO customers (customer_code, full_name, mobile, address)
            VALUES (?, ?, ?, ?)
          `).run(`CUST-${String(nextNum).padStart(4, '0')}`, parsed.walkInCustomer.fullName.trim(), parsed.walkInCustomer.mobile.trim(), parsed.walkInCustomer.address);
          customerId = Number(custRes.lastInsertRowid);
        }
      }
      if (!customerId) {
        const walkin = db.prepare("SELECT id FROM customers WHERE mobile = '0000000000' LIMIT 1").get() as { id: number } | undefined;
        customerId = walkin?.id ?? null;
      }

      // Expand items using explicit batch or FEFO allocation
      const allocatedLines: Array<{
        medicine: any;
        batch: any;
        quantity: number;
        discountPercent: number;
      }> = [];

      let needsPrescription = false;

      for (const reqItem of parsed.items) {
        const med = db.prepare('SELECT * FROM medicines WHERE id = ? AND is_active = 1').get(reqItem.medicineId) as any;
        if (!med) throw new HttpError(404, `Medicine #${reqItem.medicineId} not found`);
        if (med.prescription_required) needsPrescription = true;

        if (reqItem.batchId) {
          const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ? AND medicine_id = ?').get(reqItem.batchId, med.id) as any;
          if (!batch) throw new HttpError(404, `Selected batch not found for ${med.name}`);
          if (batch.expiry_date <= today) {
            throw new HttpError(400, `Blocked: Batch ${batch.batch_number} of ${med.name} expired on ${batch.expiry_date} and cannot be sold.`);
          }
          if (batch.available_qty < reqItem.quantity) {
            throw new HttpError(400, `Insufficient stock for ${med.name} (Batch ${batch.batch_number}): requested ${reqItem.quantity}, available ${batch.available_qty}`);
          }
          allocatedLines.push({ medicine: med, batch, quantity: reqItem.quantity, discountPercent: reqItem.discountPercent });
        } else {
          // FEFO allocation across non-expired active batches ordered by earliest expiry_date
          const fefoBatches = db.prepare(`
            SELECT * FROM medicine_batches
            WHERE medicine_id = ? AND available_qty > 0 AND expiry_date > ?
            ORDER BY expiry_date ASC
          `).all(med.id, today) as Array<any>;

          let remaining = reqItem.quantity;
          for (const b of fefoBatches) {
            if (remaining <= 0) break;
            const take = Math.min(remaining, b.available_qty);
            allocatedLines.push({ medicine: med, batch: b, quantity: take, discountPercent: reqItem.discountPercent });
            remaining -= take;
          }
          if (remaining > 0) {
            throw new HttpError(400, `Insufficient non-expired stock for ${med.name}. Missing ${remaining} units.`);
          }
        }
      }

      if (needsPrescription) {
        if (!parsed.prescriptionId) {
          throw new HttpError(400, 'One or more medicines require a verified prescription. Please link a verified prescription before billing.');
        }
        const rx = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(parsed.prescriptionId) as any;
        if (!rx) throw new HttpError(404, 'Linked prescription not found');
        if (rx.status !== 'VERIFIED') {
          throw new HttpError(400, `Prescription ${rx.prescription_number} is currently ${rx.status}. A pharmacist must verify it before dispensing Schedule H medicines.`);
        }
      }

      // Compute line totals & GST
      let grossSubtotal = 0;
      let itemDiscountTotal = 0;
      let netTaxableBeforeBillDisc = 0;

      const preliminary = allocatedLines.map((line) => {
        const lineGross = line.quantity * line.batch.selling_price;
        const itemDisc = Number(((lineGross * line.discountPercent) / 100).toFixed(2));
        const netBeforeBillDisc = Number((lineGross - itemDisc).toFixed(2));
        grossSubtotal += lineGross;
        itemDiscountTotal += itemDisc;
        netTaxableBeforeBillDisc += netBeforeBillDisc;
        return { ...line, lineGross, itemDisc, netBeforeBillDisc };
      });

      const billDiscount = Math.min(parsed.billDiscountAmount, netTaxableBeforeBillDisc);
      let cgstTotal = 0;
      let sgstTotal = 0;
      let igstTotal = 0;

      const finalizedItems = preliminary.map((line) => {
        const billDiscShare = netTaxableBeforeBillDisc > 0
          ? Number(((line.netBeforeBillDisc / netTaxableBeforeBillDisc) * billDiscount).toFixed(2))
          : 0;
        const taxable = Number(Math.max(0, line.netBeforeBillDisc - billDiscShare).toFixed(2));
        const gstAmt = Number(((taxable * line.medicine.gst_percentage) / 100).toFixed(2));
        let cgst = 0, sgst = 0, igst = 0;
        if (parsed.isInterstate) {
          igst = gstAmt;
        } else {
          cgst = Number((gstAmt / 2).toFixed(2));
          sgst = Number((gstAmt - cgst).toFixed(2));
        }
        cgstTotal += cgst;
        sgstTotal += sgst;
        igstTotal += igst;
        const totalAmount = Number((taxable + gstAmt).toFixed(2));
        return { ...line, taxable, cgst, sgst, igst, totalAmount };
      });

      const totalGst = Number((cgstTotal + sgstTotal + igstTotal).toFixed(2));
      const exactGrandTotal = Number((netTaxableBeforeBillDisc - billDiscount + totalGst).toFixed(2));
      const grandTotal = Math.round(exactGrandTotal);
      const roundOff = Number((grandTotal - exactGrandTotal).toFixed(2));

      const paidAmount = parsed.paymentMethod === 'PARTIAL'
        ? Math.min(grandTotal, Number((parsed.paidAmount ?? 0).toFixed(2)))
        : grandTotal;
      const dueAmount = Number(Math.max(0, grandTotal - paidAmount).toFixed(2));
      const paymentStatus = dueAmount === 0 ? 'PAID' : (paidAmount > 0 ? 'PARTIAL' : 'PENDING');

      const settings = db.prepare('SELECT invoice_prefix FROM store_settings LIMIT 1').get() as { invoice_prefix: string } | undefined;
      const prefix = settings?.invoice_prefix || 'INV';
      const nextSeq = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM sales').get() as { m: number }).m) + 1;
      const invoiceNumber = `${prefix}-${new Date().getFullYear()}-${String(nextSeq).padStart(4, '0')}`;

      const saleRes = db.prepare(`
        INSERT INTO sales (
          invoice_number, customer_id, prescription_id, sale_date, subtotal,
          item_discount_total, bill_discount_amount, cgst_amount, sgst_amount, igst_amount,
          total_gst, round_off, grand_total, paid_amount, due_amount,
          payment_method, payment_status, status, is_interstate, created_by
        ) VALUES (?, ?, ?, datetime('now'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)
      `).run(
        invoiceNumber, customerId, parsed.prescriptionId || null,
        Number(grossSubtotal.toFixed(2)), Number(itemDiscountTotal.toFixed(2)), Number(billDiscount.toFixed(2)),
        Number(cgstTotal.toFixed(2)), Number(sgstTotal.toFixed(2)), Number(igstTotal.toFixed(2)),
        totalGst, roundOff, grandTotal, paidAmount, dueAmount,
        parsed.paymentMethod, paymentStatus, parsed.isInterstate ? 1 : 0, req.authUser!.id
      );
      const id = Number(saleRes.lastInsertRowid);

      const insertItem = db.prepare(`
        INSERT INTO sale_items (
          sale_id, medicine_id, batch_id, batch_number, quantity, unit_price, purchase_price,
          discount_percent, discount_amount, gst_percentage, taxable_amount,
          cgst_amount, sgst_amount, igst_amount, total_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const decBatch = db.prepare(`
        UPDATE medicine_batches
        SET available_qty = available_qty - ?, updated_at = datetime('now')
        WHERE id = ? AND available_qty >= ?
      `);
      const insertMove = db.prepare(`
        INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
        VALUES (?, ?, 'SALE_OUT', ?, ?, 'SALE', ?, ?, ?)
      `);

      for (const item of finalizedItems) {
        const upd = decBatch.run(item.quantity, item.batch.id, item.quantity);
        if (upd.changes === 0) {
          throw new HttpError(409, `Concurrent stock conflict on ${item.medicine.name} batch ${item.batch.batch_number}`);
        }
        const refreshedBatch = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(item.batch.id) as { available_qty: number };

        insertItem.run(
          id, item.medicine.id, item.batch.id, item.batch.batch_number, item.quantity,
          item.batch.selling_price, item.batch.purchase_price, item.discountPercent, item.itemDisc,
          item.medicine.gst_percentage, item.taxable, item.cgst, item.sgst, item.igst, item.totalAmount
        );
        insertMove.run(
          item.medicine.id, item.batch.id, -item.quantity, refreshedBatch.available_qty,
          id, `Dispatched on ${invoiceNumber}`, req.authUser!.id
        );
      }

      if (paidAmount > 0) {
        db.prepare(`
          INSERT INTO payments (reference_number, party_type, party_id, sale_id, direction, amount, payment_method, reference_note, created_by)
          VALUES (?, 'CUSTOMER', ?, ?, 'IN', ?, ?, ?, ?)
        `).run(
          `PAY-${Date.now().toString().slice(-7)}-${id}`,
          customerId ?? 1, id, paidAmount,
          parsed.paymentMethod === 'PARTIAL' ? 'CASH' : parsed.paymentMethod,
          parsed.paymentReference || `Invoice ${invoiceNumber}`,
          req.authUser!.id
        );
      }

      if (dueAmount > 0 && customerId) {
        db.prepare("UPDATE customers SET outstanding_balance = outstanding_balance + ?, updated_at = datetime('now') WHERE id = ?")
          .run(dueAmount, customerId);
      }

      writeAuditLog(req, 'CREATE_SALE', 'SALE', id, `Generated invoice ${invoiceNumber} for Rs. ${grandTotal}`);
      return id;
    });

    syncAutomatedNotifications();
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    res.status(201).json(sale);
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.post('/sales/:id/cancel', requireAuth, requirePermission('billing', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const saleId = Number(req.params['id']);
    const parsed = z.object({ reason: z.string().min(3).max(300) }).parse(req.body);

    const cancelled = withTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as any;
      if (!sale) throw new HttpError(404, 'Invoice not found');
      if (sale.status === 'CANCELLED') throw new HttpError(400, 'Invoice is already cancelled');

      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as Array<any>;
      for (const it of items) {
        const restoreQty = it.quantity - it.returned_qty;
        if (restoreQty > 0) {
          db.prepare("UPDATE medicine_batches SET available_qty = available_qty + ?, updated_at = datetime('now') WHERE id = ?")
            .run(restoreQty, it.batch_id);
          const batchAfter = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(it.batch_id) as { available_qty: number };
          db.prepare(`
            INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
            VALUES (?, ?, 'INVOICE_CANCEL_RESTORE', ?, ?, 'SALE', ?, ?, ?)
          `).run(it.medicine_id, it.batch_id, restoreQty, batchAfter.available_qty, saleId, `Cancelled ${sale.invoice_number}: ${parsed.reason}`, req.authUser!.id);
        }
      }

      if (sale.due_amount > 0 && sale.customer_id) {
        db.prepare("UPDATE customers SET outstanding_balance = MAX(0, outstanding_balance - ?), updated_at = datetime('now') WHERE id = ?")
          .run(sale.due_amount, sale.customer_id);
      }

      db.prepare(`
        UPDATE sales
        SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(parsed.reason.trim(), req.authUser!.id, saleId);

      writeAuditLog(req, 'CANCEL_INVOICE', 'SALE', saleId, `Cancelled ${sale.invoice_number}: ${parsed.reason}`);
      return db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    });

    syncAutomatedNotifications();
    res.json(cancelled);
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/returns', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT r.*, m.name AS medicine_name, b.batch_number,
           s.invoice_number, c.full_name AS customer_name, sup.company_name AS supplier_name
    FROM returns r
    JOIN medicines m ON m.id = r.medicine_id
    JOIN medicine_batches b ON b.id = r.batch_id
    LEFT JOIN sales s ON s.id = r.sale_id
    LEFT JOIN customers c ON c.id = r.customer_id
    LEFT JOIN suppliers sup ON sup.id = r.supplier_id
    ORDER BY r.created_at DESC
  `).all();
  res.json(rows);
});

apiRouter.post('/returns', requireAuth, requirePermission('billing', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      saleId: z.coerce.number().int().positive(),
      saleItemId: z.coerce.number().int().positive(),
      quantity: z.coerce.number().int().positive(),
      condition: z.enum(['GOOD', 'DAMAGED', 'EXPIRED']),
      reason: z.string().min(2).max(300),
      refundMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']).default('CASH'),
    });
    const parsed = schema.parse(req.body);

    const ret = withTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(parsed.saleId) as any;
      if (!sale) throw new HttpError(404, 'Invoice not found');
      if (sale.status === 'CANCELLED') throw new HttpError(400, 'Cannot process return for a cancelled invoice');

      const item = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(parsed.saleItemId, parsed.saleId) as any;
      if (!item) throw new HttpError(404, 'Sale line item not found');

      const returnable = item.quantity - item.returned_qty;
      if (parsed.quantity > returnable) {
        throw new HttpError(400, `Only ${returnable} units remain returnable on this line item`);
      }

      const unitTotal = item.total_amount / item.quantity;
      const refundAmount = Number((unitTotal * parsed.quantity).toFixed(2));
      const retNumber = `SRET-${Date.now().toString().slice(-6)}`;
      const restock = parsed.condition === 'GOOD' ? 1 : 0;

      db.prepare("UPDATE sale_items SET returned_qty = returned_qty + ?, updated_at = datetime('now') WHERE id = ?")
        .run(parsed.quantity, item.id);

      const retRes = db.prepare(`
        INSERT INTO returns (return_number, return_type, sale_id, customer_id, medicine_id, batch_id, quantity, refund_amount, condition, restocked, reason, created_by)
        VALUES (?, 'SALES_RETURN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(retNumber, sale.id, sale.customer_id, item.medicine_id, item.batch_id, parsed.quantity, refundAmount, parsed.condition, restock, parsed.reason.trim(), req.authUser!.id);
      const retId = Number(retRes.lastInsertRowid);

      if (restock) {
        db.prepare("UPDATE medicine_batches SET available_qty = available_qty + ?, updated_at = datetime('now') WHERE id = ?")
          .run(parsed.quantity, item.batch_id);
        const bAfter = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(item.batch_id) as { available_qty: number };
        db.prepare(`
          INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
          VALUES (?, ?, 'SALES_RETURN_RESTOCK', ?, ?, 'RETURN', ?, ?, ?)
        `).run(item.medicine_id, item.batch_id, parsed.quantity, bAfter.available_qty, retId, `Sales return (${parsed.condition}): ${parsed.reason}`, req.authUser!.id);
      } else {
        db.prepare("UPDATE medicine_batches SET damaged_qty = damaged_qty + ?, updated_at = datetime('now') WHERE id = ?")
          .run(parsed.quantity, item.batch_id);
      }

      if (refundAmount > 0) {
        db.prepare(`
          INSERT INTO payments (reference_number, party_type, party_id, sale_id, direction, amount, payment_method, reference_note, created_by)
          VALUES (?, 'CUSTOMER', ?, ?, 'OUT', ?, ?, ?, ?)
        `).run(`REF-${Date.now().toString().slice(-7)}`, sale.customer_id ?? 1, sale.id, refundAmount, parsed.refundMethod, `Refund for ${retNumber} (${sale.invoice_number})`, req.authUser!.id);
      }

      writeAuditLog(req, 'SALES_RETURN', 'RETURN', retId, `Processed ${retNumber} for ${sale.invoice_number} (${parsed.quantity} units, ${parsed.condition})`);
      return db.prepare('SELECT * FROM returns WHERE id = ?').get(retId);
    });

    syncAutomatedNotifications();
    res.status(201).json(ret);
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 7. SUPPLIERS & PURCHASES (WITH STOCK RECONCILIATION)
// ============================================================================

apiRouter.get('/suppliers', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT s.*, COUNT(p.id) AS purchase_count, COALESCE(SUM(p.total_amount), 0) AS total_purchased
    FROM suppliers s
    LEFT JOIN purchases p ON p.supplier_id = s.id
    GROUP BY s.id
    ORDER BY s.company_name ASC
  `).all();
  res.json(rows);
});

const supplierSchema = z.object({
  companyName: z.string().min(2).max(160),
  contactPerson: z.string().max(120).optional().default(''),
  phone: z.string().min(6).max(25),
  email: z.string().email().optional().or(z.literal('')),
  gstin: z.string().max(20).optional().default(''),
  address: z.string().max(400).optional().default(''),
});

apiRouter.post('/suppliers', requireAuth, requirePermission('suppliers', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = supplierSchema.parse(req.body);
    const info = db.prepare(`
      INSERT INTO suppliers (company_name, contact_person, phone, email, gstin, address)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(parsed.companyName.trim(), parsed.contactPerson, parsed.phone.trim(), parsed.email || null, parsed.gstin || null, parsed.address);
    writeAuditLog(req, 'CREATE_SUPPLIER', 'SUPPLIER', Number(info.lastInsertRowid), `Added supplier ${parsed.companyName}`);
    res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/suppliers/:id', requireAuth, requirePermission('suppliers', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const parsed = supplierSchema.parse(req.body);
    db.prepare(`
      UPDATE suppliers SET company_name = ?, contact_person = ?, phone = ?, email = ?, gstin = ?, address = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(parsed.companyName.trim(), parsed.contactPerson, parsed.phone.trim(), parsed.email || null, parsed.gstin || null, parsed.address, id);
    res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/suppliers/:id/ledger', requireAuth, (req, res) => {
  const id = Number(req.params['id']);
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier not found' });
    return;
  }
  const purchases = db.prepare('SELECT * FROM purchases WHERE supplier_id = ? ORDER BY purchase_date DESC').all(id);
  const payments = db.prepare("SELECT * FROM payments WHERE party_type = 'SUPPLIER' AND party_id = ? ORDER BY payment_date DESC").all(id);
  res.json({ supplier, purchases, payments });
});

apiRouter.get('/purchases', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT p.*, s.company_name AS supplier_name,
           (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    ORDER BY p.purchase_date DESC, p.id DESC
  `).all();
  res.json(rows);
});

apiRouter.get('/purchases/:id', requireAuth, (req, res) => {
  const id = Number(req.params['id']);
  const purchase = db.prepare(`
    SELECT p.*, s.company_name AS supplier_name, s.gstin AS supplier_gstin, s.phone AS supplier_phone
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.id = ?
  `).get(id);
  if (!purchase) {
    res.status(404).json({ error: 'Purchase not found' });
    return;
  }
  const items = db.prepare(`
    SELECT pi.*, m.name AS medicine_name, m.brand_name
    FROM purchase_items pi
    JOIN medicines m ON m.id = pi.medicine_id
    WHERE pi.purchase_id = ?
  `).all(id);
  res.json({ purchase, items });
});

const purchaseSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  invoiceRef: z.string().max(64).optional().default(''),
  purchaseDate: z.string().min(10),
  discountAmount: z.coerce.number().min(0).default(0),
  paidAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']).default('BANK_TRANSFER'),
  notes: z.string().max(500).optional().default(''),
  items: z.array(z.object({
    medicineId: z.coerce.number().int().positive(),
    batchNumber: z.string().min(1).max(64),
    mfgDate: z.string().min(10),
    expiryDate: z.string().min(10),
    quantity: z.coerce.number().int().positive(),
    freeQuantity: z.coerce.number().int().min(0).default(0),
    purchasePrice: z.coerce.number().min(0),
    sellingPrice: z.coerce.number().min(0),
    mrp: z.coerce.number().min(0),
    gstPercentage: z.coerce.number().min(0).max(28),
  })).min(1),
});

apiRouter.post('/purchases', requireAuth, requirePermission('purchases', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = purchaseSchema.parse(req.body);
    const purchaseId = withTransaction(() => {
      const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM purchases').get() as { m: number }).m) + 1;
      const purNumber = `PUR-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;

      let subtotal = 0;
      let gstTotal = 0;
      const preparedItems = parsed.items.map((it) => {
        const lineBase = Number((it.quantity * it.purchasePrice).toFixed(2));
        const lineGst = Number(((lineBase * it.gstPercentage) / 100).toFixed(2));
        const lineTotal = Number((lineBase + lineGst).toFixed(2));
        subtotal += lineBase;
        gstTotal += lineGst;
        return { ...it, lineGst, lineTotal };
      });

      const totalAmount = Number(Math.max(0, subtotal + gstTotal - parsed.discountAmount).toFixed(2));
      const paid = Math.min(totalAmount, Number(parsed.paidAmount.toFixed(2)));
      const due = Number((totalAmount - paid).toFixed(2));
      const payStatus = due === 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'PENDING');

      const purRes = db.prepare(`
        INSERT INTO purchases (
          purchase_number, supplier_id, invoice_ref, purchase_date, subtotal, gst_amount,
          discount_amount, total_amount, paid_amount, payment_status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        purNumber, parsed.supplierId, parsed.invoiceRef, parsed.purchaseDate,
        Number(subtotal.toFixed(2)), Number(gstTotal.toFixed(2)), parsed.discountAmount,
        totalAmount, paid, payStatus, parsed.notes, req.authUser!.id
      );
      const pid = Number(purRes.lastInsertRowid);

      for (const it of preparedItems) {
        const totalStockAdd = it.quantity + it.freeQuantity;
        const existingBatch = db.prepare('SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ?')
          .get(it.medicineId, it.batchNumber.trim()) as any;

        let batchId: number;
        if (existingBatch) {
          batchId = existingBatch.id;
          db.prepare(`
            UPDATE medicine_batches
            SET available_qty = available_qty + ?, purchase_price = ?, selling_price = ?, mrp = ?,
                mfg_date = ?, expiry_date = ?, status = CASE WHEN ? <= ? THEN 'EXPIRED' ELSE 'ACTIVE' END,
                updated_at = datetime('now')
            WHERE id = ?
          `).run(totalStockAdd, it.purchasePrice, it.sellingPrice, it.mrp, it.mfgDate, it.expiryDate, it.expiryDate, todayIso(), batchId);
        } else {
          const bRes = db.prepare(`
            INSERT INTO medicine_batches (
              medicine_id, batch_number, mfg_date, expiry_date, purchase_price, selling_price, mrp,
              available_qty, opening_qty, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            it.medicineId, it.batchNumber.trim(), it.mfgDate, it.expiryDate,
            it.purchasePrice, it.sellingPrice, it.mrp, totalStockAdd, totalStockAdd,
            it.expiryDate <= todayIso() ? 'EXPIRED' : 'ACTIVE'
          );
          batchId = Number(bRes.lastInsertRowid);
        }

        const batchAfter = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(batchId) as { available_qty: number };

        db.prepare(`
          INSERT INTO purchase_items (
            purchase_id, medicine_id, batch_id, batch_number, mfg_date, expiry_date,
            quantity, free_quantity, purchase_price, selling_price, mrp, gst_percentage, gst_amount, total_amount
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          pid, it.medicineId, batchId, it.batchNumber.trim(), it.mfgDate, it.expiryDate,
          it.quantity, it.freeQuantity, it.purchasePrice, it.sellingPrice, it.mrp,
          it.gstPercentage, it.lineGst, it.lineTotal
        );

        db.prepare(`
          INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
          VALUES (?, ?, 'PURCHASE_IN', ?, ?, 'PURCHASE', ?, ?, ?)
        `).run(it.medicineId, batchId, totalStockAdd, batchAfter.available_qty, pid, `Purchase ${purNumber}`, req.authUser!.id);
      }

      if (paid > 0) {
        db.prepare(`
          INSERT INTO payments (reference_number, party_type, party_id, purchase_id, direction, amount, payment_method, reference_note, created_by)
          VALUES (?, 'SUPPLIER', ?, ?, 'OUT', ?, ?, ?, ?)
        `).run(`PAY-P-${Date.now().toString().slice(-6)}`, parsed.supplierId, pid, paid, parsed.paymentMethod, `Payment for ${purNumber}`, req.authUser!.id);
      }

      if (due > 0) {
        db.prepare("UPDATE suppliers SET outstanding_balance = outstanding_balance + ?, updated_at = datetime('now') WHERE id = ?")
          .run(due, parsed.supplierId);
      }

      writeAuditLog(req, 'CREATE_PURCHASE', 'PURCHASE', pid, `Recorded purchase ${purNumber} for Rs. ${totalAmount}`);
      return pid;
    });

    syncAutomatedNotifications();
    res.status(201).json(db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId));
  } catch (err) {
    handleZodError(res, err);
  }
});

// Edit purchase with stock reconciliation
apiRouter.put('/purchases/:id', requireAuth, requirePermission('purchases', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const pid = Number(req.params['id']);
    const parsed = purchaseSchema.parse(req.body);

    withTransaction(() => {
      const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(pid) as any;
      if (!existing) throw new HttpError(404, 'Purchase record not found');

      // Reverse old item stock additions safely
      const oldItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(pid) as Array<any>;
      for (const oldIt of oldItems) {
        const prevQty = oldIt.quantity + oldIt.free_quantity;
        const batch = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(oldIt.batch_id) as { available_qty: number };
        if (batch.available_qty < prevQty) {
          throw new HttpError(400, `Cannot reconcile batch ${oldIt.batch_number}: ${prevQty - batch.available_qty} units already sold/dispensed`);
        }
        db.prepare("UPDATE medicine_batches SET available_qty = available_qty - ?, updated_at = datetime('now') WHERE id = ?")
          .run(prevQty, oldIt.batch_id);
        db.prepare(`
          INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
          VALUES (?, ?, 'PURCHASE_EDIT_REVERSAL', ?, ?, 'PURCHASE', ?, ?, ?)
        `).run(oldIt.medicine_id, oldIt.batch_id, -prevQty, batch.available_qty - prevQty, pid, `Reconciliation for ${existing.purchase_number}`, req.authUser!.id);
      }

      const oldDue = Number((existing.total_amount - existing.paid_amount).toFixed(2));
      if (oldDue > 0) {
        db.prepare("UPDATE suppliers SET outstanding_balance = MAX(0, outstanding_balance - ?) WHERE id = ?").run(oldDue, existing.supplier_id);
      }

      db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(pid);

      let subtotal = 0, gstTotal = 0;
      const prepared = parsed.items.map((it) => {
        const base = Number((it.quantity * it.purchasePrice).toFixed(2));
        const gst = Number(((base * it.gstPercentage) / 100).toFixed(2));
        subtotal += base;
        gstTotal += gst;
        return { ...it, gst, total: Number((base + gst).toFixed(2)) };
      });
      const totalAmount = Number(Math.max(0, subtotal + gstTotal - parsed.discountAmount).toFixed(2));
      const paid = Math.min(totalAmount, parsed.paidAmount);
      const due = Number((totalAmount - paid).toFixed(2));
      const payStatus = due === 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'PENDING');

      db.prepare(`
        UPDATE purchases SET supplier_id = ?, invoice_ref = ?, purchase_date = ?, subtotal = ?, gst_amount = ?,
          discount_amount = ?, total_amount = ?, paid_amount = ?, payment_status = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(parsed.supplierId, parsed.invoiceRef, parsed.purchaseDate, Number(subtotal.toFixed(2)), Number(gstTotal.toFixed(2)), parsed.discountAmount, totalAmount, paid, payStatus, parsed.notes, pid);

      for (const it of prepared) {
        const totalAdd = it.quantity + it.freeQuantity;
        const exBatch = db.prepare('SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ?').get(it.medicineId, it.batchNumber.trim()) as any;
        let batchId: number;
        if (exBatch) {
          batchId = exBatch.id;
          db.prepare("UPDATE medicine_batches SET available_qty = available_qty + ?, purchase_price = ?, selling_price = ?, mrp = ?, mfg_date = ?, expiry_date = ?, updated_at = datetime('now') WHERE id = ?")
            .run(totalAdd, it.purchasePrice, it.sellingPrice, it.mrp, it.mfgDate, it.expiryDate, batchId);
        } else {
          const bRes = db.prepare(`
            INSERT INTO medicine_batches (medicine_id, batch_number, mfg_date, expiry_date, purchase_price, selling_price, mrp, available_qty, opening_qty, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(it.medicineId, it.batchNumber.trim(), it.mfgDate, it.expiryDate, it.purchasePrice, it.sellingPrice, it.mrp, totalAdd, totalAdd, it.expiryDate <= todayIso() ? 'EXPIRED' : 'ACTIVE');
          batchId = Number(bRes.lastInsertRowid);
        }
        const bAfter = db.prepare('SELECT available_qty FROM medicine_batches WHERE id = ?').get(batchId) as { available_qty: number };
        db.prepare(`
          INSERT INTO purchase_items (purchase_id, medicine_id, batch_id, batch_number, mfg_date, expiry_date, quantity, free_quantity, purchase_price, selling_price, mrp, gst_percentage, gst_amount, total_amount)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(pid, it.medicineId, batchId, it.batchNumber.trim(), it.mfgDate, it.expiryDate, it.quantity, it.freeQuantity, it.purchasePrice, it.sellingPrice, it.mrp, it.gstPercentage, it.gst, it.total);
        db.prepare(`
          INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason, created_by)
          VALUES (?, ?, 'PURCHASE_IN', ?, ?, 'PURCHASE', ?, ?, ?)
        `).run(it.medicineId, batchId, totalAdd, bAfter.available_qty, pid, `Reconciled purchase ${existing.purchase_number}`, req.authUser!.id);
      }
      if (due > 0) {
        db.prepare("UPDATE suppliers SET outstanding_balance = outstanding_balance + ? WHERE id = ?").run(due, parsed.supplierId);
      }
      writeAuditLog(req, 'UPDATE_PURCHASE', 'PURCHASE', pid, `Updated & reconciled purchase ${existing.purchase_number}`);
    });

    syncAutomatedNotifications();
    res.json(db.prepare('SELECT * FROM purchases WHERE id = ?').get(pid));
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 8. CUSTOMERS, PAYMENTS & EXPENSES
// ============================================================================

apiRouter.get('/customers', requireAuth, (req, res) => {
  const search = String(req.query['search'] || '').trim().toLowerCase();
  let sql = `
    SELECT c.*,
           (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status = 'COMPLETED') AS bill_count,
           (SELECT COALESCE(SUM(s.grand_total), 0) FROM sales s WHERE s.customer_id = c.id AND s.status = 'COMPLETED') AS total_spent
    FROM customers c
    WHERE 1=1
  `;
  const params: string[] = [];
  if (search) {
    sql += ' AND (lower(c.full_name) LIKE ? OR lower(c.mobile) LIKE ? OR lower(COALESCE(c.email, \'\')) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY c.id ASC';
  res.json(db.prepare(sql).all(...params));
});

const customerSchema = z.object({
  fullName: z.string().min(2).max(150),
  mobile: z.string().min(8).max(25),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().max(400).optional().default(''),
  gstin: z.string().max(20).optional().default(''),
  whatsappOptIn: z.boolean().default(false),
});

apiRouter.post('/customers', requireAuth, requirePermission('customers', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const parsed = customerSchema.parse(req.body);
    const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM customers').get() as { m: number }).m) + 1;
    const code = `CUST-${String(nextNum).padStart(4, '0')}`;
    const info = db.prepare(`
      INSERT INTO customers (customer_code, full_name, mobile, email, address, gstin, whatsapp_opt_in)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(code, parsed.fullName.trim(), parsed.mobile.trim(), parsed.email || null, parsed.address, parsed.gstin || null, parsed.whatsappOptIn ? 1 : 0);
    writeAuditLog(req, 'CREATE_CUSTOMER', 'CUSTOMER', Number(info.lastInsertRowid), `Registered customer ${parsed.fullName}`);
    res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/customers/:id', requireAuth, requirePermission('customers', 'edit'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const parsed = customerSchema.parse(req.body);
    db.prepare(`
      UPDATE customers SET full_name = ?, mobile = ?, email = ?, address = ?, gstin = ?, whatsapp_opt_in = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(parsed.fullName.trim(), parsed.mobile.trim(), parsed.email || null, parsed.address, parsed.gstin || null, parsed.whatsappOptIn ? 1 : 0, id);
    res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.delete('/customers/:id', requireAuth, requirePermission('customers', 'delete'), (req, res) => {
  const id = Number(req.params['id']);
  const cust = db.prepare('SELECT mobile, outstanding_balance FROM customers WHERE id = ?').get(id) as { mobile: string; outstanding_balance: number } | undefined;
  if (!cust) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  if (cust.mobile === '0000000000') {
    res.status(400).json({ error: 'Default Walk-in Customer cannot be deleted' });
    return;
  }
  const hasSales = (db.prepare('SELECT COUNT(*) AS cnt FROM sales WHERE customer_id = ?').get(id) as { cnt: number }).cnt;
  if (hasSales > 0 || cust.outstanding_balance > 0) {
    res.status(400).json({ error: 'Cannot delete customer with existing invoices or outstanding balance' });
    return;
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  res.json({ ok: true });
});

apiRouter.get('/customers/:id/ledger', requireAuth, (req, res) => {
  const id = Number(req.params['id']);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  const sales = db.prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY sale_date DESC').all(id);
  const payments = db.prepare("SELECT * FROM payments WHERE party_type = 'CUSTOMER' AND party_id = ? ORDER BY payment_date DESC").all(id);
  const prescriptions = db.prepare('SELECT * FROM prescriptions WHERE customer_id = ? ORDER BY issue_date DESC').all(id);
  res.json({ customer, sales, payments, prescriptions });
});

apiRouter.get('/payments', requireAuth, (_req, res) => {
  const payments = db.prepare(`
    SELECT p.*,
           CASE
             WHEN p.party_type = 'CUSTOMER' THEN (SELECT full_name FROM customers WHERE id = p.party_id)
             WHEN p.party_type = 'SUPPLIER' THEN (SELECT company_name FROM suppliers WHERE id = p.party_id)
             ELSE 'Other'
           END AS party_name,
           s.invoice_number, pur.purchase_number
    FROM payments p
    LEFT JOIN sales s ON s.id = p.sale_id
    LEFT JOIN purchases pur ON pur.id = p.purchase_id
    ORDER BY p.payment_date DESC, p.id DESC
    LIMIT 200
  `).all();

  const pendingSales = db.prepare(`
    SELECT s.id, s.invoice_number, s.sale_date, s.grand_total, s.paid_amount, s.due_amount,
           c.id AS customer_id, c.full_name AS customer_name, c.mobile AS customer_mobile
    FROM sales s
    JOIN customers c ON c.id = s.customer_id
    WHERE s.status = 'COMPLETED' AND s.due_amount > 0
    ORDER BY s.sale_date ASC
  `).all();

  const pendingPurchases = db.prepare(`
    SELECT p.id, p.purchase_number, p.purchase_date, p.total_amount, p.paid_amount,
           ROUND(p.total_amount - p.paid_amount, 2) AS due_amount,
           s.id AS supplier_id, s.company_name AS supplier_name
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.total_amount > p.paid_amount
    ORDER BY p.purchase_date ASC
  `).all();

  res.json({ payments, pendingSales, pendingPurchases });
});

apiRouter.post('/payments', requireAuth, requirePermission('payments', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      partyType: z.enum(['CUSTOMER', 'SUPPLIER']),
      partyId: z.coerce.number().int().positive(),
      saleId: z.coerce.number().int().positive().nullable().optional(),
      purchaseId: z.coerce.number().int().positive().nullable().optional(),
      amount: z.coerce.number().positive(),
      paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
      referenceNote: z.string().max(250).optional().default(''),
    });
    const parsed = schema.parse(req.body);

    const payment = withTransaction(() => {
      const refNum = `PAY-${Date.now().toString().slice(-7)}`;
      const direction = parsed.partyType === 'CUSTOMER' ? 'IN' : 'OUT';

      if (parsed.partyType === 'CUSTOMER') {
        if (parsed.saleId) {
          const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(parsed.saleId) as any;
          if (!sale) throw new HttpError(404, 'Invoice not found');
          if (parsed.amount > sale.due_amount + 0.01) throw new HttpError(400, `Amount exceeds pending invoice due of Rs. ${sale.due_amount}`);
          const newPaid = Number((sale.paid_amount + parsed.amount).toFixed(2));
          const newDue = Number(Math.max(0, sale.grand_total - newPaid).toFixed(2));
          db.prepare("UPDATE sales SET paid_amount = ?, due_amount = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?")
            .run(newPaid, newDue, newDue === 0 ? 'PAID' : 'PARTIAL', sale.id);
        }
        db.prepare("UPDATE customers SET outstanding_balance = MAX(0, outstanding_balance - ?), updated_at = datetime('now') WHERE id = ?")
          .run(parsed.amount, parsed.partyId);
      } else {
        if (parsed.purchaseId) {
          const pur = db.prepare('SELECT * FROM purchases WHERE id = ?').get(parsed.purchaseId) as any;
          if (!pur) throw new HttpError(404, 'Purchase invoice not found');
          const due = pur.total_amount - pur.paid_amount;
          if (parsed.amount > due + 0.01) throw new HttpError(400, `Amount exceeds pending supplier balance of Rs. ${due.toFixed(2)}`);
          const newPaid = Number((pur.paid_amount + parsed.amount).toFixed(2));
          const newStatus = newPaid >= pur.total_amount - 0.01 ? 'PAID' : 'PARTIAL';
          db.prepare("UPDATE purchases SET paid_amount = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?")
            .run(newPaid, newStatus, pur.id);
        }
        db.prepare("UPDATE suppliers SET outstanding_balance = MAX(0, outstanding_balance - ?), updated_at = datetime('now') WHERE id = ?")
          .run(parsed.amount, parsed.partyId);
      }

      const info = db.prepare(`
        INSERT INTO payments (reference_number, party_type, party_id, sale_id, purchase_id, direction, amount, payment_method, reference_note, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(refNum, parsed.partyType, parsed.partyId, parsed.saleId || null, parsed.purchaseId || null, direction, parsed.amount, parsed.paymentMethod, parsed.referenceNote, req.authUser!.id);

      writeAuditLog(req, 'RECORD_PAYMENT', 'PAYMENT', Number(info.lastInsertRowid), `Recorded ${direction} payment ${refNum} for Rs. ${parsed.amount}`);
      return db.prepare('SELECT * FROM payments WHERE id = ?').get(info.lastInsertRowid);
    });

    syncAutomatedNotifications();
    res.status(201).json(payment);
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/expenses', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC').all());
});

apiRouter.post('/expenses', requireAuth, requirePermission('payments', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(2).max(160),
      category: z.string().min(2).max(80),
      amount: z.coerce.number().min(0),
      expenseDate: z.string().min(10),
      paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
      notes: z.string().max(400).optional().default(''),
    });
    const parsed = schema.parse(req.body);
    const info = db.prepare(`
      INSERT INTO expenses (title, category, amount, expense_date, payment_method, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(parsed.title.trim(), parsed.category.trim(), parsed.amount, parsed.expenseDate, parsed.paymentMethod, parsed.notes, req.authUser!.id);
    res.status(201).json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 9. PRESCRIPTION MANAGEMENT
// ============================================================================

apiRouter.get('/prescriptions', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT p.*, c.full_name AS customer_name, c.mobile AS customer_mobile,
           u.full_name AS verified_by_name
    FROM prescriptions p
    JOIN customers c ON c.id = p.customer_id
    LEFT JOIN users u ON u.id = p.verified_by
    ORDER BY p.created_at DESC, p.id DESC
  `).all();
  res.json(rows);
});

const allowedRxMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

apiRouter.post('/prescriptions', requireAuth, requirePermission('prescriptions', 'create'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      customerId: z.coerce.number().int().positive(),
      doctorName: z.string().min(2).max(120),
      hospitalName: z.string().max(160).optional().default(''),
      issueDate: z.string().min(10),
      fileName: z.string().max(255).optional().default(''),
      fileMime: z.string().max(100).optional().default(''),
      fileData: z.string().max(3_000_000).optional().default(''),
      notes: z.string().max(600).optional().default(''),
    });
    const parsed = schema.parse(req.body);
    if (parsed.fileData && parsed.fileMime && !allowedRxMimes.has(parsed.fileMime)) {
      res.status(400).json({ error: 'Only PNG, JPEG, WEBP, or PDF prescriptions are permitted' });
      return;
    }

    const nextNum = ((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM prescriptions').get() as { m: number }).m) + 1;
    const rxNum = `RX-${new Date().getFullYear()}-${String(nextNum).padStart(3, '0')}`;

    const info = db.prepare(`
      INSERT INTO prescriptions (prescription_number, customer_id, doctor_name, hospital_name, issue_date, file_name, file_mime, file_data, notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `).run(rxNum, parsed.customerId, parsed.doctorName.trim(), parsed.hospitalName, parsed.issueDate, parsed.fileName || null, parsed.fileMime || null, parsed.fileData || null, parsed.notes);

    writeAuditLog(req, 'UPLOAD_PRESCRIPTION', 'PRESCRIPTION', Number(info.lastInsertRowid), `Uploaded prescription ${rxNum} by ${parsed.doctorName}`);
    res.status(201).json(db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/prescriptions/:id/verify', requireAuth, requireRoles(['ADMIN', 'PHARMACIST']), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const schema = z.object({
      status: z.enum(['VERIFIED', 'REJECTED']),
      notes: z.string().max(600).optional(),
    });
    const parsed = schema.parse(req.body);
    db.prepare(`
      UPDATE prescriptions
      SET status = ?, verified_by = ?, verified_at = datetime('now'),
          notes = COALESCE(?, notes), updated_at = datetime('now')
      WHERE id = ?
    `).run(parsed.status, req.authUser!.id, parsed.notes ?? null, id);

    writeAuditLog(req, 'VERIFY_PRESCRIPTION', 'PRESCRIPTION', id, `Marked prescription #${id} as ${parsed.status}`);
    res.json(db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(id));
  } catch (err) {
    handleZodError(res, err);
  }
});

// ============================================================================
// 10. REPORTS, WHATSAPP, NOTIFICATIONS, AUDIT LOGS, USERS, SETTINGS, BACKUP
// ============================================================================

apiRouter.get('/reports', requireAuth, requirePermission('reports', 'view'), (req, res) => {
  const from = String(req.query['from'] || addDaysIso(-30));
  const to = String(req.query['to'] || todayIso());
  const data = buildReportData(from, to);
  res.json(data);
});

apiRouter.get('/notifications', requireAuth, (_req, res) => {
  const list = db.prepare('SELECT * FROM notifications ORDER BY is_read ASC, created_at DESC, id DESC LIMIT 100').all();
  const unread = (db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0').get() as { cnt: number }).cnt;
  res.json({ notifications: list, unreadCount: unread });
});

apiRouter.post('/notifications/mark-read', requireAuth, (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  if (id) {
    db.prepare("UPDATE notifications SET is_read = 1, updated_at = datetime('now') WHERE id = ?").run(id);
  } else {
    db.prepare("UPDATE notifications SET is_read = 1, updated_at = datetime('now')").run();
  }
  res.json({ ok: true });
});

apiRouter.post('/notifications/refresh', requireAuth, (_req, res) => {
  syncAutomatedNotifications();
  const list = db.prepare('SELECT * FROM notifications ORDER BY is_read ASC, created_at DESC, id DESC LIMIT 100').all();
  res.json({ notifications: list });
});

apiRouter.get('/audit-logs', requireAuth, requireRoles(['ADMIN']), (_req, res) => {
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 200').all();
  res.json(rows);
});

apiRouter.get('/users', requireAuth, requireRoles(['ADMIN']), (_req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.phone, u.role_id, u.is_active, u.last_login_at, u.created_at,
           r.name AS role_name
    FROM users u
    JOIN roles r ON r.id = u.role_id
    ORDER BY u.id ASC
  `).all();
  res.json(users);
});

apiRouter.post('/users', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      email: z.string().email(),
      phone: z.string().max(25).optional().default(''),
      roleId: z.coerce.number().int().positive(),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.parse(req.body);
    const hash = hashPassword(parsed.password);
    const info = db.prepare(`
      INSERT INTO users (full_name, email, phone, password_hash, role_id, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(parsed.fullName.trim(), parsed.email.trim().toLowerCase(), parsed.phone || null, hash, parsed.roleId);
    writeAuditLog(req, 'CREATE_USER', 'USER', Number(info.lastInsertRowid), `Created staff account ${parsed.email}`);
    res.status(201).json(db.prepare('SELECT id, full_name, email, phone, role_id, is_active, created_at FROM users WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.put('/users/:id', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().max(25).optional().default(''),
      roleId: z.coerce.number().int().positive(),
      isActive: z.boolean(),
      password: z.string().min(8).max(128).optional().or(z.literal('')),
    });
    const parsed = schema.parse(req.body);
    if (id === req.authUser!.id && !parsed.isActive) {
      res.status(400).json({ error: 'You cannot deactivate your own active administrator account' });
      return;
    }
    if (parsed.password) {
      const hash = hashPassword(parsed.password);
      db.prepare("UPDATE users SET full_name = ?, phone = ?, role_id = ?, is_active = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?")
        .run(parsed.fullName.trim(), parsed.phone || null, parsed.roleId, parsed.isActive ? 1 : 0, hash, id);
    } else {
      db.prepare("UPDATE users SET full_name = ?, phone = ?, role_id = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?")
        .run(parsed.fullName.trim(), parsed.phone || null, parsed.roleId, parsed.isActive ? 1 : 0, id);
    }
    writeAuditLog(req, 'UPDATE_USER', 'USER', id, `Updated user #${id}`);
    res.json({ ok: true });
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/roles', requireAuth, requireRoles(['ADMIN']), (_req, res) => {
  const roles = db.prepare('SELECT * FROM roles ORDER BY id ASC').all() as Array<any>;
  const permStmt = db.prepare('SELECT * FROM permissions WHERE role_id = ? ORDER BY module ASC');
  res.json(roles.map((r) => ({ ...r, permissions: permStmt.all(r.id) })));
});

apiRouter.put('/roles/:id/permissions', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  try {
    const roleId = Number(req.params['id']);
    const schema = z.object({
      permissions: z.array(z.object({
        module: z.string(),
        can_view: z.boolean(),
        can_create: z.boolean(),
        can_edit: z.boolean(),
        can_delete: z.boolean(),
      })),
    });
    const parsed = schema.parse(req.body);
    withTransaction(() => {
      const upd = db.prepare(`
        UPDATE permissions
        SET can_view = ?, can_create = ?, can_edit = ?, can_delete = ?, updated_at = datetime('now')
        WHERE role_id = ? AND module = ?
      `);
      for (const p of parsed.permissions) {
        upd.run(p.can_view ? 1 : 0, p.can_create ? 1 : 0, p.can_edit ? 1 : 0, p.can_delete ? 1 : 0, roleId, p.module);
      }
      writeAuditLog(req, 'UPDATE_PERMISSIONS', 'ROLE', roleId, `Updated permissions matrix for role #${roleId}`);
    });
    res.json({ ok: true });
  } catch (err) {
    handleZodError(res, err);
  }
});

apiRouter.get('/settings', requireAuth, (_req, res) => {
  const settings = db.prepare('SELECT * FROM store_settings LIMIT 1').get() as any;
  const whatsappEnvConfigured = Boolean(process.env['WHATSAPP_API_TOKEN'] && process.env['WHATSAPP_PHONE_NUMBER_ID']);
  res.json({ ...settings, whatsappEnvConfigured });
});

apiRouter.put('/settings', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      storeName: z.string().min(2).max(160),
      logoData: z.string().max(1_000_000).nullable().optional(),
      address: z.string().min(4).max(400),
      phone: z.string().min(6).max(30),
      email: z.string().email().optional().or(z.literal('')),
      gstin: z.string().max(20).optional().default(''),
      drugLicenseNo: z.string().max(80).optional().default(''),
      stateCode: z.string().max(10).default('27'),
      invoicePrefix: z.string().min(1).max(15).default('INV'),
      thermalWidth: z.enum(['58mm', '80mm']).default('80mm'),
      defaultGst: z.coerce.number().min(0).max(28).default(12),
      whatsappProvider: z.string().max(40).default('META_CLOUD_API'),
      whatsappApiUrl: z.string().max(300).optional().default(''),
      whatsappPhoneId: z.string().max(80).optional().default(''),
      whatsappTemplateInvoice: z.string().max(500).optional().default(''),
      whatsappTemplateReminder: z.string().max(500).optional().default(''),
      whatsappTemplateSummary: z.string().max(500).optional().default(''),
      lowStockAlertEnabled: z.boolean().default(true),
      expiryAlertDays: z.coerce.number().int().min(15).max(365).default(90),
    });
    const p = schema.parse(req.body);
    db.prepare(`
      UPDATE store_settings SET
        store_name = ?, logo_data = COALESCE(?, logo_data), address = ?, phone = ?, email = ?,
        gstin = ?, drug_license_no = ?, state_code = ?, invoice_prefix = ?, thermal_width = ?,
        default_gst = ?, whatsapp_provider = ?, whatsapp_api_url = ?, whatsapp_phone_id = ?,
        whatsapp_template_invoice = ?, whatsapp_template_reminder = ?, whatsapp_template_summary = ?,
        low_stock_alert_enabled = ?, expiry_alert_days = ?, updated_at = datetime('now')
      WHERE id = (SELECT id FROM store_settings LIMIT 1)
    `).run(
      p.storeName, p.logoData ?? null, p.address, p.phone, p.email || null,
      p.gstin, p.drugLicenseNo, p.stateCode, p.invoicePrefix, p.thermalWidth,
      p.defaultGst, p.whatsappProvider, p.whatsappApiUrl, p.whatsappPhoneId,
      p.whatsappTemplateInvoice, p.whatsappTemplateReminder, p.whatsappTemplateSummary,
      p.lowStockAlertEnabled ? 1 : 0, p.expiryAlertDays
    );
    writeAuditLog(req, 'UPDATE_SETTINGS', 'SETTINGS', 1, 'Updated store configuration & compliance settings');
    res.json(db.prepare('SELECT * FROM store_settings LIMIT 1').get());
  } catch (err) {
    handleZodError(res, err);
  }
});

// WhatsApp Business Platform integration + safe fallback click-to-chat
apiRouter.post('/whatsapp/send', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      customerId: z.coerce.number().int().positive().optional(),
      phone: z.string().min(8).max(25),
      message: z.string().min(2).max(2000),
      messageType: z.enum(['INVOICE', 'PAYMENT_CONFIRM', 'REMINDER', 'ORDER', 'PROMO', 'DAILY_SUMMARY']),
    });
    const parsed = schema.parse(req.body);

    if (parsed.messageType === 'PROMO' && parsed.customerId) {
      const cust = db.prepare('SELECT whatsapp_opt_in FROM customers WHERE id = ?').get(parsed.customerId) as { whatsapp_opt_in: number } | undefined;
      if (!cust || !cust.whatsapp_opt_in) {
        res.status(400).json({ error: 'Promotional messages require explicit customer WhatsApp consent (opt-in)' });
        return;
      }
    }

    const cleanPhone = parsed.phone.replace(/[^\d]/g, '');
    const waToken = process.env['WHATSAPP_API_TOKEN']?.trim();
    const waPhoneId = process.env['WHATSAPP_PHONE_NUMBER_ID']?.trim();

    if (waToken && waPhoneId) {
      const apiResp = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanPhone,
          type: 'text',
          text: { body: parsed.message },
        }),
      });
      const body = await apiResp.json().catch(() => ({}));
      if (!apiResp.ok) {
        res.status(502).json({
          mode: 'API_ERROR',
          error: 'WhatsApp API call failed',
          details: body,
          fallbackUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(parsed.message)}`,
        });
        return;
      }
      writeAuditLog(req, 'WHATSAPP_API_SENT', 'WHATSAPP', parsed.customerId || null, `Sent ${parsed.messageType} via WhatsApp Cloud API to ${cleanPhone}`);
      res.json({ mode: 'CLOUD_API', status: 'SENT', response: body });
      return;
    }

    writeAuditLog(req, 'WHATSAPP_FALLBACK', 'WHATSAPP', parsed.customerId || null, `Generated WhatsApp click-to-chat (${parsed.messageType}) for ${cleanPhone}`);
    res.json({
      mode: 'CLICK_TO_CHAT_FALLBACK',
      status: 'READY',
      fallbackUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(parsed.message)}`,
      messagePreview: parsed.message,
    });
  } catch (err) {
    handleZodError(res, err);
  }
});

// Database Backup & Restore
apiRouter.get('/backup/export', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  const tables = [
    'categories', 'manufacturers', 'medicines', 'medicine_batches', 'suppliers',
    'purchases', 'purchase_items', 'customers', 'prescriptions', 'sales', 'sale_items',
    'payments', 'expenses', 'stock_movements', 'returns', 'store_settings',
  ];
  const snapshot: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    exportedBy: req.authUser!.email,
    tables: {},
  };
  for (const t of tables) {
    (snapshot['tables'] as Record<string, unknown>)[t] = db.prepare(`SELECT * FROM ${t}`).all();
  }
  writeAuditLog(req, 'DATABASE_BACKUP', 'SYSTEM', null, 'Exported full pharmacy database JSON backup');
  res.json(snapshot);
});

apiRouter.post('/backup/restore', requireAuth, requireRoles(['ADMIN']), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      tables: z.object({
        store_settings: z.array(z.record(z.string(), z.any())).optional(),
        categories: z.array(z.record(z.string(), z.any())).optional(),
      }),
    });
    const parsed = schema.parse(req.body);
    withTransaction(() => {
      if (parsed.tables.store_settings && parsed.tables.store_settings.length > 0) {
        const s = parsed.tables.store_settings[0]!;
        db.prepare(`
          UPDATE store_settings SET store_name = ?, address = ?, phone = ?, gstin = ?, drug_license_no = ?, updated_at = datetime('now')
          WHERE id = (SELECT id FROM store_settings LIMIT 1)
        `).run(String(s['store_name'] || 'MedLedger Care Pharmacy'), String(s['address'] || ''), String(s['phone'] || ''), String(s['gstin'] || ''), String(s['drug_license_no'] || ''));
      }
      if (parsed.tables.categories) {
        for (const c of parsed.tables.categories) {
          db.prepare('INSERT OR IGNORE INTO categories (name, description) VALUES (?, ?)').run(String(c['name']), String(c['description'] || ''));
        }
      }
      writeAuditLog(req, 'DATABASE_RESTORE', 'SYSTEM', null, 'Restored store settings and catalog metadata from backup snapshot');
    });
    res.json({ ok: true, message: 'Backup settings and categories verified & restored.' });
  } catch (err) {
    handleZodError(res, err);
  }
});
