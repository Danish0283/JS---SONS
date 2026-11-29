import { useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity, AlertTriangle, ArrowUpRight, BadgeCheck, BarChart3, Boxes,
  Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Download,
  Eye, EyeOff, FileBarChart, FileText, LayoutDashboard, LogOut, Menu, Moon,
  Package, Plus, Printer, RefreshCw, Search, Settings, Shield, Sun, Tag, Users, X,
} from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { QRCodeSVG } from "qrcode.react";
import { labelOf, nextCursorFrom, request, rowsFrom, type Row } from "./api";

type Dashboard = Record<string, unknown>;
type Toast = { id: number; text: string; kind: "success" | "error" };

const navItems = [
  { path: "/", label: "Overview", icon: LayoutDashboard },
  { path: "/scans", label: "Live scans", icon: Activity },
  { path: "/workers", label: "Workers", icon: Users },
  { path: "/items", label: "Items", icon: Package },
  { path: "/units", label: "QR units", icon: Boxes },
  { path: "/sales", label: "Sales & warranty", icon: BadgeCheck },
  { path: "/reports", label: "Reports", icon: FileBarChart },
  { path: "/settings", label: "Settings", icon: Settings },
];

const sections: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Good morning", subtitle: "Here’s what’s happening across your business today." },
  "/scans": { title: "Live scans", subtitle: "Recent activity from your QR-enabled products." },
  "/workers": { title: "Workers", subtitle: "Manage your team and their access." },
  "/items": { title: "Items", subtitle: "Your catalog, ready to keep in sync." },
  "/units": { title: "QR units", subtitle: "Manage registered product codes and labels." },
  "/sales": { title: "Sales & warranty", subtitle: "Review sales records and expiring coverage." },
  "/reports": { title: "Reports", subtitle: "Export and review your business activity." },
  "/settings": { title: "Settings", subtitle: "Personalize your owner console." },
};

export default function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [dark, setDark] = useState(() => localStorage.getItem("js-theme") === "dark");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();
  const show = (text: string, kind: Toast["kind"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, text, kind }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 3600);
  };

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("js-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    request("/api/admin/dashboard").then(() => setAuthenticated(true)).catch(() => setAuthenticated(false)).finally(() => setChecking(false));
  }, []);

  const login = async (username: string, password: string) => {
    await request("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password }) });
    await request("/api/admin/dashboard");
    setAuthenticated(true);
    queryClient.invalidateQueries();
    show("Welcome back.");
  };
  const logout = async () => {
    setAuthenticated(false);
    queryClient.clear();
    navigate("/");
    try {
      await request("/api/admin/logout", { method: "POST" });
      show("Signed out of this console.");
    } catch (error) {
      show(error instanceof Error ? `Signed out locally; server sign-out failed: ${error.message}` : "Signed out locally; server sign-out failed.", "error");
    }
  };

  if (checking) return <div className="boot-screen"><div className="brand-mark">JS</div><div className="loading-line" /><span>Connecting to your workspace…</span></div>;
  if (!authenticated) return <><Login onLogin={login} /><ToastStack toasts={toasts} /></>;

  return (
    <div className={`app-shell ${prefersReducedMotion ? "reduce-motion" : ""}`}>
      <WaterBackdrop />
      <Sidebar onLogout={logout} />
      <main className="main-area">
        <Header dark={dark} onTheme={() => setDark((value) => !value)} />
        <div className="page-content">
          <Routes>
            <Route path="/" element={<Overview show={show} />} />
            <Route path="/scans" element={<Scans show={show} />} />
            <Route path="/workers" element={<CrudPage kind="workers" title="Team members" icon={<Users />} show={show} />} />
            <Route path="/items" element={<CrudPage kind="items" title="Product catalog" icon={<Package />} show={show} />} />
            <Route path="/units" element={<CrudPage kind="units" title="QR code units" icon={<Boxes />} show={show} />} />
            <Route path="/sales" element={<Sales show={show} />} />
            <Route path="/reports" element={<Reports show={show} />} />
            <Route path="/settings" element={<SettingsPage dark={dark} setDark={setDark} show={show} />} />
            <Route path="*" element={<Overview show={show} />} />
          </Routes>
        </div>
        <footer className="footer"><span>© {new Date().getFullYear()} JS & Sons</span><span>Owner workspace</span></footer>
      </main>
      <ToastStack toasts={toasts} />
    </div>
  );
}

function WaterBackdrop() {
  return <div className="water-backdrop" aria-hidden="true"><div className="water-orb orb-one" /><div className="water-orb orb-two" /><div className="water-orb orb-three" /></div>;
}

function Sidebar({ onLogout }: { onLogout: () => void }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <button className="mobile-menu" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={20} /></button>
    {open && <button className="drawer-scrim" aria-label="Close navigation" onClick={close} />}
    <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark">JS</div><div><strong>JS & Sons</strong><small>OWNER CONSOLE</small></div><button className="drawer-close" aria-label="Close navigation" onClick={close}><X size={18} /></button></div>
      <div className="workspace-card"><div className="workspace-avatar">J</div><div><strong>Owner workspace</strong><small>Business account</small></div><ChevronDown size={15} /></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="nav-list" aria-label="Main navigation">
        {navItems.map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end={path === "/"} onClick={close} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{path === "/scans" && location.pathname === "/scans" && <span className="nav-live-dot" />}</NavLink>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><div><strong>Need a hand?</strong><small>We’re here to help</small></div><ArrowUpRight size={14} /></div>
        <button className="profile" onClick={onLogout}><div className="profile-avatar">JS</div><div className="profile-name"><strong>Account owner</strong><small>Administrator</small></div><LogOut size={17} aria-label="Sign out" /></button>
      </div>
    </aside>
  </>;
}

function Header({ dark, onTheme }: { dark: boolean; onTheme: () => void }) {
  const location = useLocation();
  const heading = sections[location.pathname] ?? sections["/"];
  return <header className="topbar"><div className="topbar-title"><div className="crumb">Workspace <ChevronRight size={13} /> <span>{heading.title}</span></div><h1>{heading.title}</h1></div>
    <div className="topbar-actions"><div className="live-pill"><Shield size={13} /> Owner access</div><button className="icon-button theme-toggle" onClick={onTheme} aria-label={`Switch to ${dark ? "light" : "dark"} theme`}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button><div className="top-avatar">JS</div></div></header>;
}

function Login({ onLogin }: { onLogin: (username: string, password: string) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reduced = useReducedMotion();
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try { await onLogin(username.trim(), password); } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to sign in. Please try again."); } finally { setBusy(false); }
  };
  return <div className="login-screen"><WaterBackdrop /><motion.section initial={reduced ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="login-card">
    <div className="login-brand"><div className="brand-mark">JS</div><span>JS & Sons</span></div>
    <div className="login-eyebrow"><Shield size={14} /> OWNER ACCESS</div><h1>Welcome back</h1><p>Sign in to your owner workspace.</p>
    <form onSubmit={submit} className="login-form"><label>Username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Enter your username" required /></label><label>Password<div className="password-field"><input autoComplete="current-password" type={visible ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" required /><button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
      {error && <div className="form-error"><AlertTriangle size={15} />{error}</div>}<button className="primary-button login-submit" disabled={busy}>{busy ? <><span className="spinner" /> Signing in…</> : <>Sign in <ArrowUpRight size={16} /></>}</button></form>
    <div className="login-secure"><Shield size={14} /> Secure, cookie-based authentication</div>
  </motion.section></div>;
}

function PageTitle({ title, subtitle, right }: { title: string; subtitle: string; right?: React.ReactNode }) {
  return <div className="page-title"><div><h2>{title}</h2><p>{subtitle}</p></div>{right}</div>;
}

function Overview({ show }: { show: (text: string, kind?: Toast["kind"]) => void }) {
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ["dashboard"], queryFn: () => request<Dashboard>("/api/admin/dashboard"), refetchInterval: 60_000 });
  const obj = (data ?? {}) as Record<string, any>;
  const counts = obj.counts ?? obj.kpis ?? {};
  const recentScans = rowsFrom(obj.recentScans);
  const [range, setRange] = useState<"7d" | "30d">("7d");
  const scans = rowsFrom(range === "7d" ? obj.scansPerDay7 : obj.scansPerDay30);
  const stock = rowsFrom(obj.stockBreakdown);
  const salesPerWorker = rowsFrom(obj.salesPerWorker);
  const [timeline, setTimeline] = useState<Row | null>(null);
  const metrics = [
    { label: "Products", value: counts.products, icon: Package, color: "lavender" },
    { label: "Spare parts", value: counts.parts, icon: Boxes, color: "mint" },
    { label: "Accessories", value: counts.accessories, icon: Tag, color: "blue" },
    { label: "In stock", value: counts.inStock, icon: Package, color: "peach" },
    { label: "Sold today", value: counts.soldToday, icon: BarChart3, color: "mint" },
    { label: "Open claims", value: counts.openClaims, icon: BadgeCheck, color: "lavender" },
    { label: "Active workers", value: counts.activeWorkers, icon: Users, color: "blue" },
    { label: "Scans today", value: counts.scansToday, icon: Activity, color: "peach" },
  ];
  return <><PageTitle title="Business overview" subtitle="Your business, at a glance." right={<button className="soft-button" disabled={isFetching} onClick={() => refetch()}><RefreshCw size={15} className={isFetching ? "spin" : ""} /> Refresh</button>} />
    {error && <ErrorBanner message="Dashboard data is currently unavailable. Check your API connection and try again." retry={() => refetch()} />}
    <div className="metrics-grid">{metrics.map((metric, i) => <MetricCard key={metric.label} {...metric} value={metric.value} loading={isLoading} index={i} />)}</div>
    <div className="dashboard-grid">
      <section className="panel sales-panel">
        <div className="panel-heading"><div><h3>Scans per day</h3><p>Daily scan activity in India Standard Time</p></div><div className="tab-switch"><button className={range === "7d" ? "selected" : ""} onClick={() => setRange("7d")}>7 days</button><button className={range === "30d" ? "selected" : ""} onClick={() => setRange("30d")}>30 days</button></div></div>
        {isLoading ? <div className="chart-skeleton skeleton" /> : scans.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={scans}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} /><Tooltip /><Area type="monotone" dataKey="value" name="Scans" stroke="#7274e8" fill="#7778e9" fillOpacity={0.18} /></AreaChart></ResponsiveContainer></div> : <EmptyState icon={<Activity />} title="No scan series yet" text="Daily scan activity will appear here." />}
      </section>
      <section className="panel stock-panel"><div className="panel-heading"><div><h3>Stock by type</h3><p>Units available to sell</p></div><Boxes size={17} className="muted-icon" /></div>
        {isLoading ? <div className="pie-skeleton skeleton" /> : stock.length ? <><div className="stock-chart"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={stock} dataKey="value" nameKey="name" innerRadius={56} outerRadius={78} paddingAngle={3} stroke="none">{stock.map((_, i) => <Cell key={i} fill={["#7778e9", "#63c8a9", "#74a7eb"][i % 3]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div><div className="stock-legend">{stock.map((part, i) => <div key={String(part.name)}><span><i style={{ background: ["#7778e9", "#63c8a9", "#74a7eb"][i % 3] }} />{String(part.name)}</span><b>{Number(part.value).toLocaleString()}</b></div>)}</div></> : <EmptyState icon={<Boxes />} title="No stock breakdown" text="Stock types will appear here." />}
      </section>
    </div>
    <div className="dashboard-grid">
      <section className="panel"><div className="panel-heading"><div><h3>Sales by worker</h3><p>This month</p></div><Users size={17} className="muted-icon" /></div>
        {isLoading ? <div className="chart-skeleton skeleton" /> : salesPerWorker.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={salesPerWorker}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 10 }} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} /><Tooltip /><Bar dataKey="salesCount" name="Sales" fill="#7274e8" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState icon={<Users />} title="No worker sales yet" text="Worker sales will appear here." />}
      </section>
      <section className="panel"><div className="panel-heading"><div><h3>Warranty expiring</h3><p>Within the next 30 days</p></div><Clock3 size={17} className="muted-icon" /></div>
        {isLoading ? <LoadingRows /> : rowsFrom(obj.warranties).length ? <div className="worker-stats">{rowsFrom(obj.warranties).map((row, i) => <div key={String(row.id ?? i)} className="worker-stat"><div className="table-avatar indigo"><Clock3 size={15} /></div><div className="worker-detail"><strong>{labelOf(row.code)}</strong><small>{labelOf(row.customerName)} · {formatDate(row.expiryDate)}</small></div></div>)}</div> : <EmptyState icon={<Check />} title="No warranties expiring" text="No sold units expire in the next 30 days." />}
      </section>
    </div>
    <div className="dashboard-grid">
      <section className="panel"><div className="panel-heading"><div><h3>Recent scans</h3><p>Latest activity returned by the dashboard API</p></div><Activity size={17} className="muted-icon" /></div>
        {isLoading ? <LoadingRows /> : recentScans.length ? <div className="worker-stats">{recentScans.slice(0, 6).map((row, i) => {
          const unit = row.unit && typeof row.unit === "object" ? row.unit as Row : undefined;
          const code = row.code ?? row.unitCode ?? unit?.code;
          const worker = row.worker && typeof row.worker === "object" ? (row.worker as Row).name : row.worker;
          return <div className="worker-stat" key={scanIdentity(row) || i}><div className="table-avatar indigo"><Tag size={15} /></div><div className="worker-detail"><strong>{labelOf(row.itemName ?? row.item ?? row.product ?? unit?.code ?? code)}</strong><small>{labelOf(worker ?? row.workerName ?? row.scannedBy ?? row.user)} · {formatDate(row.occurredAt ?? row.createdAt ?? row.timestamp ?? row.scannedAt)}</small></div>{typeof code === "string" && <button className="text-button" onClick={() => setTimeline(row)}>History <ArrowUpRight size={14} /></button>}</div>;
        })}</div> : <EmptyState icon={<Activity />} title="No recent scans" text="No recent scan events were returned." />}
      </section>
      <section className="panel"><div className="panel-heading"><div><h3>Low stock</h3><p>Three or fewer units available</p></div><AlertTriangle size={17} className="muted-icon" /></div>
        {isLoading ? <LoadingRows /> : rowsFrom(obj.lowStock).length ? <div className="worker-stats">{rowsFrom(obj.lowStock).map((row, i) => <div key={String(row.id ?? i)} className="worker-stat"><div className="table-avatar indigo"><Package size={15} /></div><div className="worker-detail"><strong>{labelOf(row.name)}</strong><small>{labelOf(row.quantity)} left · {labelOf(row.type)}</small></div></div>)}</div> : <EmptyState icon={<Check />} title="Stock looks good" text="There are no low-stock items." />}
      </section>
    </div>
    {timeline && <TimelineModal row={timeline} close={() => setTimeline(null)} />}
  </>;
}

function pick(source: Record<string, any>, keys: string[], fallback?: unknown) {
  for (const key of keys) if (source[key] !== undefined && source[key] !== null) return source[key];
  return fallback ?? "—";
}

function MetricCard({ label, value, icon: Icon, color, loading, index }: { label: string; value: unknown; icon: typeof Users; color: string; loading: boolean; index: number }) {
  const numeric = typeof value === "number" ? value : Number(String(value).replace(/[^\d.-]/g, ""));
  return <motion.div className="metric-card panel" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06 }}><div className="metric-top"><span>{label}</span><span className={`metric-icon ${color}`}><Icon size={18} /></span></div>{loading ? <div className="metric-skeleton skeleton" /> : <div className="metric-value">{Number.isFinite(numeric) ? <CountUp value={numeric} /> : labelOf(value)}</div>}<div className="metric-foot"><span className="metric-neutral">From live workspace data</span></div></motion.div>;
}
function CountUp({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [count, setCount] = useState(reduced ? value : 0);
  useEffect(() => {
    if (reduced) { setCount(value); return; }
    let frame = 0;
    let start = 0;
    const animate = (time: number) => {
      if (!start) start = time;
      const progress = Math.min((time - start) / 650, 1);
      setCount(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return <>{count.toLocaleString()}</>;
}
function formatMoney(value: unknown) {
  if (value === undefined || value === null || value === "") return "—";
  const num = Number(value);
  return Number.isFinite(num) ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(num) : labelOf(value);
}

function ErrorBanner({ message, retry }: { message: string; retry: () => void }) {
  return <div className="error-banner"><AlertTriangle size={17} /><span>{message}</span><button onClick={retry}>Try again</button></div>;
}
function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p></div>;
}
function LoadingRows() { return <div className="loading-table">{[1, 2, 3, 4].map((n) => <div className="skeleton-row" key={n}><i className="skeleton" /><i className="skeleton" /><i className="skeleton" /><i className="skeleton" /></div>)}</div>; }

function Scans({ show }: { show: (text: string, kind?: Toast["kind"]) => void }) {
  const [cursor, setCursor] = useState("");
  const [allRows, setAllRows] = useState<Row[]>([]);
  const [paused, setPaused] = useState(false);
  const [connected, setConnected] = useState(false);
  const [search, setSearch] = useState("");
  const [draftFilters, setDraftFilters] = useState({ workerId: "", itemId: "", code: "", action: "", from: "", to: "" });
  const [filters, setFilters] = useState(draftFilters);
  const [timeline, setTimeline] = useState<Row | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["scans", cursor, filters],
    queryFn: () => {
      const params = new URLSearchParams({ cursor, limit: "50" });
      for (const [key, value] of Object.entries(filters)) {
        if (value) params.set(key, key === "to" ? `${value}T23:59:59.999Z` : key === "from" ? `${value}T00:00:00.000Z` : value);
      }
      return request<unknown>(`/api/admin/scans?${params.toString()}`);
    },
  });
  useEffect(() => {
    if (!query.data) return;
    const rows = rowsFrom(query.data);
    setAllRows((current) => {
      if (!cursor) return rows;
      const seen = new Set(current.map(scanIdentity));
      return [...current, ...rows.filter((row) => !seen.has(scanIdentity(row)))];
    });
    setNextCursor(nextCursorFrom(query.data));
  }, [query.data, cursor]);
  useEffect(() => {
    if (paused) { setConnected(false); return; }
    const controller = new AbortController();
    let active = true;
    const stream = async () => {
      try {
        const response = await fetch(`${(import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "")}/api/admin/scans/stream`, { credentials: "include", signal: controller.signal, headers: { Accept: "text/event-stream" } });
        if (!response.ok || !response.body) throw new Error("Live stream unavailable");
        setConnected(true);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split(/\r?\n\r?\n/);
          buffer = chunks.pop() ?? "";
          for (const chunk of chunks) {
            const data = chunk.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
            if (!data) continue;
            try {
              const incoming = JSON.parse(data);
              const row = (incoming.scan ?? incoming.data ?? incoming) as Row;
              if (active && row && typeof row === "object") setAllRows((current) => current.some((existing) => scanIdentity(existing) === scanIdentity(row)) ? current : [row, ...current].slice(0, 250));
            } catch { /* Ignore malformed event frames without stopping the stream. */ }
          }
        }
      } catch {
        if (active) setConnected(false);
      }
    };
    void stream();
    return () => { active = false; controller.abort(); };
  }, [paused]);
  const filtered = allRows.filter((row) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  return <><PageTitle title="Live scan activity" subtitle="Watch product scans arrive in real time." right={<div className="scan-actions"><span className={`connection-pill ${connected ? "connected" : ""}`}><span />{connected ? "Streaming live" : paused ? "Paused" : "Connecting"}</span><button className="soft-button" onClick={() => setPaused((value) => !value)}>{paused ? <Activity size={15} /> : <span className="pause-symbol">Ⅱ</span>}{paused ? "Resume" : "Pause"}</button></div>} />
    <section className="panel data-panel"><div className="table-toolbar"><div><h3>Recent scans</h3><p>{filtered.length} {filtered.length === 1 ? "event" : "events"} loaded</p></div><div className="toolbar-right"><label className="search-field"><Search size={16} /><input placeholder="Search unit code…" value={search} onChange={(e) => setSearch(e.target.value)} /></label><button className="icon-button" aria-label="Refresh scans" onClick={() => { setCursor(""); setAllRows([]); setNextCursor(null); queryClient.invalidateQueries({ queryKey: ["scans"] }); }}><RefreshCw size={16} /></button></div></div>
      <form className="scan-filter-row" onSubmit={(event) => { event.preventDefault(); setCursor(""); setAllRows([]); setNextCursor(null); setFilters({ ...draftFilters }); }}>
        <input aria-label="Worker ID filter" placeholder="Worker ID" value={draftFilters.workerId} onChange={(e) => setDraftFilters({ ...draftFilters, workerId: e.target.value })} />
        <input aria-label="Item ID filter" placeholder="Product / item ID" value={draftFilters.itemId} onChange={(e) => setDraftFilters({ ...draftFilters, itemId: e.target.value })} />
        <input aria-label="Unit code filter" placeholder="Unit code" value={draftFilters.code} onChange={(e) => setDraftFilters({ ...draftFilters, code: e.target.value })} />
        <select aria-label="Action filter" value={draftFilters.action} onChange={(e) => setDraftFilters({ ...draftFilters, action: e.target.value })}><option value="">All actions</option>{["check", "sell", "claim", "replace", "restock", "return", "public_verify"].map((action) => <option key={action} value={action}>{humanize(action)}</option>)}</select>
        <label>From <input type="date" value={draftFilters.from} onChange={(e) => setDraftFilters({ ...draftFilters, from: e.target.value })} /></label>
        <label>To <input type="date" value={draftFilters.to} onChange={(e) => setDraftFilters({ ...draftFilters, to: e.target.value })} /></label>
        <button className="soft-button" type="submit">Apply filters</button>
      </form>
      {query.isLoading && !allRows.length ? <LoadingRows /> : query.error && !allRows.length ? <ErrorBanner message="Scan activity could not be loaded." retry={() => query.refetch()} /> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Date & time (IST)</th><th>Worker</th><th>Action</th><th>Product</th><th>Unit code</th><th>Device</th><th>Location</th><th></th></tr></thead><tbody>{filtered.map((row, i) => {
        const unit = row.unit && typeof row.unit === "object" ? row.unit as Row : undefined;
        const item = unit?.item && typeof unit.item === "object" ? unit.item as Row : undefined;
        const worker = row.worker && typeof row.worker === "object" ? row.worker as Row : undefined;
        const latitude = Number(row.latitude);
        const longitude = Number(row.longitude);
        const hasCoordinates = row.latitude !== null && row.latitude !== undefined && row.longitude !== null && row.longitude !== undefined && Number.isFinite(latitude) && Number.isFinite(longitude);
        const code = row.code ?? row.unitCode ?? unit?.code;
        return <tr key={String(row.id ?? row._id ?? `${code}-${i}`)}>
          <td>{formatDate(row.occurredAt ?? row.createdAt)}</td>
          <td>{labelOf(worker?.name ?? row.workerName ?? row.worker)}</td>
          <td><span className={`status-tag action-${String(row.action ?? "").toLowerCase()}`}>{humanize(labelOf(row.action))}</span></td>
          <td>{labelOf(item?.name ?? row.itemName ?? row.product)}</td>
          <td><span className="code-chip">{labelOf(code)}</span></td>
          <td>{labelOf(row.deviceInfo ?? row.device)}</td>
          <td>{hasCoordinates ? <a href={`https://www.google.com/maps?q=${latitude},${longitude}`} target="_blank" rel="noreferrer">Map <ArrowUpRight size={12} /></a> : "—"}</td>
          <td><button className="text-button" onClick={() => setTimeline(row)}>Timeline <ArrowUpRight size={14} /></button></td>
        </tr>;
      })}</tbody></table></div> : <EmptyState icon={<Activity />} title="No scans found" text={search ? "Try a different search term." : "New scans will appear here as they are recorded."} />}
      {nextCursor && <div className="table-footer"><button className="soft-button" disabled={query.isFetching} onClick={() => setCursor(nextCursor)}>{query.isFetching ? "Loading…" : <>Load more <ChevronDown size={15} /></>}</button></div>}
    </section>
    {timeline && <TimelineModal row={timeline} close={() => setTimeline(null)} />}
  </>;
}

function formatDate(value: unknown) {
  if (!value) return "—";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? labelOf(value) : new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(date);
}
function scanIdentity(row: Row) {
  const identity = row.id ?? row._id ?? row.scanId ?? row.eventId ?? row.code ?? row.unitCode;
  return identity === undefined ? JSON.stringify(row) : String(identity);
}
function TimelineModal({ row, close }: { row: Row; close: () => void }) {
  const nestedUnit = row.unit && typeof row.unit === "object" ? row.unit as Row : undefined;
  const code = String(row.code ?? row.unitCode ?? row.serialNumber ?? nestedUnit?.code ?? row.id ?? "");
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["unit-history", code], queryFn: () => request<unknown>(`/api/admin/units/${encodeURIComponent(code)}/history`), enabled: Boolean(code) });
  const history = data && typeof data === "object" && !Array.isArray(data) ? data as Row : {};
  const entries = [...rowsFrom(history.events), ...rowsFrom(history.claims), ...(!history.events && !history.claims ? rowsFrom(data) : [])]
    .sort((left, right) => new Date(String(left.occurredAt ?? left.createdAt ?? 0)).getTime() - new Date(String(right.occurredAt ?? right.createdAt ?? 0)).getTime());
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [close]);
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="modal-card" role="dialog" aria-modal="true" aria-labelledby="timeline-title"><div className="modal-head"><div><div className="modal-eyebrow">UNIT HISTORY</div><h3 id="timeline-title">{labelOf(row.itemName ?? row.item ?? "Unit")} <span className="code-chip">{code || "Unknown code"}</span></h3></div><button className="icon-button" aria-label="Close" onClick={close}><X size={18} /></button></div>{isLoading ? <LoadingRows /> : error ? <ErrorBanner message="Could not load unit history." retry={() => refetch()} /> : entries.length ? <div className="timeline">{entries.map((entry, i) => {
    const worker = entry.worker && typeof entry.worker === "object" ? (entry.worker as Row).name : entry.worker;
    return <div className="timeline-entry" key={String(entry.id ?? entry._id ?? i)}><div className="timeline-marker"><Activity size={13} /></div><div><strong>{labelOf(entry.event ?? entry.action ?? entry.type ?? entry.status ?? "Claim")}</strong><p>{labelOf(entry.description ?? worker ?? entry.location ?? entry.note)}</p><small>{formatDate(entry.occurredAt ?? entry.timestamp ?? entry.createdAt ?? entry.date)}</small></div></div>;
  })}</div> : <EmptyState icon={<Clock3 />} title="No timeline events" text="The API has not returned history for this unit." />}</motion.section></div>;
}

type CrudKind = "workers" | "items" | "units";
const config: Record<CrudKind, { endpoint: string; columns: string[]; fields: string[]; labels: Record<string, string> }> = {
  workers: { endpoint: "workers", columns: ["name", "phone", "status", "lastLoginAt"], fields: ["name", "phone", "active"], labels: { name: "Full name", phone: "Phone (+country code)", active: "Active" } },
  items: { endpoint: "items", columns: ["name", "sku", "type", "brand", "price", "warranty_months", "stock"], fields: ["name", "sku", "type", "brand", "category", "price", "warranty_months", "description", "image_url"], labels: { name: "Item name", sku: "SKU", type: "Type", brand: "Brand", category: "Category", price: "Price (INR)", warranty_months: "Warranty (months)", description: "Description", image_url: "Image URL" } },
  units: { endpoint: "units", columns: ["code", "itemName", "status", "createdAt"], fields: ["code", "itemId", "itemName", "status"], labels: { code: "QR / unit code", itemId: "Item ID", itemName: "Item name", status: "Status" } },
};
function CrudPage({ kind, title, icon, show }: { kind: CrudKind; title: string; icon: React.ReactNode; show: (text: string, kind?: Toast["kind"]) => void }) {
  const cfg = config[kind];
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<"create" | Row | null>(null);
  const [printing, setPrinting] = useState<Row | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [printingBatch, setPrintingBatch] = useState<Row[]>([]);
  const [cursor, setCursor] = useState("");
  const [allRows, setAllRows] = useState<Row[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [kind, cursor],
    queryFn: () => request<unknown>(`/api/admin/${cfg.endpoint}?cursor=${encodeURIComponent(cursor)}&limit=50`),
  });
  useEffect(() => {
    if (query.data === undefined) return;
    const pageRows = rowsFrom(query.data);
    setAllRows((current) => {
      if (!cursor) return pageRows;
      const seen = new Set(current.map(scanIdentity));
      return [...current, ...pageRows.filter((row) => !seen.has(scanIdentity(row)))];
    });
    setNextCursor(nextCursorFrom(query.data));
  }, [query.data, cursor]);
  const rows = allRows.filter((row) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  const resetPages = () => {
    setCursor("");
    setAllRows([]);
    setNextCursor(null);
  };
  const save = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const editing = modal && modal !== "create";
      const record = modal && modal !== "create" ? modal as Row : null;
      const id = record?.id ?? record?._id;
      return request(`/api/admin/${cfg.endpoint}${editing && id ? `/${encodeURIComponent(String(id))}` : ""}`, { method: editing ? "PATCH" : "POST", body: JSON.stringify(payload) });
    },
    onSuccess: () => { resetPages(); qc.invalidateQueries({ queryKey: [kind] }); show(`${kind.slice(0, -1)} saved successfully.`); setModal(null); },
    onError: (e) => show(e instanceof Error ? e.message : "Save failed.", "error"),
  });
  const remove = useMutation({ mutationFn: (row: Row) => request(`/api/admin/${cfg.endpoint}/${encodeURIComponent(String(row.id ?? row._id ?? ""))}`, { method: "DELETE" }), onSuccess: () => { resetPages(); qc.invalidateQueries({ queryKey: [kind] }); show("Record deleted."); }, onError: (e) => show(e instanceof Error ? e.message : "Delete failed.", "error") });
  const generateBatch = useMutation({
    mutationFn: (payload: { itemId: string; quantity: number; itemName: string }) => request<unknown>("/api/admin/units/batch", { method: "POST", body: JSON.stringify({ itemId: payload.itemId, quantity: payload.quantity }) }),
    onSuccess: (result, payload) => {
      const generated = rowsFrom(result).map((unit) => ({ ...unit, itemName: payload.itemName }));
      resetPages();
      qc.invalidateQueries({ queryKey: ["units"] });
      setBatchOpen(false);
      setPrintingBatch(generated);
      show(`Generated ${generated.length} QR unit${generated.length === 1 ? "" : "s"}.`);
      if (generated.length) window.setTimeout(() => window.print(), 100);
    },
    onError: (error) => show(error instanceof Error ? error.message : "Could not generate QR units.", "error"),
  });
  const startPrint = (row: Row) => {
    setPrinting(row);
    window.setTimeout(() => window.print(), 80);
  };
  return <><PageTitle title={title} subtitle={`View and manage ${kind === "workers" ? "your staff accounts" : kind === "items" ? "products and inventory" : "your registered QR codes"}.`} right={<div className="scan-actions">{kind === "units" && <button className="soft-button" onClick={() => setBatchOpen(true)}><Boxes size={15} /> Generate QR batch</button>}<button className="primary-button" onClick={() => setModal("create")}><Plus size={16} /> Add {kind.slice(0, -1)}</button></div>} />
    <section className="panel data-panel"><div className="table-toolbar"><div><h3>{title}</h3><p>{query.isLoading && !allRows.length ? "Loading records…" : `${rows.length} ${rows.length === 1 ? "record" : "records"} loaded`}</p></div><div className="toolbar-right"><label className="search-field"><Search size={16} /><input placeholder={`Search ${kind}…`} value={search} onChange={(e) => setSearch(e.target.value)} /></label></div></div>
    {query.error && allRows.length > 0 && <ErrorBanner message={`Could not load the next ${kind} page.`} retry={() => query.refetch()} />}
    {query.isLoading && !allRows.length ? <LoadingRows /> : query.error && !allRows.length ? <ErrorBanner message={`Could not load ${kind}. Verify the API endpoint is available.`} retry={() => query.refetch()} /> : rows.length ? <div className="table-scroll"><table><thead><tr>{cfg.columns.map((col) => <th key={col}>{humanize(col)}</th>)}<th className="action-head">Actions</th></tr></thead><tbody>{rows.map((row, i) => <tr key={String(row.id ?? row._id ?? i)}>{cfg.columns.map((col) => {
    const item = row.item && typeof row.item === "object" ? row.item as Row : undefined;
    const value = col === "itemName" ? item?.name : col === "status" && kind === "workers" ? row.status : row[col];
    return <td key={col}>{/(At|Date)$/i.test(col) ? formatDate(value) : col === "status" ? <span className={`status-tag ${String(value).toLowerCase() === "active" ? "status-good" : ""}`}>{labelOf(value)}</span> : <span className={col === "name" || col === "code" ? "strong-cell" : ""}>{col === "price" ? formatMoney(value) : labelOf(value)}</span>}</td>;
    })}<td><div className="row-actions">{kind === "units" && <button className="icon-button mini" aria-label="Print QR label" title="Print label" onClick={() => startPrint(row)}><Printer size={15} /></button>}<button className="text-button" onClick={() => setModal(row)}>Edit</button><button className="danger-text" disabled={remove.isPending} onClick={() => { if (window.confirm(`Delete this ${kind.slice(0, -1)}?`)) remove.mutate(row); }}>Delete</button></div></td></tr>)}</tbody></table></div> : <EmptyState icon={icon} title={`No ${kind} yet`} text="Add a record to get started. Empty states reflect the connected API—no sample records are shown." />}
    {nextCursor && <div className="table-footer"><button className="soft-button" disabled={query.isFetching} onClick={() => setCursor(nextCursor)}>{query.isFetching ? "Loading…" : <>Load more <ChevronDown size={15} /></>}</button></div>}
    </section>
    {modal && <RecordModal title={`${modal === "create" ? "Add" : "Edit"} ${kind.slice(0, -1)}`} fields={cfg.fields} labels={cfg.labels} initial={modal === "create" ? {} : modal as Row} busy={save.isPending} close={() => setModal(null)} submit={(payload) => save.mutate(payload)} />}
    {batchOpen && <BatchUnitModal busy={generateBatch.isPending} close={() => setBatchOpen(false)} submit={(payload) => generateBatch.mutate(payload)} />}
    {printing && <div className="print-label" aria-hidden="true"><div className="brand-mark">JS</div><h2>{labelOf(printing.itemName ?? printing.item ?? "Product")}</h2><QRCodeSVG value={String(printing.code ?? printing.unitCode ?? printing.id ?? "")} size={132} level="M" includeMargin /><div className="print-code">{labelOf(printing.code ?? printing.unitCode ?? printing.id)}</div><p>Scan to learn more</p><button className="soft-button no-print" onClick={() => setPrinting(null)}>Close</button></div>}
    {printingBatch.length > 0 && <div className="print-label print-sheet" aria-hidden="true">{printingBatch.map((unit) => <div className="print-unit-label" key={String(unit.id)}><strong>JS & SONS</strong><span>{labelOf(unit.itemName ?? unit.item ?? "Water purifier")}</span><QRCodeSVG value={String(unit.code)} size={92} level="M" includeMargin /><b>{labelOf(unit.code)}</b></div>)}</div>}
  </>;
}

function BatchUnitModal({ busy, close, submit }: { busy: boolean; close: () => void; submit: (payload: { itemId: string; quantity: number; itemName: string }) => void }) {
  const itemsQuery = useQuery({ queryKey: ["batch-items"], queryFn: () => request<unknown>("/api/admin/items?limit=100") });
  const items = rowsFrom(itemsQuery.data);
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  useEffect(() => { if (!itemId && items.length) setItemId(String(items[0].id ?? "")); }, [items, itemId]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="modal-card form-modal" role="dialog" aria-modal="true"><div className="modal-head"><div><div className="modal-eyebrow">QR CODE BATCH</div><h3>Generate unit codes</h3></div><button className="icon-button" aria-label="Close" onClick={close}><X size={18} /></button></div>
    {itemsQuery.isLoading ? <LoadingRows /> : itemsQuery.error ? <ErrorBanner message="Could not load catalog items." retry={() => itemsQuery.refetch()} /> : !items.length ? <EmptyState icon={<Package />} title="No items available" text="Add a catalog item before generating units." /> : <form onSubmit={(event) => { event.preventDefault(); const item = items.find((record) => String(record.id) === itemId); submit({ itemId, quantity: Number(quantity), itemName: labelOf(item?.name) }); }}><div className="modal-fields"><label>Catalog item<select required value={itemId} onChange={(event) => setItemId(event.target.value)}>{items.map((item) => <option key={String(item.id)} value={String(item.id)}>{labelOf(item.name)} · {labelOf(item.sku)}</option>)}</select></label><label>Quantity (1–500)<input required type="number" min="1" max="500" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label></div><div className="modal-footer"><button type="button" className="soft-button" onClick={close}>Cancel</button><button className="primary-button" disabled={busy || !itemId}>{busy ? "Generating…" : "Generate & print"}</button></div></form>}</motion.section></div>;
}

function humanize(value: string) { return value.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()); }
function RecordModal({ title, fields, labels, initial, busy, close, submit }: { title: string; fields: string[]; labels: Record<string, string>; initial: Row; busy: boolean; close: () => void; submit: (payload: Record<string, unknown>) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((field) => [field, field === "active" && initial[field] === undefined ? "true" : String(initial[field] ?? "")])));
  const edit = Boolean(initial.id ?? initial._id);
  const optionalFields = new Set(["active", "type", "price", "warranty_months", "brand", "category", "description", "image_url"]);
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="modal-card form-modal" role="dialog" aria-modal="true"><div className="modal-head"><div><div className="modal-eyebrow">RECORD DETAILS</div><h3>{title}</h3></div><button className="icon-button" aria-label="Close" onClick={close}><X size={18} /></button></div><form onSubmit={(e) => { e.preventDefault(); const payload: Record<string, unknown> = {}; for (const [key, val] of Object.entries(values)) if (val !== "" || ["price", "stock", "warranty_months"].includes(key)) payload[key] = key === "active" ? val === "true" : ["price", "stock", "warranty_months"].includes(key) ? Number(val || 0) : val; submit(payload); }}><div className="modal-fields">{fields.map((field) => <label key={field}>{labels[field] ?? humanize(field)}{field === "active" || field === "type" ? <select value={values[field] || (field === "type" ? "product" : "true")} onChange={(e) => setValues((current) => ({ ...current, [field]: e.target.value }))}>{(field === "active" ? [["true", "Active"], ["false", "Inactive"]] : [["product", "Product"], ["part", "Spare part"], ["accessory", "Accessory"]]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select> : <input type={["price", "stock", "warranty_months"].includes(field) ? "number" : "text"} min={["price", "stock", "warranty_months"].includes(field) ? "0" : undefined} value={values[field]} required={!optionalFields.has(field)} placeholder={`Enter ${labels[field]?.toLowerCase() ?? humanize(field).toLowerCase()}`} onChange={(e) => setValues((current) => ({ ...current, [field]: e.target.value }))} />}</label>)}</div><div className="modal-footer"><button type="button" className="soft-button" onClick={close}>Cancel</button><button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div></form></motion.section></div>;
}

function Sales({ show }: { show: (text: string, kind?: Toast["kind"]) => void }) {
  const [tab, setTab] = useState<"sales" | "warranty">("sales");
  const [modal, setModal] = useState(false);
  const [cursor, setCursor] = useState("");
  const [allRows, setAllRows] = useState<Row[]>([]);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: [tab, cursor],
    queryFn: () => request<unknown>(tab === "sales"
      ? `/api/admin/sales?limit=50&cursor=${encodeURIComponent(cursor)}`
      : `/api/admin/warranty/expiring?days=30&limit=50&cursor=${encodeURIComponent(cursor)}`),
  });
  useEffect(() => {
    if (query.data === undefined) return;
    const pageRows = rowsFrom(query.data);
    setAllRows((current) => cursor ? [...current, ...pageRows.filter((row) => !current.some((existing) => scanIdentity(existing) === scanIdentity(row)))] : pageRows);
  }, [query.data, cursor]);
  const rows = allRows;
  const saleMutation = useMutation({ mutationFn: (body: Record<string, unknown>) => request("/api/admin/sales", { method: "POST", body: JSON.stringify(body) }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["sales"] }); show("Sale recorded."); setModal(false); }, onError: (e) => show(e instanceof Error ? e.message : "Could not record sale.", "error") });
  const columns = tab === "sales" ? ["date", "itemName", "workerName", "quantity", "amount"] : ["code", "itemName", "customerName", "expiryDate", "status"];
  const switchTab = (next: "sales" | "warranty") => { setTab(next); setCursor(""); setAllRows([]); };
  return <><PageTitle title="Sales & warranty" subtitle="Record a sale and keep an eye on coverage." right={tab === "sales" ? <button className="primary-button" onClick={() => setModal(true)}><Plus size={16} /> Record sale</button> : undefined} />
    <section className="panel data-panel"><div className="table-toolbar"><div className="tab-switch"><button className={tab === "sales" ? "selected" : ""} onClick={() => switchTab("sales")}>Sales records</button><button className={tab === "warranty" ? "selected" : ""} onClick={() => switchTab("warranty")}>Expiring warranty</button></div><button className="soft-button" onClick={() => { setCursor(""); setAllRows([]); void query.refetch(); }}><RefreshCw size={15} /> Refresh</button></div>
    {query.isLoading && !rows.length ? <LoadingRows /> : query.error && !rows.length ? <ErrorBanner message={`Could not load ${tab === "sales" ? "sales" : "expiring warranties"}.`} retry={() => query.refetch()} /> : rows.length ? <div className="table-scroll"><table><thead><tr>{columns.map((col) => <th key={col}>{humanize(col)}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={String(row.id ?? row._id ?? i)}>{columns.map((col) => <td key={col}>{/(At|Date)$/i.test(col) || col === "date" ? formatDate(row[col]) : col === "amount" ? formatMoney(row[col]) : labelOf(row[col])}</td>)}</tr>)}</tbody></table></div> : <EmptyState icon={tab === "sales" ? <BarChart3 /> : <Clock3 />} title={tab === "sales" ? "No sales recorded" : "No expiring warranties"} text={tab === "sales" ? "Record a sale to create your first entry." : "No expiring coverage was returned by the warranty endpoint."} />}
    {nextCursorFrom(query.data) && <div className="table-footer"><button className="soft-button" disabled={query.isFetching} onClick={() => setCursor(nextCursorFrom(query.data) ?? "")}>{query.isFetching ? "Loading…" : <>Load more <ChevronDown size={15} /></>}</button></div>}
    </section>
    {modal && <RecordModal title="Record a sale" fields={["itemId", "workerId", "quantity", "amount", "customerName", "customerPhone", "customerAddress"]} labels={{ itemId: "Item ID", workerId: "Worker ID", quantity: "Quantity", amount: "Sale amount", customerName: "Customer name", customerPhone: "Customer phone", customerAddress: "Customer address" }} initial={{}} busy={saleMutation.isPending} close={() => setModal(false)} submit={(payload) => saleMutation.mutate(payload)} />}
  </>;
}

function Reports({ show }: { show: (text: string, kind?: Toast["kind"]) => void }) {
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      const result = await request<string>("/api/admin/sales/export.csv", { headers: { Accept: "text/csv" } });
      const blob = new Blob([result], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "sales-report.csv"; anchor.click();
      URL.revokeObjectURL(url);
      show("Sales report downloaded.");
    } catch (error) { show(error instanceof Error ? error.message : "Could not export sales.", "error"); } finally { setDownloading(false); }
  };
  return <><PageTitle title="Reports" subtitle="Export reports from your connected business data." /><div className="report-grid"><section className="panel report-card"><div className="report-icon violet"><FileText size={22} /></div><div><h3>Sales report</h3><p>Download your sales records as a CSV file for analysis or bookkeeping.</p></div><button className="primary-button" disabled={downloading} onClick={download}>{downloading ? <span className="spinner" /> : <Download size={16} />}{downloading ? "Preparing…" : "Export CSV"}</button></section><section className="panel report-card"><div className="report-icon mint"><BadgeCheck size={22} /></div><div><h3>Warranty expiry list</h3><p>Review warranties approaching expiry in the Sales & warranty workspace.</p></div><NavLink className="soft-button" to="/sales">View warranties <ArrowUpRight size={15} /></NavLink></section></div></>;
}

function SettingsPage({ dark, setDark, show }: { dark: boolean; setDark: (value: boolean) => void; show: (text: string, kind?: Toast["kind"]) => void }) {
  const [motionOk, setMotionOk] = useState(() => localStorage.getItem("js-motion") !== "reduced");
  const [wallpaper, setWallpaper] = useState(() => localStorage.getItem("js-wallpaper") ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [auditCursor, setAuditCursor] = useState("");
  const [auditRows, setAuditRows] = useState<Row[]>([]);
  const auditQuery = useQuery({ queryKey: ["audit-logs", auditCursor], queryFn: () => request<unknown>(`/api/admin/audit-logs?limit=30${auditCursor ? `&cursor=${encodeURIComponent(auditCursor)}` : ""}`) });
  const passwordMutation = useMutation({
    mutationFn: () => request("/api/admin/password", { method: "PATCH", body: JSON.stringify({ currentPassword, newPassword }) }),
    onSuccess: () => { setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); show("Admin password updated."); },
    onError: (error) => show(error instanceof Error ? error.message : "Could not update password.", "error"),
  });
  useEffect(() => {
    if (auditQuery.data === undefined) return;
    const pageRows = rowsFrom(auditQuery.data);
    setAuditRows((current) => auditCursor ? [...current, ...pageRows] : pageRows);
  }, [auditQuery.data, auditCursor]);
  useEffect(() => {
    if (wallpaper) document.documentElement.style.setProperty("--custom-wallpaper", `url("${wallpaper}")`);
    else document.documentElement.style.removeProperty("--custom-wallpaper");
    return () => { document.documentElement.style.removeProperty("--custom-wallpaper"); };
  }, [wallpaper]);
  const toggleMotion = (value: boolean) => { setMotionOk(value); localStorage.setItem("js-motion", value ? "full" : "reduced"); document.documentElement.classList.toggle("reduce-motion", !value); };
  const saveWallpaper = (file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024) {
      show("Choose a PNG, JPEG, or WebP image no larger than 4 MB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        show("The selected wallpaper could not be read.", "error");
        return;
      }
      try {
        localStorage.setItem("js-wallpaper", reader.result);
        setWallpaper(reader.result);
        show("Custom wallpaper saved on this device.");
      } catch {
        show("Wallpaper could not be saved in browser storage.", "error");
      }
    };
    reader.onerror = () => show("The selected wallpaper could not be read.", "error");
    reader.readAsDataURL(file);
  };
  return <><PageTitle title="Settings" subtitle="Personalize your workspace and manage your account." />
    <section className="panel settings-panel">
      <div className="setting-item"><div className="setting-leading"><div className="setting-icon">{dark ? <Moon size={18} /> : <Sun size={18} />}</div><div><strong>Appearance</strong><p>Choose a light or dark workspace theme.</p></div></div><button className="toggle-switch" role="switch" aria-checked={dark} onClick={() => setDark(!dark)}><span /></button></div>
      <div className="setting-item"><div className="setting-leading"><div className="setting-icon"><Activity size={18} /></div><div><strong>Motion effects</strong><p>Reduce decorative animations across the dashboard.</p></div></div><button className="toggle-switch" role="switch" aria-checked={motionOk} onClick={() => toggleMotion(!motionOk)}><span /></button></div>
      <div className="setting-item"><div className="setting-leading"><div className="setting-icon"><Shield size={18} /></div><div><strong>Session security</strong><p>Your access is managed using secure HTTP cookies.</p></div></div><span className="settings-badge"><Check size={13} /> Enabled</span></div>
      <div className="settings-note"><CircleHelp size={16} /><span>Wallpaper images are stored only in this browser on this device.</span></div>
      <div className="settings-extra"><h3>Custom wallpaper</h3><p>Choose a PNG, JPEG, or WebP image up to 4 MB.</p><div className="settings-inline"><label className="soft-button upload-button"><Plus size={15} /> Upload image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => saveWallpaper(event.target.files?.[0])} /></label>{wallpaper && <button className="text-button" onClick={() => { localStorage.removeItem("js-wallpaper"); setWallpaper(""); show("Custom wallpaper removed."); }}>Reset wallpaper</button>}</div></div>
      <div className="settings-extra"><h3>Change admin password</h3><form className="password-form" onSubmit={(event) => { event.preventDefault(); if (newPassword !== confirmPassword) { show("New password and confirmation do not match.", "error"); return; } passwordMutation.mutate(); }}>
        <label>Current password<input type="password" autoComplete="current-password" minLength={1} required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
        <label>New password (at least 12 characters)<input type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        <button className="primary-button" disabled={passwordMutation.isPending}>{passwordMutation.isPending ? "Updating…" : "Update password"}</button>
      </form></div>
    </section>
    <section className="panel data-panel audit-panel"><div className="table-toolbar"><div><h3>Audit log</h3><p>Recent account and inventory changes</p></div></div>
      {auditQuery.isLoading && !auditRows.length ? <LoadingRows /> : auditQuery.error && !auditRows.length ? <ErrorBanner message="Could not load the audit log." retry={() => auditQuery.refetch()} /> : auditRows.length ? <div className="table-scroll"><table><thead><tr><th>Date & time (IST)</th><th>Action</th><th>Entity</th><th>Entity ID</th></tr></thead><tbody>{auditRows.map((entry, index) => <tr key={String(entry.id ?? index)}><td>{formatDate(entry.createdAt)}</td><td>{labelOf(entry.action)}</td><td>{labelOf(entry.entityType)}</td><td>{labelOf(entry.entityId)}</td></tr>)}</tbody></table></div> : <EmptyState icon={<FileText />} title="No audit events" text="Administrative changes will be listed here." />}
      {nextCursorFrom(auditQuery.data) && <div className="table-footer"><button className="soft-button" disabled={auditQuery.isFetching} onClick={() => setAuditCursor(nextCursorFrom(auditQuery.data) ?? "")}>{auditQuery.isFetching ? "Loading…" : <>Load more <ChevronDown size={15} /></>}</button></div>}
    </section>
  </>;
}

function ToastStack({ toasts }: { toasts: Toast[] }) {
  return <div className="toast-stack" role="status" aria-live="polite"><AnimatePresence>{toasts.map((toast) => <motion.div key={toast.id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} className={`toast ${toast.kind}`}><span>{toast.kind === "success" ? <Check size={16} /> : <AlertTriangle size={16} />}</span>{toast.text}</motion.div>)}</AnimatePresence></div>;
}
