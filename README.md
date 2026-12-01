<div align="center">
  <img src="docs/images/opsflow-banner.jpg" alt="OpsFlow 360 — Logistics & EWM Control Tower" width="100%" />

  <br /><br />

  # OpsFlow 360 — Logistics & EWM Control Tower

  **End-to-End 3-Way Container Operations Control: Customs/DUA · SAP S/4HANA & EWM · Quality Control · Mov 101 / Mov 641**

  <p>
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-8.4-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
    <img src="https://img.shields.io/badge/PWA-Offline_Ready-1D4ED8?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA Ready" />
  </p>

  <p>
    <a href="#key-capabilities">Capabilities</a> •
    <a href="#interface-preview">Interface</a> •
    <a href="#3-way-operational-pipeline">Workflow</a> •
    <a href="#system-architecture">Architecture</a> •
    <a href="#quick-start">Quick Start</a> •
    <a href="#distribution--releases">Releases</a>
  </p>
</div>

---

## Overview

**OpsFlow 360** is a specialized logistics and warehouse operations control tower built for teams managing import containers across **Customs (DUA)**, **SAP S/4HANA & EWM**, **Quality Control (QC)**, and **Inventory Movement Closures (Mov 101 / Mov 641)**.

It replaces error-prone manual spreadsheet tracking with a deterministic workflow engine, automated data hygiene checks, split-shipment (`Parte B` / Radar) reconciliation, executive Excel reporting, and optional live two-way sync with Google Sheets.

---

## Key Capabilities

| Module | What It Does |
| :--- | :--- |
| **3-Way Operational Board** | Tracks every container across 6 standardized stages with semantic status badges, aging alerts, and instant drill-down filtering. |
| **Guided Milestone Wizard** | Step-by-step assistant to advance milestones, validate SAP references (`PO 43...`, `Pedido 41...`, `VL31N`, `EWM`, `HU`), and auto-update dependent stages. |
| **Radar & Split-Shipment Cross-Check** | Matches pasted or imported Radar reports against active containers/POs to track pending units, balances, ETAs, and `Parte B` split shipments. |
| **Data Hygiene Engine** | Flags duplicate container IDs, missing SAP links, inconsistent stage combinations, and containers aging without Quality Control. |
| **SAP Notification Generator** | Generates ready-to-send operational status messages for SAP/EWM handoffs with one-click copy. |
| **Executive `.xlsx` Export** | Builds a formatted 3-tab Excel workbook (`Dashboard`, `Maestro Contenedores`, `Catalogos`) with live formulas, dropdown validations, and print-ready layout. |
| **Google Sheets Live Sync** | Optional two-way synchronization via Firebase Google OAuth + Google Sheets API, with local-first persistence. |
| **PWA & Portable Build** | Works offline as an installable PWA or compiles into a single self-contained HTML file (`OpsFlow_360_Portable.html`). |

---

## Interface Preview

<table>
  <tr>
    <td width="50%">
      <strong>Control Tower Dashboard</strong><br />
      Real-time KPIs, 6-stage funnel metrics, and Quality Control aging alerts.
      <br /><br />
      <img src="docs/images/screen-dashboard.png" alt="OpsFlow 360 Dashboard" width="100%" />
    </td>
    <td width="50%">
      <strong>Master Container Log</strong><br />
      3-Way operational tracking across Customs, SAP EWM, QC, Mov 101, and Mov 641.
      <br /><br />
      <img src="docs/images/screen-table.png" alt="Master Container Table" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Guided Milestone Wizard</strong><br />
      Step-by-step milestone updates with SAP reference validation and auto-gating.
      <br /><br />
      <img src="docs/images/screen-wizard.png" alt="Guided Milestone Wizard" width="100%" />
    </td>
    <td width="50%">
      <strong>Data Hygiene, Sync & Export</strong><br />
      Automated hygiene checks, Google Sheets live sync, JSON backup, and Excel export.
      <br /><br />
      <img src="docs/images/screen-hygiene.png" alt="Hygiene, Sync and Export" width="100%" />
    </td>
  </tr>
</table>

---

## 3-Way Operational Pipeline

Every container flows through six deterministic stages, with automatic downstream gating and optional Radar split-shipment tracking:

```mermaid
flowchart LR
    S1["1. Customs & DUA\nDocs & Arrival"] --> S2["2. SAP / EWM Intake\nVL31N · EWM · HU"]
    S2 --> S3["3. Blind Putaway\nMontaje a Ciegas"]
    S3 --> S4["4. Quality Control\nZDescarga / CC"]
    S4 --> S5["5. Receipt Closure\nMov 101"]
    S5 --> S6["6. Dispatch Closure\nMov 641"]

    S4 -.->|"Pending CC Aging"| ALERT["Aging Alert\nBlocks Mov 101 & 641"]
    S2 -.->|"Split Shipment"| RADAR["Radar Cross-Check\nPending Units & Parte B"]

    classDef stage fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#F8FAFC;
    classDef warn fill:#451A03,stroke:#F59E0B,stroke-width:2px,color:#FEF3C7;
    classDef radar fill:#083344,stroke:#06B6D4,stroke-width:2px,color:#ECFEFF;

    class S1,S2,S3,S4,S5,S6 stage;
    class ALERT warn;
    class RADAR radar;
```

---

## System Architecture

```mermaid
flowchart TD
    subgraph UI["Presentation Layer (React 19 + Tailwind v4)"]
        DASH["Dashboard & KPIs"]
        TABLE["Master Container Table"]
        WIZARD["Guided Milestone Wizard"]
        RADAR_UI["Radar Cross-Check Modal"]
        HYGIENE_UI["Hygiene, Sync & Export"]
    end

    subgraph CORE["Core Domain Engines (TypeScript)"]
        WF["workflowEngine.ts\nStage Rules · Aging · Hygiene"]
        RM["radarMatcher.ts\nFuzzy Container/PO Matching"]
        EX["excelService.ts\nExcelJS 3-Tab Generator"]
    end

    subgraph DATA["Persistence & Integrations"]
        LS[("LocalStorage\nOffline-First State")]
        XLSX[("Excel (.xlsx)\nImport / Export")]
        GS[("Google Sheets API\nvia Firebase OAuth")]
    end

    UI --> CORE
    WF --> LS
    RM --> LS
    EX --> XLSX
    HYGIENE_UI --> GS

    classDef layer fill:#1E293B,stroke:#475569,color:#F8FAFC;
    classDef node fill:#0F172A,stroke:#3B82F6,color:#E2E8F0;
    class UI,CORE,DATA layer;
    class DASH,TABLE,WIZARD,RADAR_UI,HYGIENE_UI,WF,RM,EX,LS,XLSX,GS node;
```

---

## Quick Start

### Prerequisites

- **Node.js 20+** and **npm**

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment (Optional — for Google Sheets Sync)

Copy the example environment file and add your Firebase Web OAuth credentials:

```bash
cp .env.example .env.local
```

<details>
<summary><strong>View environment variables</strong></summary>

| Variable | Required | Description |
| :--- | :---: | :--- |
| `VITE_FIREBASE_PROJECT_ID` | Optional | Firebase project ID for Google OAuth |
| `VITE_FIREBASE_APP_ID` | Optional | Firebase Web App ID |
| `VITE_FIREBASE_API_KEY` | Optional | Firebase Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional | Firebase Auth domain (`*.firebaseapp.com`) |
| `VITE_FIREBASE_STORAGE_BUCKET` | Optional | Firebase Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional | Firebase sender ID |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional | Optional Analytics measurement ID |

> **Note:** The app runs 100% locally with `LocalStorage`, `.json` backups, and `.xlsx` import/export even if no Firebase variables are configured.

</details>

### 3. Start Development Server

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Vite development server on port `3000` |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run build` | Builds production PWA bundle into `dist/` |
| `npm run build:portable` | Compiles a single self-contained HTML file (`portable/OpsFlow_360_Portable.html`) |
| `npm run package:release` | Runs typecheck, builds Web/PWA + Portable bundles, and generates versioned ZIPs + `SHA256SUMS.txt` in `release/` |
| `npm run preview` | Previews the production build locally |

---

## Distribution & Releases

### Automated GitHub Releases

Every push to `main` is verified by **GitHub Actions CI** (`.github/workflows/ci.yml`). Pushing a semantic version tag automatically builds and publishes a **GitHub Release** (`.github/workflows/release.yml`) with four downloadable assets:

- `OpsFlow-360-vX.Y.Z-Portable.zip` — Offline single-file HTML + Windows local launcher (`Abrir_Con_Google_Sheets.bat`) + instructions
- `OpsFlow-360-vX.Y.Z-Web-PWA.zip` — Production static/PWA bundle ready for any web host or CDN
- `OpsFlow_360_Portable.html` — Standalone single-file offline application
- `SHA256SUMS.txt` — SHA-256 verification checksums

To publish a new release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

### Local Release Packaging

To generate the full `release/` bundle locally:

```bash
npm run package:release
```

---

## Portable Single-File Mode

Need to run **OpsFlow 360** on a machine without Node.js?

1. Run `npm run build:portable` (or `empaquetar_portable.bat` on Windows).
2. Open `portable/OpsFlow_360_Portable.html` directly in Chrome or Edge for full offline usage.
3. For Google Sheets OAuth on Windows without Node.js, launch `portable/Abrir_Con_Google_Sheets.bat`, which serves the single-file app over `http://localhost:4173`.

---

<details>
<summary><strong>Project Structure</strong></summary>

```text
opsflow-360/
├── docs/
│   └── images/                 # Documentation assets & hero banner
├── portable/                   # Portable launcher scripts & instructions
├── public/                     # PWA icons & manifest assets
├── src/
│   ├── components/             # Dashboard, Table, Wizard, Radar & Hygiene UI
│   ├── data/                   # Clean initial state definitions
│   ├── hooks/                  # PWA installation & lifecycle hooks
│   ├── lib/
│   │   ├── excelService.ts     # 3-tab ExcelJS report generator & importer
│   │   ├── firebaseConfig.ts   # Environment-driven Firebase config
│   │   ├── googleAuth.ts       # Google OAuth popup flow
│   │   ├── googleSheetsService.ts
│   │   ├── portableDownload.ts
│   │   ├── radarMatcher.ts     # Split-shipment & Radar matching engine
│   │   └── workflowEngine.ts   # 6-stage state machine & hygiene rules
│   └── types/                  # TypeScript domain models
├── .env.example                # Environment template
├── vite.config.ts              # Vite + PWA configuration
└── vite.portable.config.ts     # Single-file HTML bundle configuration
```

</details>
