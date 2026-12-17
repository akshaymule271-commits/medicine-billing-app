import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FileUp,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, type AuthUser } from '../lib/api';
import { formatDate, formatINR, generateInvoicePdf } from '../lib/utils';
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

interface CartLine {
  key: string;
  medicineId: number;
  medicineName: string;
  hsnCode: string;
  gstPercentage: number;
  prescriptionRequired: boolean;
  batchId: number;
  batchNumber: string;
  expiryDate: string;
  unitPrice: number;
  mrp: number;
  maxQty: number;
  quantity: number;
  discountPercent: number;
}

export const BillingPage: React.FC<{
  user: AuthUser;
  onNavigate?: (page: string) => void;
  pendingBarcodeToAdd?: string | null;
  onClearPendingBarcode?: () => void;
}> = ({ user, onNavigate, pendingBarcodeToAdd, onClearPendingBarcode }) => {
  const [medicines, setMedicines] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [prescriptionId, setPrescriptionId] = useState<string>('');
  const [billDiscount, setBillDiscount] = useState('0');
  const [isInterstate, setIsInterstate] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'PARTIAL'>('CASH');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInForm, setWalkInForm] = useState({ fullName: '', mobile: '', address: '' });

  const [rxModalOpen, setRxModalOpen] = useState(false);
  const canVerifyRx = user.roleName === 'ADMIN' || user.roleName === 'PHARMACIST';
  const [rxForm, setRxForm] = useState({
    doctorName: '',
    hospitalName: '',
    issueDate: new Date().toISOString().slice(0, 10),
    fileName: '',
    fileMime: '',
    fileData: '',
    notes: '',
    verifyNow: true,
  });

  const [createdInvoice, setCreatedInvoice] = useState<any>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerBufferRef = useRef<{ buf: string; lastTime: number }>({ buf: '', lastTime: 0 });

  const today = new Date().toISOString().slice(0, 10);

  const loadData = async () => {
    setLoading(true);
    try {
      const [meds, custs, rxs] = await Promise.all([
        apiRequest('/api/medicines'),
        apiRequest('/api/customers'),
        apiRequest('/api/prescriptions'),
      ]);
      setMedicines(meds);
      setCustomers(custs);
      setPrescriptions(rxs);
      const walkin = custs.find((c: any) => c.mobile === '0000000000') || custs[0];
      if (walkin && !customerId) setCustomerId(String(walkin.id));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const addBatchToCart = (med: any, batch: any) => {
    if (batch.expiry_date <= today) {
      toast.error(`Blocked: Batch ${batch.batch_number} of ${med.name} expired on ${batch.expiry_date}`);
      return;
    }
    if (batch.available_qty <= 0) {
      toast.error(`Batch ${batch.batch_number} is out of stock`);
      return;
    }

    setCart((prev) => {
      const key = `${med.id}-${batch.id}`;
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        if (existing.quantity + 1 > batch.available_qty) {
          toast.error(`Only ${batch.available_qty} units available in batch ${batch.batch_number}`);
          return prev;
        }
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key,
          medicineId: med.id,
          medicineName: med.name,
          hsnCode: med.hsn_code,
          gstPercentage: Number(med.gst_percentage),
          prescriptionRequired: Boolean(med.prescription_required),
          batchId: batch.id,
          batchNumber: batch.batch_number,
          expiryDate: batch.expiry_date,
          unitPrice: Number(batch.selling_price),
          mrp: Number(batch.mrp),
          maxQty: batch.available_qty,
          quantity: 1,
          discountPercent: 0,
        },
      ];
    });
  };

  const addMedicineFEFO = (med: any) => {
    const validBatches = (med.batches || [])
      .filter((b: any) => b.available_qty > 0 && b.expiry_date > today)
      .sort((a: any, b: any) => a.expiry_date.localeCompare(b.expiry_date));

    if (validBatches.length === 0) {
      const hasExpired = (med.batches || []).some((b: any) => b.available_qty > 0 && b.expiry_date <= today);
      toast.error(
        hasExpired
          ? `${med.name} only has expired batches remaining and is blocked from billing.`
          : `${med.name} is out of stock.`
      );
      return;
    }
    // Prefer FEFO batch that still has capacity beyond what's already in cart
    for (const b of validBatches) {
      const inCart = cart.find((c) => c.medicineId === med.id && c.batchId === b.id)?.quantity || 0;
      if (inCart < b.available_qty) {
        addBatchToCart(med, b);
        return;
      }
    }
    toast.error(`All sellable batches of ${med.name} are already maxed out in cart`);
  };

  const handleBarcodeLookup = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    try {
      const res = await apiRequest(`/api/medicines/barcode/${encodeURIComponent(clean)}`);
      if (!res.fefoBatches || res.fefoBatches.length === 0) {
        toast.error(
          res.hasExpiredStock
            ? `${res.medicine.name} has only expired stock and cannot be billed.`
            : `${res.medicine.name} is out of stock.`
        );
        return;
      }
      addBatchToCart(res.medicine, res.fefoBatches[0]);
      toast.success(`Scanned: ${res.medicine.name} (Batch ${res.fefoBatches[0].batch_number})`);
      setBarcodeInput('');
    } catch (err: any) {
      toast.error(err.message || `Barcode "${clean}" not found`);
    }
  };

  useEffect(() => {
    if (pendingBarcodeToAdd && !loading) {
      handleBarcodeLookup(pendingBarcodeToAdd);
      onClearPendingBarcode?.();
    }
  }, [pendingBarcodeToAdd, loading]);

  // Global USB Keyboard-Wedge Scanner Listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const now = Date.now();
      if (now - scannerBufferRef.current.lastTime > 90) {
        scannerBufferRef.current.buf = '';
      }
      scannerBufferRef.current.lastTime = now;
      if (e.key === 'Enter' && scannerBufferRef.current.buf.length >= 6) {
        const scanned = scannerBufferRef.current.buf;
        scannerBufferRef.current.buf = '';
        handleBarcodeLookup(scanned);
      } else if (e.key.length === 1) {
        scannerBufferRef.current.buf += e.key;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart]);

  // Camera BarcodeDetector support
  useEffect(() => {
    if (!cameraOpen) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let active = true;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const BarcodeDetectorCtor = (window as any).BarcodeDetector;
        if (!BarcodeDetectorCtor) {
          toast.error('Camera BarcodeDetector is unavailable in this browser. Use USB scanner or manual barcode entry.');
          return;
        }
        const detector = new BarcodeDetectorCtor({ formats: ['ean_13', 'code_128', 'ean_8', 'upc_a'] });
        const tick = async () => {
          if (!active || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              setCameraOpen(false);
              handleBarcodeLookup(codes[0].rawValue);
              return;
            }
          } catch {
            // ignore frame detection errors
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        toast.error('Unable to access camera. Check permissions or use a USB scanner.');
        setCameraOpen(false);
      }
    };

    startCamera();
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOpen]);

  // Totals & GST calculation matching server logic
  const totals = useMemo(() => {
    let grossSubtotal = 0;
    let itemDiscountTotal = 0;
    let netBeforeBill = 0;
    const lineCalcs = cart.map((line) => {
      const gross = line.quantity * line.unitPrice;
      const itemDisc = Number(((gross * line.discountPercent) / 100).toFixed(2));
      const net = Number((gross - itemDisc).toFixed(2));
      grossSubtotal += gross;
      itemDiscountTotal += itemDisc;
      netBeforeBill += net;
      return { ...line, gross, itemDisc, net };
    });

    const billDisc = Math.min(Math.max(0, Number(billDiscount || 0)), netBeforeBill);
    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    lineCalcs.forEach((l) => {
      const share = netBeforeBill > 0 ? (l.net / netBeforeBill) * billDisc : 0;
      const taxable = Math.max(0, l.net - share);
      const gst = Number(((taxable * l.gstPercentage) / 100).toFixed(2));
      if (isInterstate) {
        igst += gst;
      } else {
        const c = Number((gst / 2).toFixed(2));
        cgst += c;
        sgst += Number((gst - c).toFixed(2));
      }
    });

    const totalGst = Number((cgst + sgst + igst).toFixed(2));
    const exactGrand = Number((netBeforeBill - billDisc + totalGst).toFixed(2));
    const grandTotal = Math.round(exactGrand);
    const roundOff = Number((grandTotal - exactGrand).toFixed(2));

    return {
      grossSubtotal: Number(grossSubtotal.toFixed(2)),
      itemDiscountTotal: Number(itemDiscountTotal.toFixed(2)),
      billDiscount: Number(billDisc.toFixed(2)),
      cgst: Number(cgst.toFixed(2)),
      sgst: Number(sgst.toFixed(2)),
      igst: Number(igst.toFixed(2)),
      totalGst,
      roundOff,
      grandTotal,
    };
  }, [cart, billDiscount, isInterstate]);

  const requiresRx = cart.some((c) => c.prescriptionRequired);
  const verifiedPrescriptions = prescriptions.filter((p) => p.status === 'VERIFIED');
  const pendingPrescriptions = prescriptions.filter((p) => p.status === 'PENDING');

  const handleCustomerChange = (newCustomerId: string) => {
    setCustomerId(newCustomerId);
    const matchingRx = verifiedPrescriptions.find((p) => String(p.customer_id) === newCustomerId);
    if (matchingRx) {
      setPrescriptionId(String(matchingRx.id));
    }
  };

  const handleRxFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Prescription file must be under 2 MB');
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      toast.error('Only PNG, JPEG, WEBP, or PDF files are accepted');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRxForm((f) => ({
        ...f,
        fileName: file.name,
        fileMime: file.type,
        fileData: String(reader.result || ''),
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleQuickCreateRx = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCustomerId = Number(customerId || customers[0]?.id);
    if (!targetCustomerId) {
      toast.error('Select a customer first');
      return;
    }
    try {
      const created = await apiRequest('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          customerId: targetCustomerId,
          doctorName: rxForm.doctorName,
          hospitalName: rxForm.hospitalName,
          issueDate: rxForm.issueDate,
          fileName: rxForm.fileName,
          fileMime: rxForm.fileMime,
          fileData: rxForm.fileData,
          notes: rxForm.notes,
        }),
      });

      if (canVerifyRx && rxForm.verifyNow) {
        await apiRequest(`/api/prescriptions/${created.id}/verify`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'VERIFIED' }),
        });
        toast.success(`Prescription ${created.prescription_number} verified and linked to bill`);
        const refreshedRxs = await apiRequest('/api/prescriptions');
        setPrescriptions(refreshedRxs);
        setPrescriptionId(String(created.id));
      } else {
        toast.success(`Prescription ${created.prescription_number} uploaded. A pharmacist must verify it before billing.`);
        const refreshedRxs = await apiRequest('/api/prescriptions');
        setPrescriptions(refreshedRxs);
      }

      setRxModalOpen(false);
      setRxForm({
        doctorName: '',
        hospitalName: '',
        issueDate: new Date().toISOString().slice(0, 10),
        fileName: '',
        fileMime: '',
        fileData: '',
        notes: '',
        verifyNow: true,
      });
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleQuickVerifyPending = async (rxId: number) => {
    try {
      await apiRequest(`/api/prescriptions/${rxId}/verify`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'VERIFIED' }),
      });
      const refreshedRxs = await apiRequest('/api/prescriptions');
      setPrescriptions(refreshedRxs);
      setPrescriptionId(String(rxId));
      toast.success('Pending prescription verified and linked');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleWalkInSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest('/api/customers', {
        method: 'POST',
        body: JSON.stringify(walkInForm),
      });
      setCustomers((prev) => [...prev, created]);
      setCustomerId(String(created.id));
      setWalkInOpen(false);
      setWalkInForm({ fullName: '', mobile: '', address: '' });
      toast.success('Customer registered and selected');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast.error('Add at least one medicine to the bill');
      return;
    }
    if (requiresRx && !prescriptionId) {
      toast.error('Cart contains Schedule H medicine(s). Select a verified prescription before billing.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        customerId: customerId ? Number(customerId) : null,
        prescriptionId: prescriptionId ? Number(prescriptionId) : null,
        billDiscountAmount: Number(billDiscount || 0),
        isInterstate,
        paymentMethod,
        paidAmount: paymentMethod === 'PARTIAL' ? Number(paidAmountInput || 0) : totals.grandTotal,
        paymentReference: paymentRef,
        items: cart.map((c) => ({
          medicineId: c.medicineId,
          batchId: c.batchId,
          quantity: c.quantity,
          discountPercent: c.discountPercent,
        })),
      };

      const sale = await apiRequest('/api/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const fullInvoice = await apiRequest(`/api/sales/${sale.id}`);
      setCreatedInvoice(fullInvoice);
      setCart([]);
      setBillDiscount('0');
      setPaidAmountInput('');
      setPaymentRef('');
      setPrescriptionId('');
      toast.success(`Invoice ${sale.invoice_number} generated!`);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleWhatsAppShare = async () => {
    if (!createdInvoice) return;
    const { sale, store } = createdInvoice;
    const phone = sale.customer_mobile && sale.customer_mobile !== '0000000000' ? sale.customer_mobile : '';
    if (!phone) {
      toast.error('Customer has no mobile number. Select or register a customer with a phone number to share via WhatsApp.');
      return;
    }
    const msg = `Hello ${sale.customer_name}, thank you for visiting ${store?.store_name || 'our pharmacy'}. Invoice ${sale.invoice_number} for ${formatINR(sale.grand_total)} (Paid: ${formatINR(sale.paid_amount)}, Due: ${formatINR(sale.due_amount)}) has been generated.`;
    try {
      const res = await apiRequest('/api/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({
          customerId: sale.customer_id,
          phone,
          message: msg,
          messageType: 'INVOICE',
        }),
      });
      if (res.mode === 'CLOUD_API') {
        toast.success('Invoice sent via WhatsApp Business Cloud API');
      } else if (res.fallbackUrl) {
        const cleanUrl = res.fallbackUrl;
        toast.info('Opening WhatsApp Click-to-Chat link (API token not configured)');
        const a = document.createElement('a');
        a.href = cleanUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const filteredMeds = medicines.filter((m) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.generic_name.toLowerCase().includes(q) ||
      m.brand_name.toLowerCase().includes(q) ||
      m.barcode.toLowerCase().includes(q)
    );
  });

  if (loading) return <PageLoader label="Loading POS terminal..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">POS Billing & GST Checkout</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            FEFO automatic batch selection, USB/camera barcode scanning, GST split, and thermal printing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBarcodeLookup(barcodeInput);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <Input
                className="pl-9 w-56 font-mono text-xs"
                placeholder="Scan or enter barcode..."
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" size="sm">Scan</Button>
          </form>
          <Button variant="outline" size="sm" onClick={() => setCameraOpen(true)}>
            <Camera className="w-3.5 h-3.5" /> Camera
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 no-print">
        {/* Left: Medicine Picker */}
        <Card className="xl:col-span-5 flex flex-col overflow-hidden max-h-[75vh]">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <Input
                className="pl-9"
                placeholder="Search medicine by name, salt, or barcode..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto flex-1">
            {filteredMeds.map((med) => {
              const validBatches = (med.batches || []).filter((b: any) => b.available_qty > 0 && b.expiry_date > today);
              const fefo = validBatches[0];
              return (
                <div key={med.id} className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{med.name}</p>
                        {Boolean(med.prescription_required) && <StatusLabel tone="sky">Rx</StatusLabel>}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {med.generic_name} · GST {med.gst_percentage}% · Barcode {med.barcode}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={fefo ? 'primary' : 'outline'}
                      disabled={!fefo}
                      onClick={() => addMedicineFEFO(med)}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {fefo ? 'Add FEFO' : 'Unavailable'}
                    </Button>
                  </div>

                  {/* Batch chips so staff can also pick specific non-expired batch */}
                  {med.batches?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {med.batches.map((b: any) => {
                        const isExpired = b.expiry_date <= today;
                        const isEmpty = b.available_qty <= 0;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            disabled={isExpired || isEmpty}
                            onClick={() => addBatchToCart(med, b)}
                            className={`text-[11px] font-mono px-2 py-1 rounded border transition-colors ${
                              isExpired
                                ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 cursor-not-allowed line-through'
                                : isEmpty
                                ? 'border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed'
                                : 'border-slate-200 dark:border-slate-700 hover:border-sky-500 text-slate-700 dark:text-slate-300 cursor-pointer'
                            }`}
                          >
                            {b.batch_number} · Exp {b.expiry_date} · Qty {b.available_qty} · {formatINR(b.selling_price)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        {/* Right: Active Invoice Cart & Checkout */}
        <Card className="xl:col-span-7 flex flex-col overflow-hidden">
          {/* Customer & Prescription Bar */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/70 dark:bg-slate-800/30">
            <div>
              <FieldLabel>Customer</FieldLabel>
              <div className="flex gap-2">
                <Select value={customerId} onChange={(e) => handleCustomerChange(e.target.value)}>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.mobile === '0000000000' ? 'Walk-in' : c.mobile})
                    </option>
                  ))}
                </Select>
                <Button type="button" variant="outline" onClick={() => setWalkInOpen(true)} title="Quick Add Walk-in Customer">
                  <UserPlus className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div>
              <FieldLabel required={requiresRx}>
                Prescription {requiresRx ? '(Required for Schedule H items)' : '(Optional)'}
              </FieldLabel>
              <div className="flex gap-2">
                <Select value={prescriptionId} onChange={(e) => setPrescriptionId(e.target.value)}>
                  <option value="">-- Select Verified Prescription --</option>
                  {verifiedPrescriptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.prescription_number} · {p.customer_name} ({p.doctor_name})
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRxModalOpen(true)}
                  title="Add & Verify Prescription"
                >
                  <ClipboardCheck className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          {requiresRx && !prescriptionId && (
            <div className="mx-4 mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Cart contains Schedule H medicine(s). Select a verified prescription above or add one now before billing.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button type="button" size="sm" variant="outline" onClick={() => setRxModalOpen(true)}>
                  <Plus className="w-3.5 h-3.5" /> {canVerifyRx ? 'Add & Verify Rx' : 'Upload Rx'}
                </Button>
                {canVerifyRx && pendingPrescriptions.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="emerald"
                    onClick={() => handleQuickVerifyPending(pendingPrescriptions[0].id)}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verify & Link {pendingPrescriptions[0].prescription_number}
                  </Button>
                )}
                {!canVerifyRx && onNavigate && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('prescriptions')}>
                    Open Prescriptions
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Cart Table */}
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-3 py-2.5 font-medium">Item / Batch</th>
                  <th className="text-right px-3 py-2.5 font-medium">Rate</th>
                  <th className="text-center px-3 py-2.5 font-medium">Qty</th>
                  <th className="text-right px-3 py-2.5 font-medium">Disc%</th>
                  <th className="text-right px-3 py-2.5 font-medium">GST%</th>
                  <th className="text-right px-3 py-2.5 font-medium">Net+GST</th>
                  <th className="px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cart.map((line) => {
                  const gross = line.quantity * line.unitPrice;
                  const net = gross * (1 - line.discountPercent / 100);
                  const lineTotal = net * (1 + line.gstPercentage / 100);
                  return (
                    <tr key={line.key}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <span>{line.medicineName}</span>
                          {line.prescriptionRequired && <StatusLabel tone="sky">Rx</StatusLabel>}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          Batch {line.batchNumber} · Exp {line.expiryDate}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(line.unitPrice)}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((p) =>
                                p.map((l) => (l.key === line.key ? { ...l, quantity: Math.max(1, l.quantity - 1) } : l))
                              )
                            }
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={line.maxQty}
                            value={line.quantity}
                            onChange={(e) => {
                              const val = Math.min(line.maxQty, Math.max(1, Number(e.target.value) || 1));
                              setCart((p) => p.map((l) => (l.key === line.key ? { ...l, quantity: val } : l)));
                            }}
                            className="w-12 text-center font-mono border border-slate-200 dark:border-slate-700 rounded py-1 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCart((p) =>
                                p.map((l) =>
                                  l.key === line.key ? { ...l, quantity: Math.min(line.maxQty, l.quantity + 1) } : l
                                )
                              )
                            }
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={line.discountPercent}
                          onChange={(e) => {
                            const disc = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            setCart((p) => p.map((l) => (l.key === line.key ? { ...l, discountPercent: disc } : l)));
                          }}
                          className="w-12 text-right font-mono border border-slate-200 dark:border-slate-700 rounded py-1 px-1 bg-white dark:bg-slate-900"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{line.gstPercentage}%</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatINR(lineTotal)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setCart((p) => p.filter((l) => l.key !== line.key))}
                          className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {cart.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center text-sm text-slate-400">
                      Cart is empty. Search a medicine or scan a barcode to start billing.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Payment & Tax Summary */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <FieldLabel>Bill Discount (Rs.)</FieldLabel>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  value={billDiscount}
                  onChange={(e) => setBillDiscount(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel>Payment Method</FieldLabel>
                <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)}>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Debit / Credit Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="PARTIAL">Partial Payment (Credit)</option>
                </Select>
              </div>
              {paymentMethod === 'PARTIAL' ? (
                <div>
                  <FieldLabel>Paid Now (Rs.)</FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    max={totals.grandTotal}
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              ) : (
                <div>
                  <FieldLabel>Payment Ref / Note</FieldLabel>
                  <Input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="UPI Ref / Last 4 digits" />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInterstate}
                    onChange={(e) => setIsInterstate(e.target.checked)}
                  />
                  <span>Inter-State Supply (apply IGST instead of CGST + SGST)</span>
                </label>
                <div className="font-mono tabular-nums flex flex-wrap gap-3 text-slate-500 dark:text-slate-400">
                  <span>Subtotal: {formatINR(totals.grossSubtotal)}</span>
                  <span>Discounts: -{formatINR(totals.itemDiscountTotal + totals.billDiscount)}</span>
                  {isInterstate ? (
                    <span>IGST: {formatINR(totals.igst)}</span>
                  ) : (
                    <>
                      <span>CGST: {formatINR(totals.cgst)}</span>
                      <span>SGST: {formatINR(totals.sgst)}</span>
                    </>
                  )}
                  <span>Round Off: {totals.roundOff >= 0 ? `+${totals.roundOff}` : totals.roundOff}</span>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="text-xs text-slate-500">Grand Total</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(totals.grandTotal)}
                  </p>
                </div>
                <Button variant="emerald" size="lg" disabled={submitting || cart.length === 0} onClick={handleCheckout}>
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? 'Generating...' : 'Complete & Print Bill'}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Quick Walk-In Customer Modal */}
      <Modal open={walkInOpen} onClose={() => setWalkInOpen(false)} title="Add Customer" maxWidth="max-w-md">
        <form onSubmit={handleWalkInSave} className="space-y-3">
          <div>
            <FieldLabel required>Full Name</FieldLabel>
            <Input required value={walkInForm.fullName} onChange={(e) => setWalkInForm({ ...walkInForm, fullName: e.target.value })} />
          </div>
          <div>
            <FieldLabel required>Mobile Number</FieldLabel>
            <Input required value={walkInForm.mobile} onChange={(e) => setWalkInForm({ ...walkInForm, mobile: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Address</FieldLabel>
            <Input value={walkInForm.address} onChange={(e) => setWalkInForm({ ...walkInForm, address: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setWalkInOpen(false)}>Cancel</Button>
            <Button type="submit">Save & Select</Button>
          </div>
        </form>
      </Modal>

      {/* Quick Add & Verify Prescription Modal */}
      <Modal
        open={rxModalOpen}
        onClose={() => setRxModalOpen(false)}
        title="Add Prescription for Current Bill"
        subtitle={
          customers.find((c) => String(c.id) === customerId)?.full_name
            ? `Patient: ${customers.find((c) => String(c.id) === customerId)?.full_name}`
            : 'Attach a valid doctor prescription for Schedule H dispensing'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleQuickCreateRx} className="space-y-3">
          <div>
            <FieldLabel required>Prescribing Doctor Name</FieldLabel>
            <Input
              required
              placeholder="Dr. Ananya Kulkarni (MD)"
              value={rxForm.doctorName}
              onChange={(e) => setRxForm({ ...rxForm, doctorName: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Clinic / Hospital</FieldLabel>
              <Input
                placeholder="City Care Clinic"
                value={rxForm.hospitalName}
                onChange={(e) => setRxForm({ ...rxForm, hospitalName: e.target.value })}
              />
            </div>
            <div>
              <FieldLabel required>Issue Date</FieldLabel>
              <Input
                type="date"
                required
                value={rxForm.issueDate}
                onChange={(e) => setRxForm({ ...rxForm, issueDate: e.target.value })}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Prescription Image / PDF (Optional)</FieldLabel>
            <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs">
              <FileUp className="w-4 h-4 text-sky-600" />
              <span>{rxForm.fileName || 'Attach PNG, JPEG, WEBP, or PDF...'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={handleRxFileChange}
                className="hidden"
              />
            </label>
          </div>
          <div>
            <FieldLabel>Notes</FieldLabel>
            <Input
              placeholder="Dosage / verification notes"
              value={rxForm.notes}
              onChange={(e) => setRxForm({ ...rxForm, notes: e.target.value })}
            />
          </div>
          {canVerifyRx && (
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
              <input
                type="checkbox"
                checked={rxForm.verifyNow}
                onChange={(e) => setRxForm({ ...rxForm, verifyNow: e.target.checked })}
              />
              <span>Verify immediately ({user.roleName}) and link to this bill</span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRxModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="emerald">
              {canVerifyRx && rxForm.verifyNow ? 'Save, Verify & Link Rx' : 'Upload Prescription'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Camera Scanner Modal */}
      <Modal open={cameraOpen} onClose={() => setCameraOpen(false)} title="Camera Barcode Scanner" maxWidth="max-w-md">
        <div className="space-y-3">
          <video ref={videoRef} className="w-full rounded-lg bg-slate-900 aspect-video object-cover" muted playsInline />
          <p className="text-xs text-slate-500 text-center">Point the medicine barcode at the camera. Supported in Chromium-based browsers.</p>
        </div>
      </Modal>

      {/* Generated Invoice Modal (PDF, 58mm/80mm Thermal Print, WhatsApp Share) */}
      <Modal
        open={Boolean(createdInvoice)}
        onClose={() => setCreatedInvoice(null)}
        title={`Invoice ${createdInvoice?.sale?.invoice_number || ''}`}
        subtitle="Stock updated atomically. Print thermal receipt or download PDF."
        maxWidth="max-w-2xl"
      >
        {createdInvoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => generateInvoicePdf({ ...createdInvoice, format: 'A4' })}>
                <FileText className="w-3.5 h-3.5" /> A4 PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => generateInvoicePdf({ ...createdInvoice, format: '80mm' })}>
                <Printer className="w-3.5 h-3.5" /> 80mm Thermal PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => generateInvoicePdf({ ...createdInvoice, format: '58mm' })}>
                <Printer className="w-3.5 h-3.5" /> 58mm Thermal PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </Button>
              <Button size="sm" variant="emerald" onClick={handleWhatsAppShare}>
                <MessageCircle className="w-3.5 h-3.5" /> Share on WhatsApp
              </Button>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-xs space-y-2">
              <div className="flex justify-between font-bold text-sm">
                <span>{createdInvoice.store?.store_name}</span>
                <span>{createdInvoice.sale.invoice_number}</span>
              </div>
              <div className="text-slate-500">
                Customer: {createdInvoice.sale.customer_name} · {formatDate(createdInvoice.sale.sale_date)}
              </div>
              <div className="border-t border-dashed border-slate-300 dark:border-slate-700 pt-2 space-y-1">
                {createdInvoice.items.map((it: any) => (
                  <div key={it.id} className="flex justify-between">
                    <span>
                      {it.medicine_name} x{it.quantity} ({it.batch_number})
                    </span>
                    <span>{formatINR(it.total_amount)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-slate-300 dark:border-slate-700 pt-2 flex justify-between font-bold text-sm">
                <span>Grand Total (GST {formatINR(createdInvoice.sale.total_gst)})</span>
                <span>{formatINR(createdInvoice.sale.grand_total)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Paid ({createdInvoice.sale.payment_method}): {formatINR(createdInvoice.sale.paid_amount)}</span>
                <span>Due: {formatINR(createdInvoice.sale.due_amount)}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
