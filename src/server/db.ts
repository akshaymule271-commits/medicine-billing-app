import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.env['SQLITE_DB_PATH'] || './data/pharmacy.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

export function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      module TEXT NOT NULL,
      can_view INTEGER NOT NULL DEFAULT 0,
      can_create INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0,
      can_delete INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(role_id, module)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS manufacturers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      contact_info TEXT,
      country TEXT DEFAULT 'India',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      generic_name TEXT NOT NULL,
      composition TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
      gst_percentage REAL NOT NULL DEFAULT 12,
      hsn_code TEXT NOT NULL DEFAULT '30049099',
      min_stock_qty INTEGER NOT NULL DEFAULT 10,
      barcode TEXT NOT NULL UNIQUE,
      prescription_required INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS medicine_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
      batch_number TEXT NOT NULL,
      mfg_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      purchase_price REAL NOT NULL CHECK (purchase_price >= 0),
      selling_price REAL NOT NULL CHECK (selling_price >= 0),
      mrp REAL NOT NULL CHECK (mrp >= 0),
      available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
      opening_qty INTEGER NOT NULL DEFAULT 0 CHECK (opening_qty >= 0),
      damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(medicine_id, batch_number)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      contact_person TEXT,
      phone TEXT NOT NULL,
      email TEXT,
      gstin TEXT UNIQUE,
      address TEXT,
      outstanding_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_number TEXT NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      invoice_ref TEXT,
      purchase_date TEXT NOT NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      gst_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'PENDING',
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      batch_number TEXT NOT NULL,
      mfg_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      free_quantity INTEGER NOT NULL DEFAULT 0 CHECK (free_quantity >= 0),
      purchase_price REAL NOT NULL,
      selling_price REAL NOT NULL,
      mrp REAL NOT NULL,
      gst_percentage REAL NOT NULL,
      gst_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL UNIQUE,
      email TEXT,
      address TEXT,
      gstin TEXT,
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 0,
      outstanding_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prescription_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      doctor_name TEXT NOT NULL,
      hospital_name TEXT,
      issue_date TEXT NOT NULL,
      file_name TEXT,
      file_mime TEXT,
      file_data TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id),
      prescription_id INTEGER REFERENCES prescriptions(id),
      sale_date TEXT NOT NULL DEFAULT (datetime('now')),
      subtotal REAL NOT NULL DEFAULT 0,
      item_discount_total REAL NOT NULL DEFAULT 0,
      bill_discount_amount REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      total_gst REAL NOT NULL DEFAULT 0,
      round_off REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      due_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'CASH',
      payment_status TEXT NOT NULL DEFAULT 'PAID',
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      is_interstate INTEGER NOT NULL DEFAULT 0,
      cancel_reason TEXT,
      cancelled_by INTEGER REFERENCES users(id),
      cancelled_at TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL,
      purchase_price REAL NOT NULL,
      discount_percent REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_percentage REAL NOT NULL,
      taxable_amount REAL NOT NULL,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      returned_qty INTEGER NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_number TEXT NOT NULL UNIQUE,
      party_type TEXT NOT NULL,
      party_id INTEGER NOT NULL,
      sale_id INTEGER REFERENCES sales(id),
      purchase_id INTEGER REFERENCES purchases(id),
      direction TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL,
      payment_date TEXT NOT NULL DEFAULT (datetime('now')),
      reference_note TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      movement_type TEXT NOT NULL,
      quantity_change INTEGER NOT NULL,
      balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
      reference_type TEXT,
      reference_id INTEGER,
      reason TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_number TEXT NOT NULL UNIQUE,
      return_type TEXT NOT NULL,
      sale_id INTEGER REFERENCES sales(id),
      purchase_id INTEGER REFERENCES purchases(id),
      customer_id INTEGER REFERENCES customers(id),
      supplier_id INTEGER REFERENCES suppliers(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      refund_amount REAL NOT NULL DEFAULT 0,
      condition TEXT NOT NULL DEFAULT 'GOOD',
      restocked INTEGER NOT NULL DEFAULT 0,
      reason TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'INFO',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      user_name TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_name TEXT NOT NULL,
      logo_data TEXT,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      gstin TEXT,
      drug_license_no TEXT,
      state_code TEXT DEFAULT '27',
      invoice_prefix TEXT DEFAULT 'INV',
      thermal_width TEXT DEFAULT '80mm',
      default_gst REAL DEFAULT 12,
      whatsapp_provider TEXT DEFAULT 'META_CLOUD_API',
      whatsapp_api_url TEXT,
      whatsapp_phone_id TEXT,
      whatsapp_token_configured INTEGER NOT NULL DEFAULT 0,
      whatsapp_template_invoice TEXT,
      whatsapp_template_reminder TEXT,
      whatsapp_template_summary TEXT,
      low_stock_alert_enabled INTEGER NOT NULL DEFAULT 1,
      expiry_alert_days INTEGER NOT NULL DEFAULT 90,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_medicines_barcode ON medicines(barcode);
    CREATE INDEX IF NOT EXISTS idx_batches_medicine_expiry ON medicine_batches(medicine_id, expiry_date);
    CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
    CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_medicine ON stock_movements(medicine_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
  `);

  seedInitialData();
}

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function isoDateTimeOffset(daysOffset: number, hour = 11): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hour, 25, 0, 0);
  return d.toISOString();
}

function seedInitialData(): void {
  const roleCount = db.prepare('SELECT COUNT(*) AS cnt FROM roles').get() as { cnt: number };
  if (roleCount.cnt === 0) {
    const insertRole = db.prepare('INSERT INTO roles (name, description) VALUES (?, ?)');
    insertRole.run('ADMIN', 'Complete system access across billing, inventory, procurement, reports, users, and settings');
    insertRole.run('PHARMACIST', 'Manage medicines, inventory, billing, and prescription verification');
    insertRole.run('BILLING_STAFF', 'Generate bills, manage customers, process payments, and view invoices');
    insertRole.run('STOCK_MANAGER', 'Manage inventory, purchases, suppliers, and expiry tracking');

    const roles = db.prepare('SELECT id, name FROM roles').all() as Array<{ id: number; name: string }>;
    const modules = [
      'dashboard', 'medicines', 'billing', 'inventory', 'purchases',
      'customers', 'suppliers', 'payments', 'expiry', 'barcodes',
      'prescriptions', 'reports', 'whatsapp', 'notifications', 'users', 'settings',
    ];
    const insertPerm = db.prepare(
      'INSERT INTO permissions (role_id, module, can_view, can_create, can_edit, can_delete) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const r of roles) {
      for (const m of modules) {
        let v = 0, c = 0, e = 0, del = 0;
        if (r.name === 'ADMIN') {
          v = c = e = del = 1;
        } else if (r.name === 'PHARMACIST') {
          if (['dashboard', 'medicines', 'billing', 'inventory', 'prescriptions', 'expiry', 'barcodes', 'notifications', 'customers'].includes(m)) {
            v = 1;
            c = ['medicines', 'billing', 'prescriptions', 'customers'].includes(m) ? 1 : 0;
            e = ['medicines', 'prescriptions', 'inventory'].includes(m) ? 1 : 0;
          }
        } else if (r.name === 'BILLING_STAFF') {
          if (['dashboard', 'billing', 'customers', 'payments', 'barcodes', 'prescriptions', 'notifications', 'whatsapp'].includes(m)) {
            v = 1;
            c = ['billing', 'customers', 'payments', 'prescriptions'].includes(m) ? 1 : 0;
            e = ['customers'].includes(m) ? 1 : 0;
          }
        } else if (r.name === 'STOCK_MANAGER') {
          if (['dashboard', 'medicines', 'inventory', 'purchases', 'suppliers', 'expiry', 'barcodes', 'notifications', 'reports'].includes(m)) {
            v = 1;
            c = ['medicines', 'inventory', 'purchases', 'suppliers'].includes(m) ? 1 : 0;
            e = ['medicines', 'inventory', 'purchases', 'suppliers', 'expiry'].includes(m) ? 1 : 0;
          }
        }
        insertPerm.run(r.id, m, v, c, e, del);
      }
    }
  }

  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM store_settings').get() as { cnt: number };
  if (settingsCount.cnt === 0) {
    db.prepare(`
      INSERT INTO store_settings (
        store_name, address, phone, email, gstin, drug_license_no, state_code,
        invoice_prefix, thermal_width, default_gst, whatsapp_provider,
        whatsapp_template_invoice, whatsapp_template_reminder, whatsapp_template_summary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'MedLedger Care Pharmacy',
      '42 Wellness Arcade, MG Road, Pune, Maharashtra 411001',
      '+91 98201 44510',
      'care@medledgerpharmacy.in',
      '27AABCM4829K1Z5',
      'MH-PZ4-2024-482910 / 20B-21B',
      '27',
      'INV',
      '80mm',
      12,
      'META_CLOUD_API',
      'Hello {{customer_name}}, thank you for visiting {{store_name}}. Invoice {{invoice_number}} for Rs. {{amount}} is ready.',
      'Dear {{customer_name}}, friendly reminder for pending balance Rs. {{due_amount}} against Invoice {{invoice_number}} at {{store_name}}.',
      'Daily Summary ({{date}}): Sales Rs. {{sales}}, Bills {{bill_count}}, Pending Dues Rs. {{dues}}.'
    );
  }

  const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get() as { cnt: number };
  if (catCount.cnt > 0) return;

  withTransaction(() => {
    const insertCat = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
    const categories = [
      ['Tablets & Capsules', 'Oral solid dosage forms'],
      ['Antibiotics', 'Prescription antibacterial agents'],
      ['Cardiac & Diabetic', 'Chronic care cardiovascular and glycemic therapies'],
      ['Gastro & Acid Care', 'PPIs, antacids, and digestive care'],
      ['Syrups & Suspensions', 'Pediatric and liquid formulations'],
      ['Injections & Insulin', 'Cold-chain injectables and sterile vials'],
      ['Dermatology & Topical', 'Creams, ointments, and topical pain relief'],
      ['OTC & Wellness', 'Supplements, hydration, and everyday care'],
    ];
    for (const [name, desc] of categories) insertCat.run(name, desc);

    const insertMfg = db.prepare('INSERT INTO manufacturers (name, contact_info, country) VALUES (?, ?, ?)');
    const manufacturers = [
      ['Sun Pharmaceutical Industries', 'mumbai@sunpharma.example', 'India'],
      ['Cipla Ltd.', 'support@cipla.example', 'India'],
      ['GSK Pharmaceuticals', 'india@gsk.example', 'India'],
      ['Micro Labs Ltd.', 'info@microlabs.example', 'India'],
      ['Alkem Laboratories', 'care@alkem.example', 'India'],
      ['Sanofi Healthcare', 'care@sanofi.example', 'India'],
    ];
    for (const [name, contact, country] of manufacturers) insertMfg.run(name, contact, country);

    const insertMed = db.prepare(`
      INSERT INTO medicines (
        medicine_code, name, brand_name, generic_name, composition,
        category_id, manufacturer_id, gst_percentage, hsn_code, min_stock_qty,
        barcode, prescription_required, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const meds = [
      ['MED-1001', 'Dolo 650 Tablet (15s)', 'Dolo', 'Paracetamol', 'Paracetamol IP 650mg', 1, 4, 12, '30049099', 40, '8901234500011', 0, 'Antipyretic and analgesic strip of 15 tablets'],
      ['MED-1002', 'Augmentin 625 Duo Tablet (10s)', 'Augmentin', 'Amoxycillin + Clavulanic Acid', 'Amoxycillin 500mg + Clavulanic Acid 125mg', 2, 3, 12, '30041020', 25, '8901234500028', 1, 'Broad-spectrum Schedule H antibiotic'],
      ['MED-1003', 'Pan-D Capsule PR (15s)', 'Pan-D', 'Pantoprazole + Domperidone', 'Pantoprazole 40mg + Domperidone 30mg SR', 4, 5, 12, '30049099', 30, '8901234500035', 0, 'Gastroesophageal reflux and acidity relief'],
      ['MED-1004', 'Azithral 500 Tablet (5s)', 'Azithral', 'Azithromycin', 'Azithromycin IP 500mg', 2, 1, 12, '30042019', 20, '8901234500042', 1, 'Macrolide antibiotic course of 5 tablets'],
      ['MED-1005', 'Atorva 20mg Tablet (15s)', 'Atorva', 'Atorvastatin', 'Atorvastatin IP 20mg', 3, 1, 12, '30049099', 25, '8901234500059', 1, 'Lipid-lowering statin therapy'],
      ['MED-1006', 'Glycomet-GP 2 Tablet (15s)', 'Glycomet-GP', 'Glimepiride + Metformin', 'Glimepiride 2mg + Metformin 500mg SR', 3, 1, 5, '30049099', 30, '8901234500066', 1, 'Oral hypoglycemic combination for Type 2 diabetes'],
      ['MED-1007', 'Lantus SoloStar Pen 100IU/ml', 'Lantus', 'Insulin Glargine', 'Insulin Glargine rDNA 100 IU/ml 3ml', 6, 6, 5, '30043110', 12, '8901234500073', 1, 'Cold-chain long-acting basal insulin pen (2-8C)'],
      ['MED-1008', 'Shelcal 500 Tablet (15s)', 'Shelcal', 'Calcium + Vitamin D3', 'Elemental Calcium 500mg + Vit D3 250 IU', 8, 2, 12, '30045020', 25, '8901234500080', 0, 'Bone health calcium and cholecalciferol supplement'],
      ['MED-1009', 'Ascoril LS Syrup 100ml', 'Ascoril LS', 'Levosalbutamol + Ambroxol + Guaiphenesin', 'Levosalbutamol 1mg + Ambroxol 30mg + Guaiphenesin 50mg / 5ml', 5, 2, 12, '30049099', 18, '8901234500097', 1, 'Mucolytic bronchodilator cough syrup'],
      ['MED-1010', 'Volini Pain Relief Gel 75g', 'Volini', 'Diclofenac Diethylamine', 'Diclofenac 1.16% + Linseed Oil + Methyl Salicylate', 7, 1, 12, '30049099', 15, '8901234500103', 0, 'Topical musculoskeletal analgesic gel'],
      ['MED-1011', 'Betadine 10% Ointment 20g', 'Betadine', 'Povidone-Iodine', 'Povidone-Iodine IP 10% w/w', 7, 4, 12, '30049099', 15, '8901234500110', 0, 'Broad-spectrum topical antiseptic ointment'],
      ['MED-1012', 'Electral ORS Sachet 21.8g', 'Electral', 'Oral Rehydration Salts', 'Sodium Chloride + Potassium Chloride + Sodium Citrate + Dextrose', 8, 5, 5, '30049099', 50, '8901234500127', 0, 'WHO-formula oral rehydration electrolyte powder'],
    ];
    for (const m of meds) insertMed.run(...m);

    const insertBatch = db.prepare(`
      INSERT INTO medicine_batches (
        medicine_id, batch_number, mfg_date, expiry_date,
        purchase_price, selling_price, mrp, available_qty, opening_qty, damaged_qty, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const batches: Array<[number, string, string, string, number, number, number, number, number, number, string]> = [
      // Dolo 650 (2 batches for FEFO)
      [1, 'DL26A1', isoDateOffset(-180), isoDateOffset(45), 18.5, 29.5, 33.8, 32, 80, 0, 'ACTIVE'],
      [1, 'DL26B4', isoDateOffset(-60), isoDateOffset(420), 19.2, 30.0, 33.8, 140, 140, 0, 'ACTIVE'],
      // Augmentin 625 (2 batches + 1 expired batch)
      [2, 'AG24X9', isoDateOffset(-400), isoDateOffset(-14), 132.0, 185.0, 223.0, 12, 50, 0, 'EXPIRED'],
      [2, 'AG26C2', isoDateOffset(-90), isoDateOffset(260), 138.0, 198.0, 223.0, 64, 90, 0, 'ACTIVE'],
      // Pan-D (near expiry within 30 days + fresh)
      [3, 'PD25K1', isoDateOffset(-290), isoDateOffset(19), 115.0, 172.0, 199.0, 18, 60, 0, 'ACTIVE'],
      [3, 'PD26D8', isoDateOffset(-45), isoDateOffset(380), 118.0, 178.0, 199.0, 85, 85, 0, 'ACTIVE'],
      // Azithral 500
      [4, 'AZ26M3', isoDateOffset(-120), isoDateOffset(310), 76.0, 112.0, 131.5, 45, 70, 0, 'ACTIVE'],
      // Atorva 20
      [5, 'AT26N1', isoDateOffset(-100), isoDateOffset(290), 112.0, 168.0, 196.0, 52, 70, 0, 'ACTIVE'],
      // Glycomet-GP 2 (near expiry within 90 days)
      [6, 'GL25P7', isoDateOffset(-240), isoDateOffset(78), 104.0, 152.0, 178.0, 44, 80, 0, 'ACTIVE'],
      // Lantus SoloStar (LOW STOCK: qty 4 < min 12)
      [7, 'LN26S2', isoDateOffset(-50), isoDateOffset(220), 465.0, 610.0, 650.0, 4, 15, 0, 'ACTIVE'],
      // Shelcal 500
      [8, 'SH26V5', isoDateOffset(-75), isoDateOffset(340), 78.0, 118.0, 138.0, 60, 80, 0, 'ACTIVE'],
      // Ascoril LS (LOW STOCK: qty 7 < min 18)
      [9, 'AS26R4', isoDateOffset(-140), isoDateOffset(195), 74.0, 108.0, 124.0, 7, 30, 0, 'ACTIVE'],
      // Volini Gel
      [10, 'VL26G1', isoDateOffset(-80), isoDateOffset(410), 145.0, 215.0, 245.0, 28, 40, 0, 'ACTIVE'],
      // Betadine Ointment (near expiry within 30 days)
      [11, 'BT25E3', isoDateOffset(-300), isoDateOffset(24), 68.0, 99.0, 115.0, 22, 40, 1, 'ACTIVE'],
      // Electral ORS
      [12, 'EL26W9', isoDateOffset(-35), isoDateOffset(510), 13.5, 20.0, 22.5, 165, 200, 0, 'ACTIVE'],
    ];
    for (const b of batches) insertBatch.run(...b);

    const insertSup = db.prepare(`
      INSERT INTO suppliers (company_name, contact_person, phone, email, gstin, address, outstanding_balance)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertSup.run('MedPlus Pharma Distributors', 'Rajesh Deshmukh', '+91 98230 11220', 'orders@medplusdist.in', '27AABCM9120D1Z2', 'Plot 14, Pharma Hub, Hadapsar, Pune', 18450);
    insertSup.run('Apex Lifecare Agencies', 'Sunita Kulkarni', '+91 97650 88321', 'billing@apexlifecare.in', '27AAECA5421F1Z8', 'Sector 8, Pimpri Industrial Area, Pune', 0);
    insertSup.run('Metro Cold-Chain Meds', 'Vikram Joshi', '+91 98901 33412', 'coldchain@metromeds.in', '27AABCM7741H1Z9', '102 Camp Market, Pune', 6200);

    const insertCust = db.prepare(`
      INSERT INTO customers (customer_code, full_name, mobile, email, address, whatsapp_opt_in, outstanding_balance)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertCust.run('CUST-0001', 'Walk-in Customer', '0000000000', null, 'Counter Sale', 0, 0);
    insertCust.run('CUST-0002', 'Aarav Sharma', '+91 98112 34501', 'aarav.sharma@example.com', '18 Koregaon Park, Pune', 1, 0);
    insertCust.run('CUST-0003', 'Priya Nair', '+91 98220 55419', 'priya.nair@example.com', '204 Baner Road, Pune', 1, 480);
    insertCust.run('CUST-0004', 'Rohan Deshpande', '+91 97640 22198', 'rohan.d@example.com', '55 Kothrud, Pune', 1, 0);
    insertCust.run('CUST-0005', 'Meera Joshi', '+91 99210 77812', 'meera.joshi@example.com', '12 Aundh, Pune', 0, 320);

    // Seed Prescriptions
    const insertRx = db.prepare(`
      INSERT INTO prescriptions (prescription_number, customer_id, doctor_name, hospital_name, issue_date, notes, status, verified_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertRx.run('RX-2026-001', 2, 'Dr. Ananya Kulkarni (MD)', 'Sahyadri Super Specialty Hospital', isoDateOffset(-5), '5-day antibiotic course + antacid', 'VERIFIED', isoDateTimeOffset(-5, 10));
    insertRx.run('RX-2026-002', 3, 'Dr. Siddharth Rao (DM Cardio)', 'Ruby Hall Clinic', isoDateOffset(-2), 'Monthly cardiac & glycemic maintenance', 'VERIFIED', isoDateTimeOffset(-2, 14));
    insertRx.run('RX-2026-003', 4, 'Dr. Neha Patil', 'Jehangir Hospital', isoDateOffset(0), 'Awaiting pharmacist verification for Augmentin 625', 'PENDING', null);

    // Seed Purchases
    const insertPur = db.prepare(`
      INSERT INTO purchases (purchase_number, supplier_id, invoice_ref, purchase_date, subtotal, gst_amount, discount_amount, total_amount, paid_amount, payment_status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPur.run('PUR-2026-0001', 1, 'MPD/26/8841', isoDateOffset(-18), 32400, 3888, 450, 35838, 17388, 'PARTIAL', 'Monthly tablet & antibiotic restock');
    insertPur.run('PUR-2026-0002', 2, 'ALA/26/1209', isoDateOffset(-10), 18200, 2184, 0, 20384, 20384, 'PAID', 'OTC & chronic care replenishment');
    insertPur.run('PUR-2026-0003', 3, 'MCC/26/0412', isoDateOffset(-4), 11800, 590, 0, 12390, 6190, 'PARTIAL', 'Cold-chain insulin consignment');

    const insertPurItem = db.prepare(`
      INSERT INTO purchase_items (
        purchase_id, medicine_id, batch_id, batch_number, mfg_date, expiry_date,
        quantity, free_quantity, purchase_price, selling_price, mrp, gst_percentage, gst_amount, total_amount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPurItem.run(1, 1, 2, 'DL26B4', isoDateOffset(-60), isoDateOffset(420), 140, 10, 19.2, 30.0, 33.8, 12, 322.56, 3010.56);
    insertPurItem.run(1, 2, 4, 'AG26C2', isoDateOffset(-90), isoDateOffset(260), 90, 5, 138.0, 198.0, 223.0, 12, 1490.4, 13910.4);
    insertPurItem.run(2, 3, 6, 'PD26D8', isoDateOffset(-45), isoDateOffset(380), 85, 0, 118.0, 178.0, 199.0, 12, 1203.6, 11233.6);
    insertPurItem.run(3, 7, 10, 'LN26S2', isoDateOffset(-50), isoDateOffset(220), 15, 0, 465.0, 610.0, 650.0, 5, 348.75, 7323.75);

    // Seed Sales across last 20 days + today
    const insertSale = db.prepare(`
      INSERT INTO sales (
        invoice_number, customer_id, prescription_id, sale_date, subtotal,
        item_discount_total, bill_discount_amount, cgst_amount, sgst_amount, igst_amount,
        total_gst, round_off, grand_total, paid_amount, due_amount,
        payment_method, payment_status, status, is_interstate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertSaleItem = db.prepare(`
      INSERT INTO sale_items (
        sale_id, medicine_id, batch_id, batch_number, quantity, unit_price, purchase_price,
        discount_percent, discount_amount, gst_percentage, taxable_amount,
        cgst_amount, sgst_amount, igst_amount, total_amount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPay = db.prepare(`
      INSERT INTO payments (reference_number, party_type, party_id, sale_id, purchase_id, direction, amount, payment_method, payment_date, reference_note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (medicine_id, batch_id, movement_type, quantity_change, balance_after, reference_type, reference_id, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedSalesConfig = [
      { dayOffset: -19, inv: 'INV-2026-0001', custId: 2, rxId: 1, method: 'UPI', items: [[1, 1, 'DL26A1', 10, 29.5, 18.5, 12], [2, 4, 'AG26C2', 4, 198.0, 138.0, 12]], paidFrac: 1 },
      { dayOffset: -15, inv: 'INV-2026-0002', custId: 3, rxId: 2, method: 'PARTIAL', items: [[5, 8, 'AT26N1', 4, 168.0, 112.0, 12], [6, 9, 'GL25P7', 6, 152.0, 104.0, 5]], paidFrac: 0.72 },
      { dayOffset: -12, inv: 'INV-2026-0003', custId: 1, rxId: null, method: 'CASH', items: [[10, 13, 'VL26G1', 3, 215.0, 145.0, 12], [12, 15, 'EL26W9', 10, 20.0, 13.5, 5]], paidFrac: 1 },
      { dayOffset: -9, inv: 'INV-2026-0004', custId: 4, rxId: null, method: 'CARD', items: [[3, 5, 'PD25K1', 6, 172.0, 115.0, 12], [8, 11, 'SH26V5', 5, 118.0, 78.0, 12]], paidFrac: 1 },
      { dayOffset: -6, inv: 'INV-2026-0005', custId: 5, rxId: null, method: 'PARTIAL', items: [[7, 10, 'LN26S2', 2, 610.0, 465.0, 5]], paidFrac: 0.75 },
      { dayOffset: -4, inv: 'INV-2026-0006', custId: 2, rxId: 1, method: 'BANK_TRANSFER', items: [[4, 7, 'AZ26M3', 8, 112.0, 76.0, 12], [1, 1, 'DL26A1', 12, 29.5, 18.5, 12]], paidFrac: 1 },
      { dayOffset: -2, inv: 'INV-2026-0007', custId: 3, rxId: 2, method: 'UPI', items: [[6, 9, 'GL25P7', 8, 152.0, 104.0, 5], [9, 12, 'AS26R4', 4, 108.0, 74.0, 12]], paidFrac: 1 },
      { dayOffset: -1, inv: 'INV-2026-0008', custId: 4, rxId: null, method: 'CASH', items: [[11, 14, 'BT25E3', 6, 99.0, 68.0, 12], [12, 15, 'EL26W9', 15, 20.0, 13.5, 5]], paidFrac: 1 },
      { dayOffset: 0, inv: 'INV-2026-0009', custId: 2, rxId: 1, method: 'UPI', items: [[2, 4, 'AG26C2', 5, 198.0, 138.0, 12], [3, 5, 'PD25K1', 4, 172.0, 115.0, 12]], paidFrac: 1 },
      { dayOffset: 0, inv: 'INV-2026-0010', custId: 1, rxId: null, method: 'CASH', items: [[1, 1, 'DL26A1', 8, 29.5, 18.5, 12], [10, 13, 'VL26G1', 2, 215.0, 145.0, 12], [8, 11, 'SH26V5', 3, 118.0, 78.0, 12]], paidFrac: 1 },
    ];

    seedSalesConfig.forEach((sc, idx) => {
      let subtotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      const computedItems: Array<any> = [];
      for (const [medId, batchId, batchNo, qty, unitPrice, costPrice, gstPct] of sc.items as Array<[number, number, string, number, number, number, number]>) {
        const taxable = Number((qty * unitPrice).toFixed(2));
        const gstAmt = Number(((taxable * gstPct) / 100).toFixed(2));
        const cgst = Number((gstAmt / 2).toFixed(2));
        const sgst = Number((gstAmt - cgst).toFixed(2));
        subtotal += taxable;
        cgstTotal += cgst;
        sgstTotal += sgst;
        computedItems.push({ medId, batchId, batchNo, qty, unitPrice, costPrice, gstPct, taxable, cgst, sgst, total: Number((taxable + gstAmt).toFixed(2)) });
      }
      const totalGst = Number((cgstTotal + sgstTotal).toFixed(2));
      const exactTotal = subtotal + totalGst;
      const roundedTotal = Math.round(exactTotal);
      const roundOff = Number((roundedTotal - exactTotal).toFixed(2));
      const paid = sc.paidFrac === 1 ? roundedTotal : Math.round(roundedTotal * sc.paidFrac);
      const due = Number((roundedTotal - paid).toFixed(2));
      const saleDate = isoDateTimeOffset(sc.dayOffset, 10 + (idx % 7));

      const res = insertSale.run(
        sc.inv, sc.custId, sc.rxId, saleDate,
        Number(subtotal.toFixed(2)), 0, 0,
        Number(cgstTotal.toFixed(2)), Number(sgstTotal.toFixed(2)), 0,
        totalGst, roundOff, roundedTotal, paid, due,
        sc.method, due > 0 ? 'PARTIAL' : 'PAID', 'COMPLETED', 0
      );
      const saleId = Number(res.lastInsertRowid);

      for (const it of computedItems) {
        insertSaleItem.run(
          saleId, it.medId, it.batchId, it.batchNo, it.qty, it.unitPrice, it.costPrice,
          0, 0, it.gstPct, it.taxable, it.cgst, it.sgst, 0, it.total
        );
      }

      if (paid > 0) {
        insertPay.run(
          `PAY-S-${String(idx + 1).padStart(4, '0')}`,
          'CUSTOMER', sc.custId, saleId, null, 'IN', paid,
          sc.method === 'PARTIAL' ? 'CASH' : sc.method, saleDate, `Payment for ${sc.inv}`
        );
      }
    });

    // Sync customer balances for seeded partial sales
    db.prepare('UPDATE customers SET outstanding_balance = (SELECT COALESCE(SUM(due_amount), 0) FROM sales WHERE sales.customer_id = customers.id AND sales.status = \'COMPLETED\')').run();

    // Seed supplier payments
    insertPay.run('PAY-P-0001', 'SUPPLIER', 1, null, 1, 'OUT', 17388, 'BANK_TRANSFER', isoDateTimeOffset(-17, 15), 'Advance against PUR-2026-0001');
    insertPay.run('PAY-P-0002', 'SUPPLIER', 2, null, 2, 'OUT', 20384, 'UPI', isoDateTimeOffset(-10, 16), 'Full payment for PUR-2026-0002');
    insertPay.run('PAY-P-0003', 'SUPPLIER', 3, null, 3, 'OUT', 6190, 'BANK_TRANSFER', isoDateTimeOffset(-4, 17), 'Part payment for PUR-2026-0003');

    // Seed initial stock movements
    insertMove.run(1, 2, 'PURCHASE_IN', 140, 140, 'PURCHASE', 1, 'Opening purchase PUR-2026-0001');
    insertMove.run(2, 4, 'PURCHASE_IN', 90, 90, 'PURCHASE', 1, 'Opening purchase PUR-2026-0001');
    insertMove.run(7, 10, 'PURCHASE_IN', 15, 15, 'PURCHASE', 3, 'Cold chain consignment PUR-2026-0003');
    insertMove.run(7, 10, 'SALE_OUT', -2, 4, 'SALE', 5, 'Dispatched on INV-2026-0005');

    // Seed Expenses
    const insertExp = db.prepare('INSERT INTO expenses (title, category, amount, expense_date, payment_method, notes) VALUES (?, ?, ?, ?, ?, ?)');
    insertExp.run('Store Lease — Pune Arcade', 'Rent', 28000, isoDateOffset(-14), 'BANK_TRANSFER', 'Monthly retail premises rent');
    insertExp.run('Cold-Chain & AC Electricity', 'Utilities', 4650, isoDateOffset(-8), 'UPI', '24x7 vaccine & insulin refrigeration');
    insertExp.run('Thermal Paper & Carry Bags', 'Supplies', 1450, isoDateOffset(-3), 'CASH', '80mm & 58mm thermal rolls');

    // Seed Audit Log
    db.prepare('INSERT INTO audit_logs (user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)').run(
      'System', 'SEED_DATABASE', 'SYSTEM', 1, 'Initialized MedLedger Pharmacy sample inventory, sales, purchases, and compliance records'
    );
  });

  syncAutomatedNotifications();
}

export function syncAutomatedNotifications(): void {
  const today = isoDateOffset(0);
  const in30 = isoDateOffset(30);

  // Clear auto-generated unresolved system alerts to refresh accurately from DB state
  db.prepare("DELETE FROM notifications WHERE type IN ('LOW_STOCK', 'EXPIRED', 'NEAR_EXPIRY', 'PENDING_PAYMENT')").run();

  const lowStockRows = db.prepare(`
    SELECT m.id, m.name, m.min_stock_qty,
           COALESCE(SUM(CASE WHEN b.expiry_date > ? THEN b.available_qty ELSE 0 END), 0) AS sellable_qty
    FROM medicines m
    LEFT JOIN medicine_batches b ON b.medicine_id = m.id
    WHERE m.is_active = 1
    GROUP BY m.id
    HAVING sellable_qty <= m.min_stock_qty
  `).all(today) as Array<{ id: number; name: string; min_stock_qty: number; sellable_qty: number }>;

  const insertNotif = db.prepare(`
    INSERT INTO notifications (type, severity, title, message, entity_type, entity_id, is_read)
    VALUES (?, ?, ?, ?, ?, ?, 0)
  `);

  for (const row of lowStockRows) {
    insertNotif.run(
      'LOW_STOCK',
      row.sellable_qty === 0 ? 'CRITICAL' : 'WARNING',
      `Low Stock: ${row.name}`,
      `Sellable stock is ${row.sellable_qty} units (minimum threshold: ${row.min_stock_qty}).`,
      'MEDICINE',
      row.id
    );
  }

  const expiredBatches = db.prepare(`
    SELECT b.id, b.batch_number, b.expiry_date, b.available_qty, m.name
    FROM medicine_batches b
    JOIN medicines m ON m.id = b.medicine_id
    WHERE b.available_qty > 0 AND b.expiry_date <= ?
  `).all(today) as Array<{ id: number; batch_number: string; expiry_date: string; available_qty: number; name: string }>;

  for (const b of expiredBatches) {
    insertNotif.run(
      'EXPIRED',
      'CRITICAL',
      `Expired Batch Blocked: ${b.name}`,
      `Batch ${b.batch_number} (${b.available_qty} units) expired on ${b.expiry_date} and is blocked from billing.`,
      'BATCH',
      b.id
    );
  }

  const nearExpiryBatches = db.prepare(`
    SELECT b.id, b.batch_number, b.expiry_date, b.available_qty, m.name
    FROM medicine_batches b
    JOIN medicines m ON m.id = b.medicine_id
    WHERE b.available_qty > 0 AND b.expiry_date > ? AND b.expiry_date <= ?
  `).all(today, in30) as Array<{ id: number; batch_number: string; expiry_date: string; available_qty: number; name: string }>;

  for (const b of nearExpiryBatches) {
    insertNotif.run(
      'NEAR_EXPIRY',
      'WARNING',
      `Expiring Within 30 Days: ${b.name}`,
      `Batch ${b.batch_number} (${b.available_qty} units) expires on ${b.expiry_date}.`,
      'BATCH',
      b.id
    );
  }

  const pendingCust = db.prepare(`
    SELECT id, full_name, outstanding_balance FROM customers WHERE outstanding_balance > 0
  `).all() as Array<{ id: number; full_name: string; outstanding_balance: number }>;

  for (const c of pendingCust) {
    insertNotif.run(
      'PENDING_PAYMENT',
      'INFO',
      `Customer Due: ${c.full_name}`,
      `Pending receivable balance of Rs. ${c.outstanding_balance.toFixed(2)}.`,
      'CUSTOMER',
      c.id
    );
  }
}
