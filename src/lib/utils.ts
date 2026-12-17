import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { jsPDF } from 'jspdf';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): void {
  const escapeCell = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes('"') || str.includes(',') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportToExcel(filename: string, sheetTitle: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): void {
  const escXml = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const headerCells = headers.map((h) => `<Cell><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join('');
  const bodyRows = rows
    .map((r) => {
      const cells = r
        .map((val) => {
          const isNum = typeof val === 'number' && Number.isFinite(val);
          return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escXml(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escXml(sheetTitle.slice(0, 31))}">
  <Table>
   <Row>${headerCells}</Row>
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
  triggerDownload(blob, filename.endsWith('.xls') ? filename : `${filename}.xls`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface InvoicePdfPayload {
  sale: any;
  items: Array<any>;
  store: any;
  format: 'A4' | '80mm' | '58mm';
}

export function generateInvoicePdf({ sale, items, store, format }: InvoicePdfPayload): void {
  if (format === 'A4') {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    let y = 14;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(store?.store_name || 'MedLedger Care Pharmacy', 14, y);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    y += 5;
    doc.text(store?.address || '', 14, y);
    y += 4.5;
    doc.text(`Phone: ${store?.phone || ''}  |  GSTIN: ${store?.gstin || 'N/A'}  |  DL No: ${store?.drug_license_no || 'N/A'}`, 14, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('TAX INVOICE', 196, 14, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Invoice No: ${sale.invoice_number}`, 196, 20, { align: 'right' });
    doc.text(`Date: ${formatDateTime(sale.sale_date)}`, 196, 25, { align: 'right' });
    doc.text(`Status: ${sale.status} (${sale.payment_status})`, 196, 30, { align: 'right' });

    y += 8;
    doc.setDrawColor(200);
    doc.line(14, y, 196, y);
    y += 6;

    doc.setFont('helvetica', 'bold');
    doc.text(`Bill To: ${sale.customer_name || 'Walk-in Customer'}`, 14, y);
    doc.setFont('helvetica', 'normal');
    if (sale.customer_mobile && sale.customer_mobile !== '0000000000') {
      doc.text(`Mobile: ${sale.customer_mobile}`, 14, y + 4.5);
    }
    if (sale.prescription_number) {
      doc.text(`Rx: ${sale.prescription_number} (${sale.doctor_name || ''})`, 120, y);
    }

    y += 11;
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 4, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('#', 16, y);
    doc.text('Medicine / Batch / Exp', 23, y);
    doc.text('HSN', 96, y);
    doc.text('Qty', 114, y, { align: 'right' });
    doc.text('Rate', 132, y, { align: 'right' });
    doc.text('Disc%', 147, y, { align: 'right' });
    doc.text('GST%', 163, y, { align: 'right' });
    doc.text('Total', 194, y, { align: 'right' });

    y += 6;
    doc.setFont('helvetica', 'normal');
    items.forEach((it, idx) => {
      if (y > 260) {
        doc.addPage();
        y = 18;
      }
      doc.text(String(idx + 1), 16, y);
      doc.text(`${String(it.medicine_name).slice(0, 36)}`, 23, y);
      doc.setFontSize(7);
      doc.text(`Batch: ${it.batch_number}  Exp: ${it.expiry_date}`, 23, y + 3.5);
      doc.setFontSize(8);
      doc.text(String(it.hsn_code || ''), 96, y);
      doc.text(String(it.quantity), 114, y, { align: 'right' });
      doc.text(Number(it.unit_price).toFixed(2), 132, y, { align: 'right' });
      doc.text(`${Number(it.discount_percent || 0).toFixed(0)}%`, 147, y, { align: 'right' });
      doc.text(`${Number(it.gst_percentage).toFixed(0)}%`, 163, y, { align: 'right' });
      doc.text(Number(it.total_amount).toFixed(2), 194, y, { align: 'right' });
      y += 8.5;
    });

    y += 4;
    doc.line(14, y, 196, y);
    y += 6;
    const rightX = 194;
    const labelX = 140;
    doc.text('Subtotal:', labelX, y); doc.text(`Rs. ${Number(sale.subtotal).toFixed(2)}`, rightX, y, { align: 'right' }); y += 5;
    doc.text('Discounts:', labelX, y); doc.text(`- Rs. ${(Number(sale.item_discount_total) + Number(sale.bill_discount_amount)).toFixed(2)}`, rightX, y, { align: 'right' }); y += 5;
    if (sale.is_interstate) {
      doc.text('IGST:', labelX, y); doc.text(`Rs. ${Number(sale.igst_amount).toFixed(2)}`, rightX, y, { align: 'right' }); y += 5;
    } else {
      doc.text('CGST:', labelX, y); doc.text(`Rs. ${Number(sale.cgst_amount).toFixed(2)}`, rightX, y, { align: 'right' }); y += 5;
      doc.text('SGST:', labelX, y); doc.text(`Rs. ${Number(sale.sgst_amount).toFixed(2)}`, rightX, y, { align: 'right' }); y += 5;
    }
    doc.text('Round Off:', labelX, y); doc.text(`Rs. ${Number(sale.round_off).toFixed(2)}`, rightX, y, { align: 'right' }); y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Grand Total:', labelX, y); doc.text(`Rs. ${Number(sale.grand_total).toFixed(2)}`, rightX, y, { align: 'right' }); y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Paid (${sale.payment_method}): Rs. ${Number(sale.paid_amount).toFixed(2)}  |  Due: Rs. ${Number(sale.due_amount).toFixed(2)}`, 14, y);
    doc.save(`${sale.invoice_number}-A4.pdf`);
    return;
  }

  // Thermal 80mm or 58mm PDF
  const widthMm = format === '58mm' ? 58 : 80;
  const margin = 4;
  const usable = widthMm - margin * 2;
  const estHeight = 90 + items.length * 11;
  const doc = new jsPDF({ unit: 'mm', format: [widthMm, Math.max(130, estHeight)] });
  let y = 8;
  doc.setFont('courier', 'bold');
  doc.setFontSize(format === '58mm' ? 9 : 11);
  doc.text(store?.store_name || 'MedLedger Pharmacy', widthMm / 2, y, { align: 'center' });
  y += 4;
  doc.setFont('courier', 'normal');
  doc.setFontSize(format === '58mm' ? 6.5 : 7.5);
  doc.text(`GSTIN: ${store?.gstin || ''}`, widthMm / 2, y, { align: 'center' });
  y += 3.5;
  doc.text(`DL: ${store?.drug_license_no || ''}`, widthMm / 2, y, { align: 'center' });
  y += 4;
  doc.text('-'.repeat(format === '58mm' ? 30 : 42), margin, y);
  y += 4;
  doc.text(`Inv: ${sale.invoice_number}`, margin, y);
  y += 3.5;
  doc.text(`Date: ${formatDateTime(sale.sale_date)}`, margin, y);
  y += 3.5;
  doc.text(`Cust: ${sale.customer_name || 'Walk-in'}`, margin, y);
  y += 4;
  doc.text('-'.repeat(format === '58mm' ? 30 : 42), margin, y);
  y += 4;

  items.forEach((it) => {
    doc.setFont('courier', 'bold');
    doc.text(`${String(it.medicine_name).slice(0, format === '58mm' ? 24 : 34)}`, margin, y);
    y += 3.5;
    doc.setFont('courier', 'normal');
    doc.text(`${it.quantity} x ${Number(it.unit_price).toFixed(2)} (${it.batch_number})`, margin, y);
    doc.text(`${Number(it.total_amount).toFixed(2)}`, margin + usable, y, { align: 'right' });
    y += 4.5;
  });

  doc.text('-'.repeat(format === '58mm' ? 30 : 42), margin, y);
  y += 4;
  doc.text(`Subtotal:`, margin, y); doc.text(`${Number(sale.subtotal).toFixed(2)}`, margin + usable, y, { align: 'right' }); y += 3.5;
  doc.text(`GST Total:`, margin, y); doc.text(`${Number(sale.total_gst).toFixed(2)}`, margin + usable, y, { align: 'right' }); y += 3.5;
  doc.setFont('courier', 'bold');
  doc.setFontSize(format === '58mm' ? 9 : 10);
  doc.text(`TOTAL:`, margin, y); doc.text(`Rs.${Number(sale.grand_total).toFixed(2)}`, margin + usable, y, { align: 'right' }); y += 5;
  doc.setFont('courier', 'normal');
  doc.setFontSize(7);
  doc.text(`Paid: Rs.${Number(sale.paid_amount).toFixed(2)} | Due: Rs.${Number(sale.due_amount).toFixed(2)}`, margin, y);
  y += 5;
  doc.text('Get Well Soon!', widthMm / 2, y, { align: 'center' });
  doc.save(`${sale.invoice_number}-${format}.pdf`);
}
