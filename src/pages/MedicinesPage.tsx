import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Upload,
  Eye,
  Pencil,
  Trash2,
  Layers,
  FileSpreadsheet,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { exportToCsv, exportToExcel, formatDate, formatINR } from '../lib/utils';
import {
  Button,
  Card,
  ConfirmDialog,
  FieldLabel,
  Input,
  Modal,
  PageLoader,
  Select,
  StatusLabel,
  Textarea,
} from '../components/ui/primitives';

export const MedicinesPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [medicines, setMedicines] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [manufacturers, setManufacturers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [manufacturerFilter, setManufacturerFilter] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'sellable_qty' | 'nearest_expiry'>('name');

  const [formOpen, setFormOpen] = useState(false);
  const [editingMed, setEditingMed] = useState<any>(null);
  const [detailMed, setDetailMed] = useState<any>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  // Add/Edit Medicine form state
  const [form, setForm] = useState({
    name: '',
    brandName: '',
    genericName: '',
    composition: '',
    categoryId: '',
    manufacturerId: '',
    gstPercentage: '12',
    hsnCode: '30049099',
    minStockQty: '15',
    barcode: '',
    prescriptionRequired: false,
    description: '',
    includeInitialBatch: true,
    batchNumber: '',
    mfgDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
    purchasePrice: '',
    sellingPrice: '',
    mrp: '',
    availableQty: '',
  });

  // Add Batch form state
  const [batchForm, setBatchForm] = useState({
    batchNumber: '',
    mfgDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
    purchasePrice: '',
    sellingPrice: '',
    mrp: '',
    availableQty: '',
  });

  const [csvText, setCsvText] = useState('');
  const [catName, setCatName] = useState('');
  const [mfgName, setMfgName] = useState('');

  const canCreate = hasModuleAccess(user, 'medicines', 'create');
  const canEdit = hasModuleAccess(user, 'medicines', 'edit');
  const canDelete = hasModuleAccess(user, 'medicines', 'delete');

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryFilter) qs.set('categoryId', categoryFilter);
      if (manufacturerFilter) qs.set('manufacturerId', manufacturerFilter);

      const [meds, cats, mfgs] = await Promise.all([
        apiRequest(`/api/medicines?${qs.toString()}`),
        apiRequest('/api/categories'),
        apiRequest('/api/manufacturers'),
      ]);
      setMedicines(meds);
      setCategories(cats);
      setManufacturers(mfgs);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [categoryFilter, manufacturerFilter]);

  const openCreateModal = () => {
    setEditingMed(null);
    setForm({
      name: '',
      brandName: '',
      genericName: '',
      composition: '',
      categoryId: categories[0]?.id ? String(categories[0].id) : '',
      manufacturerId: manufacturers[0]?.id ? String(manufacturers[0].id) : '',
      gstPercentage: '12',
      hsnCode: '30049099',
      minStockQty: '15',
      barcode: '',
      prescriptionRequired: false,
      description: '',
      includeInitialBatch: true,
      batchNumber: '',
      mfgDate: new Date().toISOString().slice(0, 10),
      expiryDate: new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
      purchasePrice: '',
      sellingPrice: '',
      mrp: '',
      availableQty: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (m: any) => {
    setEditingMed(m);
    setForm({
      name: m.name,
      brandName: m.brand_name,
      genericName: m.generic_name,
      composition: m.composition,
      categoryId: String(m.category_id),
      manufacturerId: String(m.manufacturer_id),
      gstPercentage: String(m.gst_percentage),
      hsnCode: m.hsn_code,
      minStockQty: String(m.min_stock_qty),
      barcode: m.barcode,
      prescriptionRequired: Boolean(m.prescription_required),
      description: m.description || '',
      includeInitialBatch: false,
      batchNumber: '',
      mfgDate: '',
      expiryDate: '',
      purchasePrice: '',
      sellingPrice: '',
      mrp: '',
      availableQty: '',
    });
    setFormOpen(true);
  };

  const openDetails = async (m: any) => {
    try {
      const res = await apiRequest(`/api/medicines/${m.id}`);
      setDetailMed(res);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSaveMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        name: form.name,
        brandName: form.brandName,
        genericName: form.genericName,
        composition: form.composition,
        categoryId: Number(form.categoryId),
        manufacturerId: Number(form.manufacturerId),
        gstPercentage: Number(form.gstPercentage),
        hsnCode: form.hsnCode,
        minStockQty: Number(form.minStockQty),
        barcode: form.barcode || undefined,
        prescriptionRequired: form.prescriptionRequired,
        description: form.description,
      };
      if (!editingMed && form.includeInitialBatch && form.batchNumber) {
        payload.initialBatch = {
          batchNumber: form.batchNumber,
          mfgDate: form.mfgDate,
          expiryDate: form.expiryDate,
          purchasePrice: Number(form.purchasePrice || 0),
          sellingPrice: Number(form.sellingPrice || 0),
          mrp: Number(form.mrp || form.sellingPrice || 0),
          availableQty: Number(form.availableQty || 0),
        };
      }
      if (editingMed) {
        await apiRequest(`/api/medicines/${editingMed.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Medicine updated');
      } else {
        await apiRequest('/api/medicines', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Medicine added');
      }
      setFormOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailMed?.medicine?.id) return;
    try {
      await apiRequest(`/api/medicines/${detailMed.medicine.id}/batches`, {
        method: 'POST',
        body: JSON.stringify({
          batchNumber: batchForm.batchNumber,
          mfgDate: batchForm.mfgDate,
          expiryDate: batchForm.expiryDate,
          purchasePrice: Number(batchForm.purchasePrice),
          sellingPrice: Number(batchForm.sellingPrice),
          mrp: Number(batchForm.mrp),
          availableQty: Number(batchForm.availableQty),
        }),
      });
      toast.success('New batch added');
      setBatchOpen(false);
      openDetails(detailMed.medicine);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/medicines/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Medicine removed');
      setDeleteTarget(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleQuickAddCategory = async () => {
    if (!catName.trim()) return;
    try {
      const created = await apiRequest('/api/categories', { method: 'POST', body: JSON.stringify({ name: catName }) });
      setCategories((prev) => [...prev, created]);
      setForm((f) => ({ ...f, categoryId: String(created.id) }));
      setCatName('');
      toast.success('Category added');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleQuickAddManufacturer = async () => {
    if (!mfgName.trim()) return;
    try {
      const created = await apiRequest('/api/manufacturers', { method: 'POST', body: JSON.stringify({ name: mfgName }) });
      setManufacturers((prev) => [...prev, created]);
      setForm((f) => ({ ...f, manufacturerId: String(created.id) }));
      setMfgName('');
      toast.success('Manufacturer added');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleBulkImport = async () => {
    try {
      const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
      if (lines.length < 2) {
        toast.error('Provide CSV header row + at least 1 medicine row');
        return;
      }
      const headers = lines[0]!.split(',').map((h) => h.trim().toLowerCase());
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim());
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h] = cols[i] || '';
        });
        return {
          name: obj['name'] || obj['medicine_name'] || '',
          brandName: obj['brand'] || obj['brand_name'] || 'Generic',
          genericName: obj['generic'] || obj['generic_name'] || obj['name'] || '',
          composition: obj['composition'] || 'Standard',
          categoryName: obj['category'] || 'Tablets & Capsules',
          manufacturerName: obj['manufacturer'] || 'Cipla Ltd.',
          gstPercentage: Number(obj['gst'] || 12),
          hsnCode: obj['hsn'] || '30049099',
          minStockQty: Number(obj['min_stock'] || 10),
          barcode: obj['barcode'] || undefined,
          prescriptionRequired: obj['rx'] === 'true' || obj['rx'] === '1',
          batchNumber: obj['batch'] || undefined,
          mfgDate: obj['mfg_date'] || undefined,
          expiryDate: obj['expiry_date'] || undefined,
          purchasePrice: obj['purchase_price'] ? Number(obj['purchase_price']) : undefined,
          sellingPrice: obj['selling_price'] ? Number(obj['selling_price']) : undefined,
          mrp: obj['mrp'] ? Number(obj['mrp']) : undefined,
          qty: obj['qty'] ? Number(obj['qty']) : undefined,
        };
      });
      const res = await apiRequest<{ imported: number }>('/api/medicines/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      toast.success(`Imported ${res.imported} medicines successfully`);
      setImportOpen(false);
      setCsvText('');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleExport = (format: 'csv' | 'xls') => {
    const headers = ['Code', 'Medicine Name', 'Brand', 'Generic', 'Category', 'Manufacturer', 'HSN', 'GST%', 'Barcode', 'Rx Required', 'Sellable Qty', 'Min Stock', 'Nearest Expiry', 'Status'];
    const rows = sortedMedicines.map((m) => [
      m.medicine_code,
      m.name,
      m.brand_name,
      m.generic_name,
      m.category_name,
      m.manufacturer_name,
      m.hsn_code,
      m.gst_percentage,
      m.barcode,
      m.prescription_required ? 'Yes' : 'No',
      m.sellable_qty,
      m.min_stock_qty,
      m.nearest_expiry || '-',
      m.stock_status,
    ]);
    if (format === 'csv') exportToCsv('medicines-catalog.csv', headers, rows);
    else exportToExcel('medicines-catalog.xls', 'Medicines', headers, rows);
  };

  const filtered = medicines.filter((m) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.brand_name.toLowerCase().includes(q) ||
      m.generic_name.toLowerCase().includes(q) ||
      m.barcode.toLowerCase().includes(q) ||
      m.medicine_code.toLowerCase().includes(q)
    );
  });

  const sortedMedicines = [...filtered].sort((a, b) => {
    if (sortBy === 'sellable_qty') return a.sellable_qty - b.sellable_qty;
    if (sortBy === 'nearest_expiry') return String(a.nearest_expiry || '9999').localeCompare(String(b.nearest_expiry || '9999'));
    return a.name.localeCompare(b.name);
  });

  const statusTone = (s: string) => {
    if (s === 'AVAILABLE') return 'emerald';
    if (s === 'LOW_STOCK' || s === 'NEAR_EXPIRY') return 'amber';
    return 'red';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Medicine Catalog & Batch Master</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage formulations, HSN/GST slabs, Schedule H rules, barcodes, and multi-batch stock.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => handleExport('csv')}>
            <Download className="w-3.5 h-3.5" /> CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('xls')}>
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </Button>
          {canCreate && (
            <>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="w-3.5 h-3.5" /> Bulk Import
              </Button>
              <Button size="sm" onClick={openCreateModal}>
                <Plus className="w-3.5 h-3.5" /> Add Medicine
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              className="pl-9"
              placeholder="Search name, generic, barcode..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <Select value={manufacturerFilter} onChange={(e) => setManufacturerFilter(e.target.value)}>
            <option value="">All Manufacturers</option>
            {manufacturers.map((mf) => (
              <option key={mf.id} value={mf.id}>{mf.name}</option>
            ))}
          </Select>
          <Select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="sellable_qty">Sort: Lowest Stock First</option>
            <option value="nearest_expiry">Sort: Nearest Expiry First</option>
          </Select>
        </div>
      </Card>

      {loading ? (
        <PageLoader />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Medicine & Composition</th>
                  <th className="text-left px-4 py-3 font-medium">Category / Mfg</th>
                  <th className="text-left px-4 py-3 font-medium">HSN / GST</th>
                  <th className="text-left px-4 py-3 font-medium">Barcode</th>
                  <th className="text-right px-4 py-3 font-medium">Sellable Stock</th>
                  <th className="text-left px-4 py-3 font-medium">Nearest Expiry</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-right px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedMedicines.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{m.name}</span>
                        {Boolean(m.prescription_required) && <StatusLabel tone="sky">Rx</StatusLabel>}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {m.generic_name} · {m.composition}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      <div>{m.category_name}</div>
                      <div className="text-slate-400">{m.manufacturer_name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      <div>{m.hsn_code}</div>
                      <div className="text-slate-400">{m.gst_percentage}% GST</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {m.barcode}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{m.sellable_qty}</span>
                      <div className="text-[11px] text-slate-400">{m.batch_count} batches</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {m.nearest_expiry ? formatDate(m.nearest_expiry) : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel tone={statusTone(m.stock_status)}>{m.stock_status.replace(/_/g, ' ')}</StatusLabel>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openDetails(m)} title="View details & batches">
                          <Eye className="w-4 h-4" />
                        </Button>
                        {canEdit && (
                          <Button variant="ghost" size="sm" onClick={() => openEditModal(m)} title="Edit medicine">
                            <Pencil className="w-4 h-4" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(m)} title="Delete medicine">
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {sortedMedicines.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                      No medicines matched your search or filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add / Edit Medicine Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingMed ? `Edit ${editingMed.name}` : 'Add New Medicine'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveMedicine} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Medicine Name (with pack)</FieldLabel>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Dolo 650 Tablet (15s)" />
            </div>
            <div>
              <FieldLabel required>Brand Name</FieldLabel>
              <Input required value={form.brandName} onChange={(e) => setForm({ ...form, brandName: e.target.value })} placeholder="e.g. Dolo" />
            </div>
            <div>
              <FieldLabel required>Generic Name</FieldLabel>
              <Input required value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} placeholder="e.g. Paracetamol" />
            </div>
            <div>
              <FieldLabel required>Composition</FieldLabel>
              <Input required value={form.composition} onChange={(e) => setForm({ ...form, composition: e.target.value })} placeholder="Paracetamol IP 650mg" />
            </div>
            <div>
              <FieldLabel required>Category</FieldLabel>
              <div className="flex gap-2">
                <Select required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div className="flex gap-1.5 mt-1.5">
                <Input className="h-8 text-xs" placeholder="Quick new category" value={catName} onChange={(e) => setCatName(e.target.value)} />
                <Button type="button" variant="outline" size="sm" onClick={handleQuickAddCategory}>Add</Button>
              </div>
            </div>
            <div>
              <FieldLabel required>Manufacturer</FieldLabel>
              <Select required value={form.manufacturerId} onChange={(e) => setForm({ ...form, manufacturerId: e.target.value })}>
                {manufacturers.map((mf) => <option key={mf.id} value={mf.id}>{mf.name}</option>)}
              </Select>
              <div className="flex gap-1.5 mt-1.5">
                <Input className="h-8 text-xs" placeholder="Quick new manufacturer" value={mfgName} onChange={(e) => setMfgName(e.target.value)} />
                <Button type="button" variant="outline" size="sm" onClick={handleQuickAddManufacturer}>Add</Button>
              </div>
            </div>
            <div>
              <FieldLabel required>GST %</FieldLabel>
              <Select value={form.gstPercentage} onChange={(e) => setForm({ ...form, gstPercentage: e.target.value })}>
                <option value="0">0% (Exempt)</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
              </Select>
            </div>
            <div>
              <FieldLabel required>HSN Code</FieldLabel>
              <Input required value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Min Stock Threshold</FieldLabel>
              <Input type="number" min={0} required value={form.minStockQty} onChange={(e) => setForm({ ...form, minStockQty: e.target.value })} />
            </div>
            <div>
              <FieldLabel>Barcode Number (auto-generated if empty)</FieldLabel>
              <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="89012345..." />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id="rx-req"
              type="checkbox"
              checked={form.prescriptionRequired}
              onChange={(e) => setForm({ ...form, prescriptionRequired: e.target.checked })}
              className="rounded border-slate-300"
            />
            <label htmlFor="rx-req" className="text-sm text-slate-700 dark:text-slate-300">
              Schedule H / Prescription Required (blocks billing without verified prescription)
            </label>
          </div>

          <div>
            <FieldLabel>Medicine Description</FieldLabel>
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          {!editingMed && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Opening Batch Stock (Optional)</h4>
                <label className="text-xs flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.includeInitialBatch}
                    onChange={(e) => setForm({ ...form, includeInitialBatch: e.target.checked })}
                  />
                  Include Initial Batch
                </label>
              </div>
              {form.includeInitialBatch && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <FieldLabel required>Batch No.</FieldLabel>
                    <Input value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} placeholder="B26A1" />
                  </div>
                  <div>
                    <FieldLabel required>Mfg Date</FieldLabel>
                    <Input type="date" value={form.mfgDate} onChange={(e) => setForm({ ...form, mfgDate: e.target.value })} />
                  </div>
                  <div>
                    <FieldLabel required>Expiry Date</FieldLabel>
                    <Input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
                  </div>
                  <div>
                    <FieldLabel required>Opening Qty</FieldLabel>
                    <Input type="number" min={0} value={form.availableQty} onChange={(e) => setForm({ ...form, availableQty: e.target.value })} />
                  </div>
                  <div>
                    <FieldLabel required>Purchase Price</FieldLabel>
                    <Input type="number" step="0.01" min={0} value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} />
                  </div>
                  <div>
                    <FieldLabel required>Selling Price</FieldLabel>
                    <Input type="number" step="0.01" min={0} value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} />
                  </div>
                  <div>
                    <FieldLabel required>MRP</FieldLabel>
                    <Input type="number" step="0.01" min={0} value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">{editingMed ? 'Save Changes' : 'Save Medicine'}</Button>
          </div>
        </form>
      </Modal>

      {/* Medicine Details & Batch-Wise Modal */}
      <Modal
        open={Boolean(detailMed)}
        onClose={() => setDetailMed(null)}
        title={detailMed?.medicine?.name || 'Medicine Details'}
        subtitle={detailMed ? `${detailMed.medicine.generic_name} · HSN ${detailMed.medicine.hsn_code} · GST ${detailMed.medicine.gst_percentage}%` : ''}
        maxWidth="max-w-4xl"
      >
        {detailMed && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <p className="text-slate-400">Code / Barcode</p>
                <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {detailMed.medicine.medicine_code} · {detailMed.medicine.barcode}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <p className="text-slate-400">Category</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-1">{detailMed.medicine.category_name}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <p className="text-slate-400">Manufacturer</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-1">{detailMed.medicine.manufacturer_name}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <p className="text-slate-400">Prescription Rule</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {detailMed.medicine.prescription_required ? 'Schedule H (Rx Required)' : 'OTC (No Rx)'}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-sky-600" /> Batch-Wise Stock (FEFO Order)
                </h4>
                {canCreate && (
                  <Button size="sm" variant="outline" onClick={() => setBatchOpen(true)}>
                    <Plus className="w-3.5 h-3.5" /> Add Batch
                  </Button>
                )}
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Batch No</th>
                      <th className="text-left px-3 py-2">Mfg Date</th>
                      <th className="text-left px-3 py-2">Expiry Date</th>
                      <th className="text-right px-3 py-2">Purchase</th>
                      <th className="text-right px-3 py-2">Selling</th>
                      <th className="text-right px-3 py-2">MRP</th>
                      <th className="text-right px-3 py-2">Available</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailMed.batches.map((b: any) => {
                      const isExp = b.expiry_date <= new Date().toISOString().slice(0, 10);
                      return (
                        <tr key={b.id}>
                          <td className="px-3 py-2 font-mono font-medium">{b.batch_number}</td>
                          <td className="px-3 py-2 font-mono">{b.mfg_date}</td>
                          <td className={`px-3 py-2 font-mono ${isExp ? 'text-red-600 font-semibold' : ''}`}>
                            {b.expiry_date} {isExp ? '(EXPIRED)' : ''}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(b.purchase_price)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(b.selling_price)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(b.mrp)}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">{b.available_qty}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">Recent Sales History</h4>
              {detailMed.salesHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No sales recorded for this medicine yet.</p>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                      <tr>
                        <th className="text-left px-3 py-2">Invoice</th>
                        <th className="text-left px-3 py-2">Customer</th>
                        <th className="text-left px-3 py-2">Batch</th>
                        <th className="text-right px-3 py-2">Qty</th>
                        <th className="text-right px-3 py-2">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detailMed.salesHistory.map((sh: any) => (
                        <tr key={sh.id}>
                          <td className="px-3 py-2 font-mono">{sh.invoice_number}</td>
                          <td className="px-3 py-2">{sh.customer_name}</td>
                          <td className="px-3 py-2 font-mono">{sh.batch_number}</td>
                          <td className="px-3 py-2 text-right font-mono">{sh.quantity}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(sh.total_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Add Batch Modal */}
      <Modal open={batchOpen} onClose={() => setBatchOpen(false)} title="Add New Medicine Batch" maxWidth="max-w-lg">
        <form onSubmit={handleAddBatch} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>Batch Number</FieldLabel>
              <Input required value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Opening Qty</FieldLabel>
              <Input type="number" min={1} required value={batchForm.availableQty} onChange={(e) => setBatchForm({ ...batchForm, availableQty: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Mfg Date</FieldLabel>
              <Input type="date" required value={batchForm.mfgDate} onChange={(e) => setBatchForm({ ...batchForm, mfgDate: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Expiry Date</FieldLabel>
              <Input type="date" required value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Purchase Price</FieldLabel>
              <Input type="number" step="0.01" min={0} required value={batchForm.purchasePrice} onChange={(e) => setBatchForm({ ...batchForm, purchasePrice: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>Selling Price</FieldLabel>
              <Input type="number" step="0.01" min={0} required value={batchForm.sellingPrice} onChange={(e) => setBatchForm({ ...batchForm, sellingPrice: e.target.value })} />
            </div>
            <div>
              <FieldLabel required>MRP</FieldLabel>
              <Input type="number" step="0.01" min={0} required value={batchForm.mrp} onChange={(e) => setBatchForm({ ...batchForm, mrp: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBatchOpen(false)}>Cancel</Button>
            <Button type="submit">Add Batch</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Medicine Import (CSV)"
        subtitle="Upload a CSV file or paste CSV lines with headers: name,brand,generic,composition,category,manufacturer,gst,hsn,min_stock,batch,expiry_date,purchase_price,selling_price,mrp,qty"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => setCsvText(String(reader.result || ''));
                reader.readAsText(f);
              }}
              className="text-xs text-slate-600 dark:text-slate-300"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setCsvText(
                  'name,brand,generic,composition,category,manufacturer,gst,hsn,min_stock,batch,expiry_date,purchase_price,selling_price,mrp,qty\nMontair LC Tablet (15s),Montair,Montelukast + Levocetirizine,Montelukast 10mg + Levocetirizine 5mg,Tablets & Capsules,Cipla Ltd.,12,30049099,20,ML26A1,2027-08-30,145,210,235,50'
                )
              }
            >
              Load Sample CSV
            </Button>
          </div>
          <Textarea
            rows={7}
            className="font-mono text-xs"
            placeholder="Paste CSV content here..."
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button onClick={handleBulkImport}>Import Medicines</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Medicine"
        message={`Are you sure you want to remove "${deleteTarget?.name}"? Medicines with active stock cannot be deleted until stock reaches zero.`}
        confirmLabel="Delete"
      />
    </div>
  );
};
