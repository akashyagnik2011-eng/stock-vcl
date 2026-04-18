// src/App.js
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search, Upload, AlertTriangle, TrendingUp, TrendingDown,
  Package, Clock, Layers, Bell, Settings, ChevronUp, ChevronDown,
  RefreshCw, X, CheckCircle, ArrowUp, ArrowDown, Minus, BarChart2,
  Filter, Download, Sun, Star
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  BarChart, Bar, CartesianGrid
} from 'recharts';
import {
  saveSnapshot, getHistory, getLatestSnapshot, getPreviousSnapshot,
  computeDiff, getTrendData, getSettings, saveSettings, getDefaultSettings,
  getAllItemTrends
} from './utils/storage';
import './App.css';

// ─── PDF Extraction ──────────────────────────────────────────────────────────
async function extractFromPDF(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const pdfjsLib = window['pdfjs-dist/build/pdf'];
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(e.target.result) }).promise;
        let items = [];
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const pageItems = parsePageItems(content.items, p);
          items = [...items, ...pageItems];
        }
        resolve(items);
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function parsePageItems(textItems, pageNum) {
  // Group by Y position (rows), then sort by X (columns) within each row
  const rows = {};
  textItems.forEach((item) => {
    if (!item.str.trim()) return;
    const y = Math.round(item.transform[5] / 5) * 5; // bucket to 5px
    if (!rows[y]) rows[y] = [];
    rows[y].push({ text: item.str.trim(), x: item.transform[4] });
  });

  const sortedRows = Object.keys(rows)
    .sort((a, b) => b - a) // top to bottom
    .map((y) => rows[y].sort((a, b) => a.x - b.x).map((i) => i.text));

  // Skip header rows
  const dataRows = sortedRows.filter((row) => {
    const joined = row.join(' ');
    return !joined.includes('Item Name') && !joined.includes('Page ') && joined.length > 3;
  });

  return parseTableRows(dataRows);
}

function parseTableRows(rows) {
  const items = [];
  const lotRegex = /^\d+\/\d+$|^M\d+$|^S\d+$/;
  const numRegex = /^[\d,]+$/;

  let currentItem = null;
  let currentSupplier = null;

  rows.forEach((row) => {
    // Find lot column index
    const lotIdx = row.findIndex((cell) => lotRegex.test(cell));
    if (lotIdx === -1) return;

    const lot = row[lotIdx];
    const beforeLot = row.slice(0, lotIdx);
    const afterLot = row.slice(lotIdx + 1);

    // Age is typically the number just before lot
    const ageStr = beforeLot[beforeLot.length - 1];
    const age = parseInt(ageStr, 10);
    if (isNaN(age) || age <= 0 || age > 999) return;

    // Words before age = supplier (or item+supplier)
    const textBefore = beforeLot.slice(0, -1);

    // Extract numbers after lot: [u1drums?, u1qty?, u2drums?, u2qty?, sumdrum, sumqty]
    const nums = afterLot
      .map((c) => c.replace(/,/g, ''))
      .filter((c) => /^\d+$/.test(c) || c === '-')
      .map((c) => (c === '-' ? 0 : parseInt(c, 10)));

    if (nums.length < 2) return;

    const sumQty = nums[nums.length - 1];
    const sumDrums = nums[nums.length - 2];

    // Figure out item name vs supplier
    // New item row has full item name; continuation rows might reuse previous
    let itemName = '';
    let supplier = '';

    if (textBefore.length === 0 && currentItem) {
      // Continuation row — likely same item, different supplier/lot
      itemName = currentItem;
      supplier = currentSupplier || '';
    } else if (textBefore.length === 1) {
      supplier = textBefore[0];
      itemName = currentItem || textBefore[0];
    } else {
      // Heuristic: first 1-2 words = item (chemical name), rest = supplier
      const split = findSplit(textBefore);
      itemName = textBefore.slice(0, split).join(' ');
      supplier = textBefore.slice(split).join(' ');
      currentItem = itemName;
      currentSupplier = supplier;
    }

    if (sumQty > 0 || sumDrums > 0) {
      items.push({ itemName, supplier, age, lot, sumDrums, sumQty });
    }
  });

  return items;
}

const CHEMICAL_WORDS = new Set([
  'Acetic', 'Acetone', 'Acetonitrile', 'Anisole', 'Benzene', 'Butyl',
  'Chloroform', 'Cyclo', 'Hexane', 'Hexanone', 'Aniline', 'DIPE', 'DMF',
  'DMSO', 'Ethyl', 'Epoxy', 'Thinner', 'Heptane', 'Acetate', 'IPA', 'Mix',
  'Xylene', 'Toluene', 'Nitro', 'MIBK', 'MEK', 'MDC', 'MFO', 'NBA',
  'NPAC', 'Ortho', 'Propxy', 'Reducer', 'TBA', 'LIR', 'M76', 'MCB',
  'Acid', 'Act', 'HD', 'IP', 'IS', 'EA', 'Per', 'Chloro', 'Ethylene',
  'Sample', 'Opening', 'Rec', 'Paint', 'Solvent', 'Hex',
]);

function findSplit(words) {
  for (let i = words.length - 1; i >= 1; i--) {
    if (CHEMICAL_WORDS.has(words[i - 1]) || /^[A-Z]{2,}$/.test(words[i - 1])) {
      return i;
    }
  }
  return Math.min(2, words.length);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmtQty(n) {
  return (n || 0).toLocaleString('en-IN');
}

function ageLabel(age) {
  if (age <= 30) return { label: 'Fresh', color: '#22c55e' };
  if (age <= 90) return { label: 'Recent', color: '#84cc16' };
  if (age <= 180) return { label: 'Aging', color: '#f59e0b' };
  return { label: 'Old', color: '#ef4444' };
}

// ─── Components ──────────────────────────────────────────────────────────────

function Badge({ children, color = '#6366f1' }) {
  return (
    <span className="badge" style={{ background: color + '22', color }}>
      {children}
    </span>
  );
}

function StatCard({ icon: Icon, label, value, sub, color = '#6366f1', trend }) {
  return (
    <div className="stat-card" style={{ '--accent': color }}>
      <div className="stat-icon"><Icon size={18} /></div>
      <div className="stat-body">
        <span className="stat-label">{label}</span>
        <span className="stat-value">{value}</span>
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
      {trend !== undefined && (
        <div className={`stat-trend ${trend > 0 ? 'up' : trend < 0 ? 'down' : 'flat'}`}>
          {trend > 0 ? <ArrowUp size={12} /> : trend < 0 ? <ArrowDown size={12} /> : <Minus size={12} />}
          {Math.abs(trend).toLocaleString()}
        </div>
      )}
    </div>
  );
}

function InventoryTable({ items, settings }) {
  const [sort, setSort] = useState({ key: 'itemName', dir: 1 });

  const sorted = useMemo(() => {
    return [...items].sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === 'string') return av.localeCompare(bv) * sort.dir;
      return (av - bv) * sort.dir;
    });
  }, [items, sort]);

  const handleSort = (key) => {
    setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }));
  };

  const SortIcon = ({ k }) => {
    if (sort.key !== k) return <ChevronUp size={12} style={{ opacity: 0.3 }} />;
    return sort.dir === 1 ? <ChevronUp size={12} /> : <ChevronDown size={12} />;
  };

  return (
    <div className="table-wrap">
      <table className="inv-table">
        <thead>
          <tr>
            {[
              { k: 'itemName', l: 'Product' },
              { k: 'supplier', l: 'Supplier' },
              { k: 'age', l: 'Age (days)' },
              { k: 'lot', l: 'Lot #' },
              { k: 'sumDrums', l: 'Drums' },
              { k: 'sumQty', l: 'Qty (L)' },
            ].map(({ k, l }) => (
              <th key={k} onClick={() => handleSort(k)}>
                {l} <SortIcon k={k} />
              </th>
            ))}
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((item, idx) => {
            const { label, color } = ageLabel(item.age);
            const isLow = item.sumQty < settings.lowInventoryThreshold || item.sumDrums < settings.lowDrumThreshold;
            return (
              <tr key={idx} className={isLow ? 'row-low' : ''}>
                <td className="cell-item">{item.itemName}</td>
                <td className="cell-supplier">{item.supplier}</td>
                <td>
                  <span className="age-chip" style={{ background: color + '22', color }}>
                    {item.age}d
                  </span>
                </td>
                <td className="cell-mono">{item.lot}</td>
                <td className="cell-num">{item.sumDrums}</td>
                <td className="cell-num">{fmtQty(item.sumQty)}</td>
                <td>
                  {isLow ? (
                    <Badge color="#ef4444">⚠ Low</Badge>
                  ) : (
                    <Badge color="#22c55e">{label}</Badge>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SettingsModal({ settings, onSave, onClose }) {
  const [local, setLocal] = useState(settings);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Alert Settings</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          {[
            { key: 'lowInventoryThreshold', label: 'Low Qty Alert (litres)', min: 0 },
            { key: 'lowDrumThreshold', label: 'Low Drums Alert (count)', min: 0 },
            { key: 'readyToSellMinQty', label: 'Ready-to-Sell Min Qty (L)', min: 0 },
          ].map(({ key, label }) => (
            <div key={key} className="setting-row">
              <label>{label}</label>
              <input
                type="number"
                value={local[key]}
                onChange={(e) => setLocal({ ...local, [key]: parseInt(e.target.value) || 0 })}
              />
            </div>
          ))}
        </div>
        <div className="modal-footer">
          <button className="btn-primary" onClick={() => { onSave(local); onClose(); }}>Save</button>
        </div>
      </div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  const [items, setItems] = useState([]);
  const [uploadDate, setUploadDate] = useState(null);
  const [prevItems, setPrevItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [settings, setSettings] = useState({ ...getDefaultSettings(), ...getSettings() });
  const [showSettings, setShowSettings] = useState(false);
  const [trendItem, setTrendItem] = useState(null);
  const [trendData, setTrendData] = useState([]);
  const [sortAgeDir, setSortAgeDir] = useState('asc');
  const [filterLow, setFilterLow] = useState(false);

  // Load latest snapshot on mount
  useEffect(() => {
    const latest = getLatestSnapshot();
    const prev = getPreviousSnapshot();
    if (latest) {
      setItems(latest.items);
      setUploadDate(latest.date);
    }
    if (prev) setPrevItems(prev.items);
  }, []);

  const handleFileUpload = useCallback(async (file) => {
    if (!file || file.type !== 'application/pdf') {
      setError('Please upload a valid PDF file.');
      return;
    }
    setLoading(true);
    setError(null);
    setSuccess(false);
    try {
      const parsed = await extractFromPDF(file);
      if (parsed.length === 0) throw new Error('No inventory data found in PDF.');
      const today = new Date().toISOString().split('T')[0];
      const prev = getLatestSnapshot();
      if (prev) setPrevItems(prev.items);
      saveSnapshot(today, parsed);
      setItems(parsed);
      setUploadDate(today);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (e) {
      setError(e.message || 'Failed to parse PDF.');
    }
    setLoading(false);
  }, []);

  const onDrop = useCallback((e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files[0] || e.target.files?.[0];
    if (file) handleFileUpload(file);
  }, [handleFileUpload]);

  // Derived data
  const diff = useMemo(() => computeDiff(prevItems, items), [prevItems, items]);

  const filtered = useMemo(() => {
    let result = items;
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(
        (i) => i.itemName?.toLowerCase().includes(q) || i.supplier?.toLowerCase().includes(q) || i.lot?.toLowerCase().includes(q)
      );
    }
    if (filterLow) {
      result = result.filter(
        (i) => i.sumQty < settings.lowInventoryThreshold || i.sumDrums < settings.lowDrumThreshold
      );
    }
    return result;
  }, [items, search, filterLow, settings]);

  const lowAlerts = useMemo(() =>
    items.filter((i) => i.sumQty < settings.lowInventoryThreshold || i.sumDrums < settings.lowDrumThreshold),
    [items, settings]
  );

  const readyToSell = useMemo(() =>
    items.filter((i) => i.sumQty >= settings.readyToSellMinQty),
    [items, settings]
  );

  const byAge = useMemo(() => {
    const sorted = [...items].sort((a, b) => sortAgeDir === 'asc' ? a.age - b.age : b.age - a.age);
    return sorted;
  }, [items, sortAgeDir]);

  const totalQty = useMemo(() => items.reduce((s, i) => s + i.sumQty, 0), [items]);
  const totalDrums = useMemo(() => items.reduce((s, i) => s + i.sumDrums, 0), [items]);

  const uniqueProducts = useMemo(() => new Set(items.map((i) => i.itemName)).size, [items]);

  const showTrend = (itemName) => {
    setTrendItem(itemName);
    setTrendData(getTrendData(itemName));
    setActiveTab('trend');
  };

  const supplierBreakdown = useMemo(() => {
    const map = {};
    items.forEach((i) => {
      map[i.supplier] = (map[i.supplier] || 0) + i.sumQty;
    });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([name, qty]) => ({ name: name.length > 18 ? name.slice(0, 18) + '…' : name, qty }));
  }, [items]);

  const ageDistribution = useMemo(() => {
    const buckets = { '0-30': 0, '31-90': 0, '91-180': 0, '180+': 0 };
    items.forEach((i) => {
      if (i.age <= 30) buckets['0-30']++;
      else if (i.age <= 90) buckets['31-90']++;
      else if (i.age <= 180) buckets['91-180']++;
      else buckets['180+']++;
    });
    return Object.entries(buckets).map(([name, count]) => ({ name, count }));
  }, [items]);

  const tabs = [
    { id: 'overview', label: 'Overview', icon: Layers },
    { id: 'stock', label: 'All Stock', icon: Package },
    { id: 'alerts', label: `Alerts ${lowAlerts.length > 0 ? `(${lowAlerts.length})` : ''}`, icon: AlertTriangle },
    { id: 'changes', label: `New Today ${diff.newStocks.length > 0 ? `(${diff.newStocks.length})` : ''}`, icon: Star },
    { id: 'age', label: 'Age View', icon: Clock },
    { id: 'trend', label: 'Trends', icon: TrendingUp },
  ];

  const hasData = items.length > 0;

  return (
    <div className="app">
      {/* Header */}
      <header className="app-header">
        <div className="header-left">
          <div className="logo">
            <span className="logo-icon">⬡</span>
            <span className="logo-text">SolventIQ</span>
          </div>
          {uploadDate && (
            <span className="upload-date">
              Last updated: {new Date(uploadDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
          )}
        </div>
        <div className="header-right">
          {success && (
            <span className="success-badge">
              <CheckCircle size={14} /> Data loaded
            </span>
          )}
          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Settings">
            <Settings size={16} />
          </button>
          <label className="upload-btn">
            <Upload size={14} />
            Upload PDF
            <input type="file" accept=".pdf" onChange={onDrop} style={{ display: 'none' }} />
          </label>
        </div>
      </header>

      {/* Drop Zone (when no data) */}
      {!hasData && (
        <div
          className="drop-zone"
          onDrop={onDrop}
          onDragOver={(e) => e.preventDefault()}
        >
          <div className="drop-content">
            <div className="drop-icon">📋</div>
            <h2>Upload your daily stock PDF</h2>
            <p>Drag & drop your inventory PDF here, or click below</p>
            <label className="btn-primary large">
              <Upload size={16} />
              Choose PDF File
              <input type="file" accept=".pdf" onChange={onDrop} style={{ display: 'none' }} />
            </label>
            {loading && <div className="loader">Parsing PDF…</div>}
            {error && <div className="error-msg">{error}</div>}
          </div>
        </div>
      )}

      {hasData && (
        <>
          {/* Search + Filter Bar */}
          <div className="search-bar">
            <div className="search-input-wrap">
              <Search size={16} />
              <input
                placeholder="Search product, supplier, lot…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && <button className="clear-btn" onClick={() => setSearch('')}><X size={14} /></button>}
            </div>
            <button
              className={`filter-btn ${filterLow ? 'active' : ''}`}
              onClick={() => setFilterLow((f) => !f)}
            >
              <AlertTriangle size={14} />
              Low Stock Only
            </button>
            {loading && <span className="mini-loader"><RefreshCw size={14} className="spin" /> Parsing…</span>}
            {error && <span className="error-inline">{error}</span>}
          </div>

          {/* Tabs */}
          <nav className="tabs">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`tab ${activeTab === id ? 'active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </nav>

          {/* Tab Content */}
          <main className="main-content">
            {/* OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="overview">
                <div className="stat-grid">
                  <StatCard icon={Package} label="Total Products" value={uniqueProducts} color="#6366f1"
                    sub={`${items.length} lots`} />
                  <StatCard icon={Layers} label="Total Qty" value={`${fmtQty(totalQty)} L`} color="#0ea5e9"
                    trend={diff.changed.reduce((s, i) => s + i.qtyDiff, 0)} />
                  <StatCard icon={Package} label="Total Drums" value={totalDrums.toLocaleString()} color="#8b5cf6" />
                  <StatCard icon={AlertTriangle} label="Low Stock Alerts" value={lowAlerts.length}
                    color="#ef4444" sub="Click Alerts tab" />
                  <StatCard icon={Star} label="New Lots Today" value={diff.newStocks.length} color="#f59e0b" />
                  <StatCard icon={CheckCircle} label="Ready to Sell" value={readyToSell.length}
                    color="#22c55e" sub={`≥ ${settings.readyToSellMinQty}L`} />
                </div>

                <div className="charts-row">
                  <div className="chart-card">
                    <h4>Top 10 Suppliers by Volume</h4>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={supplierBreakdown} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} width={120} />
                        <Tooltip
                          formatter={(v) => [fmtQty(v) + ' L', 'Qty']}
                          contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                        />
                        <Bar dataKey="qty" fill="#6366f1" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="chart-card">
                    <h4>Age Distribution</h4>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={ageDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                        <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#94a3b8' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <Tooltip
                          formatter={(v) => [v + ' lots', 'Count']}
                          contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                        />
                        <Bar dataKey="count" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Suggestions */}
                <div className="suggestions-card">
                  <h4>💡 Suggestions to improve your operations</h4>
                  <ul>
                    <li><strong>Set reorder points</strong> — Define minimum quantity per product. You'll get auto-alerts before stock runs critical.</li>
                    <li><strong>Track supplier performance</strong> — Compare average age at delivery per supplier to find who delivers freshest stock.</li>
                    <li><strong>Prioritize old stock</strong> — Items aged 180+ days should be flagged for clearance or quality check before selling.</li>
                    <li><strong>Weekly trend exports</strong> — Use the Trend tab to see which products move fast vs stay stagnant. Plan purchases accordingly.</li>
                    <li><strong>Lot-level costing</strong> — If you add purchase rate per lot, you can calculate FIFO value of your inventory automatically.</li>
                    <li><strong>Supplier diversification</strong> — Some products (like Toluene from M J Chemicals: 22,825L) are heavily single-sourced. Consider backup suppliers.</li>
                  </ul>
                </div>
              </div>
            )}

            {/* ALL STOCK */}
            {activeTab === 'stock' && (
              <div>
                <div className="tab-header">
                  <h3>All Stock <span className="count-chip">{filtered.length} lots</span></h3>
                </div>
                <InventoryTable items={filtered} settings={settings} />
              </div>
            )}

            {/* ALERTS */}
            {activeTab === 'alerts' && (
              <div>
                <div className="tab-header">
                  <h3>Low Inventory Alerts <span className="count-chip alert">{lowAlerts.length}</span></h3>
                  <span className="tab-hint">Items below {settings.lowInventoryThreshold}L or {settings.lowDrumThreshold} drums</span>
                </div>
                {lowAlerts.length === 0 ? (
                  <div className="empty-state">
                    <CheckCircle size={40} color="#22c55e" />
                    <p>All inventory is above threshold. 🎉</p>
                  </div>
                ) : (
                  <InventoryTable items={lowAlerts} settings={settings} />
                )}
              </div>
            )}

            {/* NEW TODAY */}
            {activeTab === 'changes' && (
              <div>
                <div className="tab-header">
                  <h3>Changes Since Last Upload</h3>
                </div>
                {prevItems.length === 0 ? (
                  <div className="empty-state">
                    <p>Upload a second PDF tomorrow to see what's new or changed.</p>
                  </div>
                ) : (
                  <div className="changes-grid">
                    <div className="change-section new">
                      <h4><Star size={14} /> New Lots Added ({diff.newStocks.length})</h4>
                      {diff.newStocks.length === 0 ? <p className="none-msg">No new lots today.</p> : (
                        <InventoryTable items={diff.newStocks} settings={settings} />
                      )}
                    </div>
                    <div className="change-section changed">
                      <h4><RefreshCw size={14} /> Qty Changed ({diff.changed.length})</h4>
                      {diff.changed.length === 0 ? <p className="none-msg">No quantity changes.</p> : (
                        <div className="table-wrap">
                          <table className="inv-table">
                            <thead>
                              <tr>
                                <th>Product</th><th>Lot</th><th>Previous Qty</th><th>New Qty</th><th>Change</th>
                              </tr>
                            </thead>
                            <tbody>
                              {diff.changed.map((item, i) => (
                                <tr key={i}>
                                  <td>{item.itemName}</td>
                                  <td className="cell-mono">{item.lot}</td>
                                  <td className="cell-num">{fmtQty(item.prevQty)}</td>
                                  <td className="cell-num">{fmtQty(item.sumQty)}</td>
                                  <td>
                                    <span className={`diff-chip ${item.qtyDiff > 0 ? 'up' : 'down'}`}>
                                      {item.qtyDiff > 0 ? '+' : ''}{fmtQty(item.qtyDiff)}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                    <div className="change-section removed">
                      <h4><X size={14} /> Lots Cleared ({diff.removed.length})</h4>
                      {diff.removed.length === 0 ? <p className="none-msg">No lots cleared.</p> : (
                        <InventoryTable items={diff.removed} settings={settings} />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* AGE VIEW */}
            {activeTab === 'age' && (
              <div>
                <div className="tab-header">
                  <h3>Stock by Age</h3>
                  <div className="age-sort-btns">
                    <button
                      className={`filter-btn ${sortAgeDir === 'asc' ? 'active' : ''}`}
                      onClick={() => setSortAgeDir('asc')}
                    >
                      <TrendingUp size={13} /> Newest First
                    </button>
                    <button
                      className={`filter-btn ${sortAgeDir === 'desc' ? 'active' : ''}`}
                      onClick={() => setSortAgeDir('desc')}
                    >
                      <TrendingDown size={13} /> Oldest First
                    </button>
                  </div>
                </div>
                <div className="age-legend">
                  {[
                    { color: '#22c55e', label: '0–30 days: Fresh' },
                    { color: '#84cc16', label: '31–90 days: Recent' },
                    { color: '#f59e0b', label: '91–180 days: Aging' },
                    { color: '#ef4444', label: '180+ days: Old' },
                  ].map(({ color, label }) => (
                    <span key={label} className="legend-item">
                      <span className="legend-dot" style={{ background: color }} />
                      {label}
                    </span>
                  ))}
                </div>
                <InventoryTable items={search ? filtered : byAge} settings={settings} />
              </div>
            )}

            {/* TRENDS */}
            {activeTab === 'trend' && (
              <div>
                <div className="tab-header">
                  <h3>Historical Trends</h3>
                  <span className="tab-hint">Upload a PDF daily to build trend data</span>
                </div>
                {trendItem && trendData.length > 1 ? (
                  <div className="chart-card full">
                    <div className="chart-header">
                      <h4>{trendItem} — Qty over time</h4>
                      <button className="icon-btn" onClick={() => { setTrendItem(null); setTrendData([]); }}>
                        <X size={14} />
                      </button>
                    </div>
                    <ResponsiveContainer width="100%" height={260}>
                      <LineChart data={trendData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                        <Tooltip
                          formatter={(v) => [fmtQty(v) + ' L', 'Qty']}
                          contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                        />
                        <Line type="monotone" dataKey="qty" stroke="#6366f1" strokeWidth={2} dot={{ r: 4, fill: '#6366f1' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="trend-hint">
                    {Object.keys(getHistory()).length < 2
                      ? <p className="empty-state">Upload PDFs on multiple days to unlock trend charts. Each upload is saved automatically.</p>
                      : <p className="empty-state">Click a product below to see its trend.</p>}
                  </div>
                )}
                <div className="trend-product-list">
                  {[...new Set(items.map((i) => i.itemName))].sort().map((name) => (
                    <button key={name} className={`trend-product-btn ${trendItem === name ? 'active' : ''}`}
                      onClick={() => showTrend(name)}>
                      <TrendingUp size={12} />
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </main>

          {/* Re-upload area */}
          <div className="reupload-bar">
            <label className="reupload-label">
              <RefreshCw size={13} />
              Update today's stock
              <input type="file" accept=".pdf" onChange={onDrop} style={{ display: 'none' }} />
            </label>
          </div>
        </>
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onSave={(s) => { setSettings(s); saveSettings(s); }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
