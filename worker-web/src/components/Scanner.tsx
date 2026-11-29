import { useEffect, useRef, useState } from 'react'
import type { Html5Qrcode as Html5QrcodeInstance } from 'html5-qrcode'
import { Barcode, Camera, CircleAlert, X } from 'lucide-react'

export function Scanner({ onScan, readerId = 'worker-barcode-reader' }: { onScan: (code: string) => void; readerId?: string }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const scanner = useRef<Html5QrcodeInstance | null>(null)
  const scanned = useRef(false)
  const elementId = readerId

  useEffect(() => {
    if (!open) return
    let active = true
    scanned.current = false
    const start = async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode')
        const instance = new Html5Qrcode(elementId, { verbose: false })
        scanner.current = instance
        await instance.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 150 }, aspectRatio: 1.4 },
          (decoded) => {
            if (scanned.current) return
            scanned.current = true
            onScan(decoded)
            setOpen(false)
          },
          () => undefined,
        )
      } catch {
        if (active) setError('Camera start nahi hua. Permission allow karein ya code manually enter karein.')
      }
    }
    void start()
    return () => {
      active = false
      const instance = scanner.current
      if (instance?.isScanning) void instance.stop().catch(() => undefined).finally(() => instance.clear())
      scanner.current = null
    }
  }, [open, onScan])

  return <div>
    <button onClick={() => { setError(''); setOpen(true) }} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-water-100 px-4 py-3.5 font-bold text-water-800">
      <Camera size={19} /> Open camera scanner
    </button>
    {error && <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-amber-800"><CircleAlert size={16} className="shrink-0" />{error}</p>}
    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-4">
        <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 font-black"><Barcode size={20} /> Scan code</div><button onClick={() => setOpen(false)} aria-label="Close scanner" className="rounded-xl p-2"><X /></button></div>
        <div id={elementId} className="min-h-64 overflow-hidden rounded-2xl bg-slate-100" />
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <p className="mt-3 text-center text-xs text-slate-500">Barcode ko frame ke andar rakhein.</p>
      </div>
    </div>}
  </div>
}
