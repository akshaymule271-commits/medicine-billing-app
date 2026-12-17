# MedLedger — Medical Store & Pharmacy Billing Management System

A full-stack Medical Store & Pharmacy Management System built with React, TypeScript, Tailwind CSS, Express.js, and relational SQL persistence (`node:sqlite` out of the box, with normalized 21-table PostgreSQL DDL migration included in `migrations/001_initial_postgres.sql`).

## Features Implemented

- **Authentication & RBAC**: First-run administrator bootstrap, `scrypt` password hashing, JWT authentication, sliding-window API rate limiting, 4 roles (`ADMIN`, `PHARMACIST`, `BILLING_STAFF`, `STOCK_MANAGER`), editable module permissions matrix, and immutable audit logs.
- **Real-Time Dashboard**: Database-driven KPIs (today's sales, monthly revenue, purchases, gross profit, stock counts, low stock, expired & near-expiry alerts, receivables/payables) and 6 interactive Recharts analytics charts.
- **Medicine & Multi-Batch Catalog**: Complete medicine master (composition, brand/generic, HSN, GST%, Schedule H flag, barcode), batch-wise stock & pricing, sales history, bulk CSV import, and CSV/Excel export.
- **POS Billing & GST Checkout**: Automatic **FEFO (First Expiry, First Out)** allocation, automatic expired-batch blocking, USB keyboard-wedge & camera barcode scanning, item & bill discounts, CGST/SGST/IGST calculation, round-off, partial/credit payments, A4 + 58mm/80mm thermal PDF invoices (`jsPDF`), invoice cancellation, and sales returns/refunds.
- **Inventory, Purchases & Expiry**: Atomic transactional stock updates, physical stock verification, damaged/expired write-offs, 30/60/90-day expiry tracking, supplier returns, and purchase order reconciliation.
- **Prescriptions, Customers, Suppliers, Payments & Reports**: Prescription file upload & pharmacist verification gate, party ledgers, store expenses, WhatsApp Business Cloud API integration with Click-to-Chat fallback, date-filtered financial/GST/stock reports, and JSON database backup & restore.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. On the first launch, complete the **First-Run Administrator Setup** form to create your admin credentials and unlock the pre-seeded pharmacy catalog, batches, invoices, and analytics.

## Production Build

```bash
npm run build
npm start
```
