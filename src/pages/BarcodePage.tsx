import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Barcode, Printer, Search, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { formatINR } from '../lib/utils';
import { Button, Card, Input, PageLoader } from '../components/ui/primitives';

const BarcodeSvg: React.FC<{ value: string }> = ({ value }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (svgRef.current && value) {
      try {
        JsBarcode(svgRef.current, value, {
          format: 'CODE128',
          width: 1.6,
          height: 44,
          displayValue: true,
          fontSize: 11,
          margin: 4,
          background: '#ffffff',
          lineColor: '#0f172a',
        });
      } catch {
        // ignore invalid barcode format
      }
    }
  }, [value]);
  return <svg ref={svgRef} className="max-w-full" />;
};

export const BarcodePage: React.FC<{
  onSendToBilling: (barcode: string) => void;
}> = ({ onSendToBilling }) => {
  const [medicines, setMedicines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanInput, setScanInput] = useState('');
  const [scannedResult, setScannedResult] = useState<any>(null);
  const [labelCounts, setLabelCounts] = useState<Record<number, number>>({});

  useEffect(() => {
    apiRequest('/api/medicines')
      .then((res) => {
        setMedicines(res);
        const init: Record<number, number> = {};
        res.slice(0, 6).forEach((m: any) => (init[m.id] = 2));
        setLabelCounts(init);
      })
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, []);

  const lookupBarcode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    try {
      const res = await apiRequest(`/api/medicines/barcode/${encodeURIComponent(scanInput.trim())}`);
      setScannedResult(res);
      toast.success(`Matched: ${res.medicine.name}`);
    } catch (err: any) {
      toast.error(err.message);
      setScannedResult(null);
    }
  };

  if (loading) return <PageLoader label="Generating barcode catalog..." />;

  const printQueue = medicines.flatMap((m) =>
    Array.from({ length: Math.min(20, labelCounts[m.id] || 0) }).map((_, idx) => ({
      ...m,
      copyKey: `${m.id}-${idx}`,
      mrp: m.batches?.[0]?.mrp || m.batches?.[0]?.selling_price || 0,
    }))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Barcode Scanner & Label Printing</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            USB keyboard-wedge compatible scanner lookup, Code128 label generation, and printable sticker sheets.
          </p>
        </div>
        <Button onClick={() => window.print()} disabled={printQueue.length === 0}>
          <Printer className="w-4 h-4" /> Print {printQueue.length} Labels
        </Button>
      </div>

      {/* Scanner Lookup */}
      <Card className="p-5 no-print">
        <form onSubmit={lookupBarcode} className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[260px]">
            <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              className="pl-9 font-mono"
              placeholder="Scan with USB barcode scanner or type barcode (e.g. 8901234500011) and press Enter..."
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              autoFocus
            />
          </div>
          <Button type="submit">
            <Search className="w-4 h-4" /> Lookup Barcode
          </Button>
        </form>

        {scannedResult && (
          <div className="mt-4 p-4 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/30 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{scannedResult.medicine.name}</p>
              <p className="text-xs text-slate-500">
                {scannedResult.medicine.generic_name} · HSN {scannedResult.medicine.hsn_code} · Sellable batches: {scannedResult.fefoBatches.length}
              </p>
            </div>
            <Button variant="emerald" size="sm" onClick={() => onSendToBilling(scannedResult.medicine.barcode)}>
              <ShoppingCart className="w-4 h-4" /> Add Scanned Item to POS Bill
            </Button>
          </div>
        )}
      </Card>

      {/* Catalog Label Selector */}
      <Card className="overflow-hidden no-print">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Medicine Barcodes & Label Count</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
              <tr>
                <th className="text-left px-4 py-2.5">Medicine</th>
                <th className="text-left px-4 py-2.5">Barcode</th>
                <th className="text-right px-4 py-2.5">MRP</th>
                <th className="text-right px-4 py-2.5">Labels to Print</th>
                <th className="text-right px-4 py-2.5">POS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {medicines.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2.5 font-medium">{m.name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{m.barcode}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs">
                    {formatINR(m.batches?.[0]?.mrp || m.batches?.[0]?.selling_price || 0)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={labelCounts[m.id] || 0}
                      onChange={(e) => setLabelCounts({ ...labelCounts, [m.id]: Number(e.target.value) || 0 })}
                      className="w-16 text-right font-mono text-xs border border-slate-200 dark:border-slate-700 rounded py-1 px-2 bg-white dark:bg-slate-900"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => onSendToBilling(m.barcode)}>
                      Bill
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Printable Barcode Sticker Grid */}
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3 no-print">Printable Label Sheet Preview</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {printQueue.map((item) => (
            <div
              key={item.copyKey}
              className="p-3 bg-white text-slate-900 border border-slate-200 rounded-lg flex flex-col items-center text-center"
            >
              <p className="text-[11px] font-semibold truncate w-full">{item.name}</p>
              <p className="text-[10px] font-mono text-slate-500">MRP {formatINR(item.mrp)}</p>
              <div className="my-1">
                <BarcodeSvg value={item.barcode} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
