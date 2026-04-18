// src/utils/storage.js
// Manages daily snapshots for trend analysis

const STORAGE_KEY = 'solvent_inventory_history';
const SETTINGS_KEY = 'solvent_inventory_settings';

export function saveSnapshot(date, items) {
  const history = getHistory();
  const dateStr = date || new Date().toISOString().split('T')[0];
  history[dateStr] = items;
  // Keep last 90 days
  const keys = Object.keys(history).sort();
  if (keys.length > 90) {
    keys.slice(0, keys.length - 90).forEach((k) => delete history[k]);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  return dateStr;
}

export function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

export function getLatestSnapshot() {
  const history = getHistory();
  const keys = Object.keys(history).sort();
  if (keys.length === 0) return null;
  return { date: keys[keys.length - 1], items: history[keys[keys.length - 1]] };
}

export function getPreviousSnapshot() {
  const history = getHistory();
  const keys = Object.keys(history).sort();
  if (keys.length < 2) return null;
  return { date: keys[keys.length - 2], items: history[keys[keys.length - 2]] };
}

export function getSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function getDefaultSettings() {
  return {
    lowInventoryThreshold: 200, // qty below this = alert
    lowDrumThreshold: 2,        // drums below this = alert
    readyToSellMinAge: 0,       // min age for ready to sell
    readyToSellMinQty: 100,     // min qty for ready to sell
  };
}

// Compute diff between two snapshots
export function computeDiff(prevItems, currItems) {
  const prevMap = {};
  (prevItems || []).forEach((item) => {
    const key = `${item.itemName}__${item.lot}`;
    prevMap[key] = item;
  });

  const currMap = {};
  (currItems || []).forEach((item) => {
    const key = `${item.itemName}__${item.lot}`;
    currMap[key] = item;
  });

  const newStocks = [];
  const removed = [];
  const changed = [];

  Object.entries(currMap).forEach(([key, curr]) => {
    if (!prevMap[key]) {
      newStocks.push({ ...curr, changeType: 'new' });
    } else {
      const prev = prevMap[key];
      if (prev.sumQty !== curr.sumQty || prev.sumDrums !== curr.sumDrums) {
        changed.push({
          ...curr,
          prevQty: prev.sumQty,
          qtyDiff: curr.sumQty - prev.sumQty,
          changeType: 'changed',
        });
      }
    }
  });

  Object.entries(prevMap).forEach(([key, prev]) => {
    if (!currMap[key]) {
      removed.push({ ...prev, changeType: 'removed' });
    }
  });

  return { newStocks, removed, changed };
}

export function getTrendData(itemName) {
  const history = getHistory();
  const keys = Object.keys(history).sort().slice(-30);
  return keys.map((date) => {
    const items = history[date] || [];
    const totalQty = items
      .filter((i) => i.itemName === itemName)
      .reduce((sum, i) => sum + i.sumQty, 0);
    return { date, qty: totalQty };
  });
}

export function getAllItemTrends() {
  const history = getHistory();
  const keys = Object.keys(history).sort().slice(-14);
  if (keys.length === 0) return [];

  const allItems = new Set();
  keys.forEach((date) => {
    (history[date] || []).forEach((item) => allItems.add(item.itemName));
  });

  return Array.from(allItems).map((itemName) => ({
    itemName,
    trend: keys.map((date) => {
      const items = history[date] || [];
      const qty = items
        .filter((i) => i.itemName === itemName)
        .reduce((sum, i) => sum + i.sumQty, 0);
      return { date, qty };
    }),
  }));
}
