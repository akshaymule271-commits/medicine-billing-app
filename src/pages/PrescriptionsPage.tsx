import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, FileUp, Plus, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, hasModuleAccess, type AuthUser } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/utils';
import {
  Button,
  Card,
  FieldLabel,
  Input,
  Modal,
  PageLoader,
  Select,
  StatusLabel,
  Textarea,
} from '../components/ui/primitives';

export const PrescriptionsPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewItem, setViewItem] = useState<any>(null);

  const [form, setForm] = useState({
    customerId: '',
    doctorName: '',
    hospitalName: '',
    issueDate: new Date().toISOString().slice(0, 10),
    fileName: '',
    fileMime: '',
    fileData: '',
    notes: '',
  });

  const canCreate = hasModuleAccess(user, 'prescriptions', 'create');
  const canVerify = user.roleName === 'ADMIN' || user.roleName === 'PHARMACIST';

  const loadAll = async () => {
    setLoading(true);
    try {
      const [rxs, custs] = await Promise.all([apiRequest('/api/prescriptions'), apiRequest('/api/customers')]);
      setPrescriptions(rxs);
      setCustomers(custs);
      if (custs[0]) setForm((f) => ({ ...f, customerId: String(custs[0].id) }));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      setForm((f) => ({
        ...f,
        fileName: file.name,
        fileMime: file.type,
        fileData: String(reader.result || ''),
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({ ...form, customerId: Number(form.customerId) }),
      });
      toast.success('Prescription uploaded and queued for pharmacist review');
      setCreateOpen(false);
      setForm({
        customerId: customers[0]?.id ? String(customers[0].id) : '',
        doctorName: '',
        hospitalName: '',
        issueDate: new Date().toISOString().slice(0, 10),
        fileName: '',
        fileMime: '',
        fileData: '',
        notes: '',
      });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleVerify = async (id: number, status: 'VERIFIED' | 'REJECTED') => {
    try {
      await apiRequest(`/api/prescriptions/${id}/verify`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      toast.success(`Prescription marked as ${status}`);
      setViewItem(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <PageLoader label="Loading prescriptions..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Prescription Management & Verification</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload customer prescriptions (Image/PDF) and enforce pharmacist verification before dispensing Schedule H drugs.
          </p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Upload Prescription
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Rx Number</th>
                <th className="text-left px-4 py-3 font-medium">Patient / Customer</th>
                <th className="text-left px-4 py-3 font-medium">Prescribing Doctor</th>
                <th className="text-left px-4 py-3 font-medium">Issue Date</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-left px-4 py-3 font-medium">Reviewed By</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {prescriptions.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">{p.prescription_number}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{p.customer_name}</div>
                    <div className="text-xs text-slate-400">{p.customer_mobile}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium">{p.doctor_name}</div>
                    <div className="text-slate-400">{p.hospital_name || '-'}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{formatDate(p.issue_date)}</td>
                  <td className="px-4 py-3">
                    <StatusLabel tone={p.status === 'VERIFIED' ? 'emerald' : p.status === 'REJECTED' ? 'red' : 'amber'}>
                      {p.status}
                    </StatusLabel>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {p.verified_by_name ? `${p.verified_by_name} · ${formatDateTime(p.verified_at)}` : 'Awaiting review'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => setViewItem(p)}>
                      <Eye className="w-3.5 h-3.5" /> Inspect
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Upload Customer Prescription" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <FieldLabel required>Customer / Patient</FieldLabel>
            <Select required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>Doctor Name</FieldLabel>
              <Input required value={form.doctorName} onChange={(e) => setForm({ ...form, doctorName: e.target.value })} placeholder="Dr. S. Kulkarni" />
            </div>
            <div>
              <FieldLabel required>Issue Date</FieldLabel>
              <Input type="date" required value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
            </div>
          </div>
          <div>
            <FieldLabel>Clinic / Hospital Name</FieldLabel>
            <Input value={form.hospitalName} onChange={(e) => setForm({ ...form, hospitalName: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Upload Prescription Image or PDF (max 2MB)</FieldLabel>
            <label className="flex items-center gap-2 px-3 py-2.5 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs">
              <FileUp className="w-4 h-4 text-sky-600" />
              <span>{form.fileName || 'Choose PNG, JPEG, WEBP, or PDF...'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={handleFileChange} className="hidden" />
            </label>
          </div>
          <div>
            <FieldLabel>Dispensing Notes</FieldLabel>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Upload Prescription</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.prescription_number || 'Prescription Review'}
        subtitle={viewItem ? `${viewItem.customer_name} · ${viewItem.doctor_name}` : ''}
        maxWidth="max-w-2xl"
      >
        {viewItem && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg">
              <div><span className="text-slate-400">Hospital:</span> {viewItem.hospital_name || '-'}</div>
              <div><span className="text-slate-400">Issue Date:</span> {formatDate(viewItem.issue_date)}</div>
              <div className="col-span-2"><span className="text-slate-400">Notes:</span> {viewItem.notes || 'None'}</div>
            </div>

            {viewItem.file_data ? (
              viewItem.file_mime === 'application/pdf' ? (
                <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                  <p className="text-xs text-slate-500 mb-2">PDF Attachment: {viewItem.file_name}</p>
                  <a
                    href={viewItem.file_data}
                    download={viewItem.file_name || 'prescription.pdf'}
                    className="text-xs font-medium text-sky-600 hover:underline"
                  >
                    Download Attached PDF
                  </a>
                </div>
              ) : (
                <img
                  src={viewItem.file_data}
                  alt={viewItem.file_name || 'Uploaded prescription'}
                  className="max-h-80 mx-auto rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
                />
              )
            ) : (
              <p className="text-xs text-slate-400 text-center py-6 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                No file attachment uploaded for this prescription record.
              </p>
            )}

            {canVerify && (
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button variant="danger" size="sm" onClick={() => handleVerify(viewItem.id, 'REJECTED')}>
                  <XCircle className="w-4 h-4" /> Reject Prescription
                </Button>
                <Button variant="emerald" size="sm" onClick={() => handleVerify(viewItem.id, 'VERIFIED')}>
                  <CheckCircle2 className="w-4 h-4" /> Verify & Approve for Billing
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
