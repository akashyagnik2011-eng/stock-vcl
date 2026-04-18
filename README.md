# SolventIQ — Inventory Dashboard

A daily inventory management dashboard for solvent stock. Upload your PDF every morning and get instant insights.

## Features

- **PDF Upload** — drag & drop or click to upload daily stock PDF
- **Overview Dashboard** — total qty, drums, alerts, new lots at a glance
- **All Stock Table** — sortable by any column, filterable
- **Low Inventory Alerts** — items below your defined threshold
- **New Today** — see what lots were added or changed since yesterday
- **Age View** — sort by newest or oldest stock
- **Trends** — historical qty trends per product (builds as you upload daily)
- **Search** — find any product, supplier, or lot instantly
- **Settings** — configure your own alert thresholds

## Getting Started (Local)

```bash
npm install
npm start
```

The app runs at http://localhost:3000

## Deploy to Vercel

### Option 1: Via GitHub (Recommended)

1. Push this folder to a GitHub repository
2. Go to [vercel.com](https://vercel.com) → "Add New Project"
3. Import your GitHub repo
4. Vercel auto-detects Create React App settings
5. Click **Deploy** — done!

### Option 2: Via Vercel CLI

```bash
npm install -g vercel
vercel
```

## How to Use

1. Open the app each morning
2. Upload your daily stock PDF (drag & drop or click "Upload PDF")
3. The app parses and stores the data automatically
4. Switch between tabs to explore:
   - **Overview** — KPIs and charts
   - **All Stock** — full sortable table
   - **Alerts** — low inventory items
   - **New Today** — changes from yesterday
   - **Age View** — sort oldest/newest
   - **Trends** — after 2+ days of uploads

## Data Storage

All data is stored in your browser's localStorage — nothing leaves your device. Data is kept for 90 days for trend analysis.

## Configuring Alerts

Click the ⚙️ Settings icon in the top-right to set:
- **Low Qty Alert** — flag items below X litres
- **Low Drums Alert** — flag items below X drums
- **Ready-to-Sell Min Qty** — minimum quantity to appear in ready-to-sell count
