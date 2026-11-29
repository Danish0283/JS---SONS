import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft, Barcode, BookOpen, Check, ChevronRight, CircleAlert, ClipboardList, CloudOff,
  LogOut, MapPin, Package, RefreshCw, Search, ShieldCheck, ShoppingBag, Wifi,
} from 'lucide-react'
import { api, extractHistory, extractProducts, replayQueue, submitOrQueue } from './api'
import { listQueuedEvents } from './db'
import type { Customer, Product, ScanAction, ScanHistoryItem } from './types'
import { Scanner } from './components/Scanner'

type WorkerSession = { name: string }
type CheckedUnit = {
  code: string
  status: string
  warrantyExpiresAt?: string | null
  item?: { name?: string; type?: string; brand?: string | null; warrantyMonths?: number }
}

const routes = [
  { path: '/scan', label: 'Scan', icon: Barcode, hindi: 'स्कैन' },
  { path: '/sell', label: 'Sell', icon: ShoppingBag, hindi: 'बिक्री' },
  { path: '/claim', label: 'Warranty Claim', icon: ShieldCheck, hindi: 'वारंटी' },
  { path: '/catalog', label: 'Catalog', icon: BookOpen, hindi: 'कैटलॉग' },
  { path: '/history', label: 'My History', icon: ClipboardList, hindi: 'इतिहास' },
]

function loadSession(): WorkerSession | null {
  try { return JSON.parse(localStorage.getItem('worker-session') || 'null') as WorkerSession | null } catch { return null }
}

function App() {
  const [worker, setWorker] = useState<WorkerSession | null>(loadSession)
  const [pending, setPending] = useState(0)
  const [queueStatus, setQueueStatus] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const queryClient = useQueryClient()
  const reducedMotion = useReducedMotion()

  const refreshPending = async () => {
    const queued = await listQueuedEvents()
    setPending(queued.length)
    const unresolved = queued.find((event) => event.lastOutcome)
    setQueueStatus(unresolved ? `${unresolved.code}: ${unresolved.lastOutcome}` : '')
  }
  useEffect(() => {
    void refreshPending()
    const onOnline = () => {
      setOnline(true)
      void replayQueue().then(async (result) => {
        await refreshPending()
        if (result.synced) void queryClient.invalidateQueries()
      })
    }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    const timer = window.setInterval(() => {
      void refreshPending()
      if (navigator.onLine) void replayQueue().then(() => refreshPending())
    }, 30000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.clearInterval(timer)
    }
  }, [queryClient])

  const signOut = () => {
    localStorage.removeItem('worker-session')
    setWorker(null)
  }

  return (
    <div className="min-h-screen bg-water-50">
      <AnimatePresence mode="wait" initial={false}>
        {!worker ? (
          <motion.div key="login" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Login onLogin={(session) => {
              localStorage.setItem('worker-session', JSON.stringify(session))
              setWorker(session)
            }} />
          </motion.div>
        ) : (
          <motion.div key="app" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} className="mx-auto min-h-screen max-w-lg bg-water-50 pb-28">
            <header className="sticky top-0 z-30 border-b border-water-100 bg-water-50/95 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur">
              <div className="flex items-center justify-between">
                <Link to="/" className="flex items-center gap-2 font-black tracking-tight text-water-900" aria-label="JS and Sons home">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-water-600 text-white"><span className="text-sm">JS</span></span>
                  <span>JS &amp; Sons <span className="block text-xs font-medium text-slate-500">Worker Saathi</span></span>
                </Link>
                <div className="flex items-center gap-2">
                  <div className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold ${online ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                    {online ? <Wifi size={14} /> : <CloudOff size={14} />}
                    {online ? 'Online' : 'Offline'}
                  </div>
                  <button onClick={signOut} aria-label="Sign out" className="rounded-xl p-2 text-slate-500 hover:bg-water-100"><LogOut size={19} /></button>
                </div>
              </div>
            </header>
            {pending > 0 && (
              <button onClick={() => void replayQueue().then(() => refreshPending())} className="mx-4 mt-3 flex w-[calc(100%-2rem)] flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-sm font-bold text-amber-900">
                <CloudOff size={17} /> {pending} pending {pending === 1 ? 'action' : 'actions'} · Tap to sync <RefreshCw size={15} className="ml-auto" />
                {queueStatus && <span className="w-full pl-6 text-xs font-medium">{queueStatus}</span>}
              </button>
            )}
            <Routes>
              <Route path="/" element={<HomePage worker={worker} pending={pending} />} />
              <Route path="/scan" element={<ActionPage action="check" title="Product check" hindi="प्रोडक्ट चेक" refreshPending={refreshPending} />} />
              <Route path="/sell" element={<ActionPage action="sell" title="Record a sale" hindi="बिक्री दर्ज करें" refreshPending={refreshPending} />} />
              <Route path="/claim" element={<ActionPage action="claim" title="Warranty claim" hindi="वारंटी क्लेम" refreshPending={refreshPending} />} />
              <Route path="/replace" element={<ActionPage action="replace" title="Product replacement" hindi="प्रोडक्ट बदलें" refreshPending={refreshPending} />} />
              <Route path="/catalog" element={<CatalogPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <BottomNav />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Login({ onLogin }: { onLogin: (session: WorkerSession) => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => api.login(name.trim(), `+91${phone}`),
    onSuccess: (result) => onLogin({ name: result.worker?.name ?? result.name ?? name.trim() }),
    onError: () => setError('Login nahi hua. Admin se contact karein.'),
  })

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-[28px] bg-water-600 text-2xl font-black text-white shadow-card">JS</div>
        <p className="mb-1 text-sm font-bold uppercase tracking-[.18em] text-water-700">JS &amp; Sons</p>
        <h1 className="text-3xl font-black text-water-900">Worker Saathi</h1>
        <p className="mt-2 text-slate-600">Apne naam aur mobile se login karein</p>
      </div>
      <form className="space-y-4 rounded-3xl bg-white p-5 shadow-card" onSubmit={(event) => {
        event.preventDefault()
        setError('')
        mutation.mutate()
      }}>
        <label className="block text-sm font-bold text-slate-700">पूरा नाम <span className="text-slate-400">/ Full name</span>
          <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-4 text-lg outline-none focus:border-water-600 focus:ring-2 focus:ring-water-100" placeholder="अपना नाम लिखें" />
        </label>
        <label className="block text-sm font-bold text-slate-700">मोबाइल नंबर <span className="text-slate-400">/ Mobile number</span>
          <div className="mt-2 flex rounded-2xl border border-slate-200 focus-within:border-water-600 focus-within:ring-2 focus-within:ring-water-100">
            <span className="flex items-center border-r border-slate-200 px-4 font-bold text-slate-600">+91</span>
            <input required inputMode="numeric" autoComplete="tel-national" maxLength={10} pattern="[0-9]{10}" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} className="min-w-0 flex-1 rounded-r-2xl px-4 py-4 text-lg tracking-wider outline-none" placeholder="10 digit number" />
          </div>
        </label>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-3 text-sm font-bold text-red-800">{error}</p>}
        <button disabled={mutation.isPending || phone.length !== 10 || !name.trim()} className="w-full rounded-2xl bg-water-600 px-4 py-4 text-lg font-black text-white shadow-card disabled:opacity-50">
          {mutation.isPending ? 'Logging in…' : 'लॉगिन करें · Login'}
        </button>
        <p className="text-center text-xs text-slate-500">Login cookie browser mein 30 din tak active rahegi.</p>
      </form>
    </main>
  )
}

function HomePage({ worker, pending }: { worker: WorkerSession; pending: number }) {
  const navigate = useNavigate()
  return (
    <main className="space-y-5 px-4 pt-5">
      <section className="overflow-hidden rounded-[28px] bg-gradient-to-br from-water-700 to-water-600 p-5 text-white shadow-card">
        <p className="text-sm font-semibold text-white/75">Namaste / नमस्ते</p>
        <h1 className="mt-1 text-2xl font-black">{worker.name}</h1>
        <p className="mt-2 text-sm text-white/80">Aaj ka kaam shuru karein</p>
        {pending > 0 && <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-2 text-sm font-bold"><CloudOff size={16} /> {pending} pending sync</div>}
      </section>
      <div className="grid grid-cols-2 gap-3">
        <ActionTile to="/scan" icon={<Barcode />} title="Scan / Check" subtitle="प्रोडक्ट जांचें" primary />
        <ActionTile to="/sell" icon={<ShoppingBag />} title="Sell product" subtitle="बिक्री दर्ज करें" />
        <ActionTile to="/claim" icon={<ShieldCheck />} title="Warranty claim" subtitle="वारंटी क्लेम" />
        <ActionTile to="/replace" icon={<RefreshCw />} title="Replace item" subtitle="प्रोडक्ट बदलें" />
        <ActionTile to="/catalog" icon={<BookOpen />} title="Product catalog" subtitle="कैटलॉग देखें" />
        <ActionTile to="/history" icon={<ClipboardList />} title="My history" subtitle="मेरे रिकॉर्ड" />
      </div>
      <section className="rounded-3xl border border-water-100 bg-white p-4">
        <div className="flex items-center gap-2 font-bold"><MapPin size={18} className="text-water-600" /> Field tip</div>
        <p className="mt-2 text-sm leading-6 text-slate-600">Scan ke waqt location share karein. Network na ho tab bhi action save hoga aur online aate hi sync hoga.</p>
      </section>
      <button onClick={() => navigate('/scan')} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-water-600 p-4 text-lg font-black text-white">
        <Barcode /> Naya scan shuru karein <ChevronRight />
      </button>
    </main>
  )
}

function ActionTile({ to, icon, title, subtitle, primary = false }: { to: string; icon: React.ReactNode; title: string; subtitle: string; primary?: boolean }) {
  return <Link to={to} className={`flex min-h-36 flex-col justify-between rounded-3xl p-4 shadow-card active:scale-[.98] ${primary ? 'bg-water-600 text-white' : 'bg-white text-water-900'}`}>
    <span className={`grid h-11 w-11 place-items-center rounded-2xl ${primary ? 'bg-white/15' : 'bg-water-100 text-water-700'}`}>{icon}</span>
    <span><span className="block text-base font-black">{title}</span><span className={`mt-1 block text-xs ${primary ? 'text-white/75' : 'text-slate-500'}`}>{subtitle}</span></span>
  </Link>
}

function BottomNav() {
  const location = useLocation()
  const items = routes
  return (
    <nav className="safe-bottom fixed bottom-0 left-1/2 z-40 grid w-full max-w-lg -translate-x-1/2 grid-cols-5 border-t border-water-100 bg-white/95 px-1 pt-2 backdrop-blur">
      {items.map(({ path, label, hindi, icon: Icon }) => {
        const active = location.pathname === path
        return <Link key={path} to={path} className={`flex min-w-0 flex-col items-center gap-1 rounded-xl py-1.5 text-center ${active ? 'text-water-700' : 'text-slate-500'}`}>
          <span className={`grid h-8 w-10 place-items-center rounded-xl ${active ? 'bg-water-100' : ''}`}><Icon size={20} /></span>
          <span className="truncate text-[10px] font-bold leading-tight">{label}</span>
          <span className="truncate text-[9px] leading-none">{hindi}</span>
        </Link>
      })}
    </nav>
  )
}

function ActionPage({ action, title, hindi, refreshPending }: { action: ScanAction; title: string; hindi: string; refreshPending: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [replacementCode, setReplacementCode] = useState('')
  const [note, setNote] = useState('')
  const [customer, setCustomer] = useState<Customer>({ name: '', phone: '', address: '' })
  const [checkedUnit, setCheckedUnit] = useState<CheckedUnit | null>(null)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [location, setLocation] = useState<{ latitude: number; longitude: number }>()
  const [locationMessage, setLocationMessage] = useState('Location not requested')
  const locationRequested = useRef(false)
  const queryClient = useQueryClient()
  const readReplacementCode = useCallback((value: string) => setReplacementCode(value), [])

  const askLocation = () => {
    if (locationRequested.current) return
    locationRequested.current = true
    if (!navigator.geolocation) { setLocationMessage('Location unavailable; continuing without it'); return }
    setLocationMessage('Getting location…')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({ latitude: pos.coords.latitude, longitude: pos.coords.longitude })
        setLocationMessage('Location attached')
      },
      () => setLocationMessage('Location denied; continuing without it'),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    )
  }
  useEffect(() => { askLocation() }, [])

  const submit = async () => {
    const trimmedCode = code.trim()
    if (!trimmedCode) { setFeedback({ ok: false, text: 'Product code enter ya scan karein.' }); return }
    if (action === 'sell' && (!customer.name.trim() || customer.phone.replace(/\D/g, '').length !== 10 || !customer.address.trim())) {
      setFeedback({ ok: false, text: 'Sale ke liye customer name, 10 digit phone aur address zaroori hai.' }); return
    }
    if (action === 'claim' && !note.trim()) { setFeedback({ ok: false, text: 'Warranty claim ke liye issue note likhein.' }); return }
    if (action === 'replace' && !replacementCode.trim()) { setFeedback({ ok: false, text: 'Defective code aur replacement in-stock code dono enter karein.' }); return }
    setBusy(true)
    setFeedback(null)
    try {
      const result = await submitOrQueue(action, trimmedCode, {
        note: note.trim() || undefined,
        customer: action === 'sell' ? { ...customer, phone: customer.phone.replace(/\D/g, '') } : undefined,
        replacementForCode: action === 'replace' ? replacementCode.trim() : undefined,
      }, location)
      const response = result.queued ? null : result.response
      const unit = response && typeof response === 'object' && 'unit' in response
        ? (response as { unit?: CheckedUnit }).unit
        : undefined
      setCheckedUnit(action === 'check' && unit ? unit : null)
      setFeedback({ ok: true, text: result.queued ? 'Saved offline. Online hote hi sync hoga.' : 'Action successfully record ho gaya.' })
      setCode('')
      setReplacementCode('')
      setNote('')
      setCustomer({ name: '', phone: '', address: '' })
      await refreshPending()
      await queryClient.invalidateQueries()
      if (navigator.vibrate) navigator.vibrate(result.queued ? [70, 40, 70] : 100)
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : 'Action failed. Dobara try karein.' })
      if (navigator.vibrate) navigator.vibrate([150, 70, 150])
    } finally { setBusy(false) }
  }

  const readCode = useCallback((value: string) => {
    setCode(value)
    setCheckedUnit(null)
    setFeedback({ ok: true, text: 'Code scan ho gaya. Details check karke submit karein.' })
    if (navigator.vibrate) navigator.vibrate(60)
  }, [])

  return (
    <main className="space-y-4 px-4 pt-5">
      <PageTitle title={title} hindi={hindi} />
      <div className="rounded-3xl bg-white p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <div><h2 className="font-black">Scan barcode</h2><p className="text-sm text-slate-500">Camera ya code manually enter karein</p></div>
          <button onClick={askLocation} className="flex items-center gap-1 rounded-full bg-water-50 px-3 py-2 text-xs font-bold text-water-700"><MapPin size={14} /> Location</button>
        </div>
        <Scanner onScan={readCode} />
        <p className="mt-2 text-xs text-slate-500">{locationMessage}</p>
        <label className="mt-3 block text-sm font-bold">Product code
          <input value={code} onChange={(e) => { setCode(e.target.value); setCheckedUnit(null) }} autoCapitalize="characters" className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-4 text-lg outline-none focus:border-water-600" placeholder="Barcode / serial number" />
        </label>
      </div>

      {action === 'check' && checkedUnit && <section className="rounded-3xl border border-water-100 bg-white p-4 shadow-card" aria-live="polite">
        <p className="text-xs font-bold uppercase tracking-wide text-water-700">Product details</p>
        <h2 className="mt-1 text-lg font-black text-water-900">{checkedUnit.item?.name ?? checkedUnit.code}</h2>
        <p className="mt-1 text-sm text-slate-600">{checkedUnit.item?.type ?? 'Item'} · {checkedUnit.code}</p>
        <p className="mt-2 text-sm font-bold">Status: <span className="capitalize">{checkedUnit.status.toLowerCase().replace(/_/g, ' ')}</span></p>
        {checkedUnit.item?.warrantyMonths !== undefined && <p className="mt-1 text-sm text-slate-600">Warranty: {checkedUnit.item.warrantyMonths} months</p>}
        {checkedUnit.warrantyExpiresAt && <p className="mt-1 text-sm text-slate-600">Warranty till: {formatIstDate(checkedUnit.warrantyExpiresAt)}</p>}
      </section>}
      {action === 'sell' && <CustomerFields customer={customer} setCustomer={setCustomer} />}
      {action === 'claim' && <NoteField value={note} onChange={setNote} label="Claim details / वारंटी समस्या" placeholder="Issue aur customer ne kya bataya?" />}
      {action === 'replace' && (
        <section className="space-y-3 rounded-3xl bg-white p-4 shadow-card">
          <p className="font-black">Replacement codes / दोनों कोड</p>
          <label className="block text-sm font-bold">Replacement in-stock product code
            <input value={replacementCode} onChange={(e) => setReplacementCode(e.target.value)} className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-4 outline-none focus:border-water-600" placeholder="Scan or enter new stock code" />
          </label>
          <Scanner readerId="replacement-barcode-reader" onScan={readReplacementCode} />
          <NoteField value={note} onChange={setNote} label="Optional note / नोट" placeholder="Replacement details" />
          <p className="text-xs leading-5 text-slate-500">Defective code is sent as code; replacement stock code is sent separately.</p>
        </section>
      )}
      {action === 'check' && <Link to="/replace" className="flex items-center justify-between rounded-2xl border border-water-200 bg-white px-4 py-3 text-sm font-bold text-water-700">Need replacement? / बदलना है? <ChevronRight size={18} /></Link>}
      {feedback && <div role="status" className={`flex gap-2 rounded-2xl p-4 text-sm font-bold ${feedback.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'}`}>
        {feedback.ok ? <Check size={18} className="shrink-0" /> : <CircleAlert size={18} className="shrink-0" />}{feedback.text}
      </div>}
      <button disabled={busy} onClick={() => void submit()} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-water-600 px-4 py-4 text-lg font-black text-white shadow-card disabled:opacity-60">
        {busy ? <RefreshCw className="animate-spin" /> : <Check />} {busy ? 'Saving…' : 'Submit / दर्ज करें'}
      </button>
      <p className="px-2 text-center text-xs text-slate-500">Offline action queue mein rahega; server sync response ke baad hi remove hoga.</p>
    </main>
  )
}

function CustomerFields({ customer, setCustomer }: { customer: Customer; setCustomer: (customer: Customer) => void }) {
  const update = (key: keyof Customer, value: string) => setCustomer({ ...customer, [key]: value })
  return <section className="space-y-3 rounded-3xl bg-white p-4 shadow-card">
    <h2 className="font-black">Customer details / ग्राहक जानकारी</h2>
    <label className="block text-sm font-bold">Customer name
      <input value={customer.name} onChange={(e) => update('name', e.target.value)} className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-water-600" placeholder="पूरा नाम" />
    </label>
    <label className="block text-sm font-bold">Customer phone
      <div className="mt-1 flex rounded-2xl border border-slate-200">
        <span className="border-r border-slate-200 px-3 py-3 text-sm font-bold text-slate-500">+91</span>
        <input inputMode="numeric" maxLength={10} value={customer.phone} onChange={(e) => update('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} className="min-w-0 flex-1 rounded-r-2xl px-3 outline-none" placeholder="10 digit number" />
      </div>
    </label>
    <label className="block text-sm font-bold">Customer address
      <textarea rows={2} value={customer.address} onChange={(e) => update('address', e.target.value)} className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-water-600" placeholder="पूरा पता" />
    </label>
  </section>
}

function NoteField({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder: string }) {
  return <label className="block rounded-3xl bg-white p-4 text-sm font-bold shadow-card">{label}
    <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 font-normal outline-none focus:border-water-600" placeholder={placeholder} />
  </label>
}

function CatalogPage() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const query = useQuery({ queryKey: ['catalog'], queryFn: api.catalog })
  const products = query.data ? extractProducts(query.data) : []
  const categories = useMemo(() => ['All', ...Array.from(new Set(products.map((p) => p.category).filter((v): v is string => Boolean(v))))], [products])
  const filtered = products.filter((p) => {
    const queryText = `${p.name ?? p.productName ?? ''} ${p.code ?? ''} ${p.category ?? ''} ${p.model ?? ''}`.toLowerCase()
    return queryText.includes(search.toLowerCase()) && (category === 'All' || p.category === category)
  })

  return <main className="space-y-4 px-4 pt-5">
    <PageTitle title="Product catalog" hindi="प्रोडक्ट कैटलॉग" />
    <div className="flex items-center gap-2 rounded-2xl bg-white px-4 shadow-card"><Search size={19} className="text-slate-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1 py-4 outline-none" placeholder="Search name, code, model…" /></div>
    <div className="flex gap-2 overflow-x-auto pb-1">{categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold ${category === item ? 'bg-water-600 text-white' : 'bg-white text-water-700'}`}>{item}</button>)}</div>
    {query.isLoading && <Loading label="Loading catalog…" />}
    {query.isError && <ErrorCard message="Catalog load nahi hua. Network check karke refresh karein." onRetry={() => void query.refetch()} />}
    {query.isSuccess && !filtered.length && <EmptyState icon={<Package />} title="No products found" subtitle="Search ya category filter badal kar dekhein." />}
    <div className="space-y-3">{filtered.map((product, index) => <ProductCard key={String(product.code ?? product.name ?? index)} product={product} />)}</div>
  </main>
}

function ProductCard({ product }: { product: Product }) {
  const name = product.name ?? product.productName ?? product.model ?? 'Product'
  const stock = product.stock ?? product.quantity
  return <article className="flex items-start gap-3 rounded-3xl bg-white p-4 shadow-card">
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-water-100 text-water-700"><Package size={21} /></span>
    <div className="min-w-0 flex-1">
      <h2 className="font-black">{name}</h2>
      {product.category && <p className="mt-1 text-xs text-slate-500">{product.category}{product.model ? ` · ${product.model}` : ''}</p>}
      {product.code && <p className="mt-2 break-all font-mono text-xs text-slate-600">Code: {product.code}</p>}
    </div>
    {stock !== undefined && <span className="shrink-0 rounded-full bg-water-50 px-2.5 py-1 text-xs font-bold text-water-700">Stock {String(stock)}</span>}
  </article>
}

function HistoryPage() {
  const [items, setItems] = useState<ScanHistoryItem[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const load = async (after?: string, append = false) => {
    setLoading(true)
    setError(false)
    try {
      const result = extractHistory(await api.history(after, 20))
      setItems((prev) => append ? [...prev, ...result.items] : result.items)
      setNextCursor(result.nextCursor)
      setCursor(after ?? null)
    } catch { setError(true) } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  return <main className="space-y-4 px-4 pt-5">
    <PageTitle title="My history" hindi="मेरे रिकॉर्ड" />
    {loading && !items.length && <Loading label="Loading history…" />}
    {error && <ErrorCard message="History load nahi hui. Dobara try karein." onRetry={() => void load(cursor ?? undefined, Boolean(cursor))} />}
    {!loading && !error && !items.length && <EmptyState icon={<ClipboardList />} title="No scans yet" subtitle="Aapke actions yahan dikhai denge." />}
    <div className="space-y-3">{items.map((item, index) => <HistoryCard key={`${item.code ?? 'item'}-${item.occurredAt ?? item.createdAt ?? index}`} item={item} />)}</div>
    {nextCursor && <button disabled={loading} onClick={() => void load(nextCursor, true)} className="w-full rounded-2xl border border-water-200 bg-white p-4 font-bold text-water-700 disabled:opacity-60">{loading ? 'Loading…' : 'Load more / और देखें'}</button>}
  </main>
}

function HistoryCard({ item }: { item: ScanHistoryItem }) {
  const timestamp = item.occurredAt ?? item.createdAt
  const date = timestamp ? formatIstDate(timestamp) : 'Date unavailable'
  const unit = item.unit && typeof item.unit === 'object' ? item.unit as Record<string, unknown> : undefined
  const product = unit?.item && typeof unit.item === 'object' ? unit.item as Record<string, unknown> : undefined
  const code = item.code ?? unit?.code
  const name = item.productName ?? product?.name
  const action = String(item.action ?? 'scan').toLowerCase()
  return <article className="rounded-3xl bg-white p-4 shadow-card">
    <div className="flex items-start justify-between gap-3">
      <div><p className="font-bold">{typeof name === 'string' ? name : 'Product action'}</p><p className="break-all font-mono text-xs text-slate-600">{typeof code === 'string' ? code : '—'}</p><p className="mt-1 text-xs text-slate-500">{date}</p></div>
      <span className="rounded-full bg-water-100 px-2.5 py-1 text-xs font-bold capitalize text-water-700">{action}</span>
    </div>
    {typeof item.message === 'string' && <p className="mt-3 text-sm text-slate-600">{item.message}</p>}
    {typeof item.note === 'string' && <p className="mt-2 text-sm text-slate-600">{item.note}</p>}
    {typeof item.customerName === 'string' && <p className="mt-2 text-xs text-slate-500">Customer: {item.customerName}</p>}
  </article>
}

function formatIstDate(timestamp: string) {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
}

function PageTitle({ title, hindi }: { title: string; hindi: string }) {
  const navigate = useNavigate()
  return <div className="flex items-center gap-3 pb-1">
    <button onClick={() => navigate(-1)} aria-label="Go back" className="grid h-10 w-10 place-items-center rounded-2xl bg-white text-water-700 shadow-card"><ArrowLeft size={20} /></button>
    <div><h1 className="text-xl font-black text-water-900">{title}</h1><p className="text-sm text-slate-500">{hindi}</p></div>
  </div>
}

function Loading({ label }: { label: string }) {
  return <div className="flex items-center justify-center gap-2 rounded-3xl bg-white p-8 text-sm font-semibold text-slate-500"><RefreshCw size={17} className="animate-spin" />{label}</div>
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="rounded-3xl bg-white p-5 text-center shadow-card"><p className="text-sm text-red-800">{message}</p><button onClick={onRetry} className="mt-3 rounded-xl bg-water-100 px-4 py-2 font-bold text-water-700">Retry / दोबारा</button></div>
}

function EmptyState({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return <div className="rounded-3xl bg-white px-5 py-10 text-center shadow-card"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-water-100 text-water-700">{icon}</span><h2 className="mt-3 font-black">{title}</h2><p className="mt-1 text-sm text-slate-500">{subtitle}</p></div>
}

export default App
