# <img src="./app-icon.png" width="48" height="48" valign="middle" /> Node Share v3

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-3.0.0-indigo.svg)](#changelog)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-success.svg)](#packages-and-distribution)

Node Share is a premium, cross-platform Wi-Fi file sharing utility built with Electron, Express, and Socket.io. It enables blazing-fast, resumable, local network file and folder transfers between your computers and other devices (like mobile phones) directly in the browser—with **zero internet data** or cables required.

---

## 🖥️ Application Dashboard Mockup

![Dashboard Mockup](./dashboard-mockup.png)

---

## ✨ Core Features in v3.0.0

*   **💬 Unified Session Chat**: Share text notes, Wi-Fi credentials, or links in real-time between your devices in a chat bubble stream.
*   **🚀 Blazing-Fast Raw-Binary Uploads**: Replaced heavy Multipart Form-Data streams with a raw binary buffer streaming endpoint (`application/octet-stream`), cutting CPU/memory overhead and maximizing Wi-Fi speed.
*   **🔄 Fully Resumable Transfers**:
    *   **Uploads**: Automatically slices files into 1MB chunks on the client browser. If disconnected, it queries `/api/upload/status` and resumes from the exact interrupted chunk.
    *   **Downloads**: Supported by HTTP Range requests natively in the Express backend, allowing download pause and resume.
*   **📂 Native Directory picker (Google Drive-Like)**:
    *   **Folder Upload**: Upload whole directories recursively from your browser using `<input webkitdirectory />`—automatically recreating folders and subfolders on the host system with path traversal safety checks.
    *   **Folder Download**: Uses the browser's native **File System Access API** (`showDirectoryPicker`) to download and recreate directory structures directly on client systems without zipping. Falls back to zip streams on mobile.
*   **🎨 Premium Glassmorphism UI**: Beautiful, matching dark glassmorphism dashboard styling for both the Desktop application and Mobile/Client browser page.
*   **📦 Modern Flat Monorepo Structure**: Fully flat yarn/npm workspaces layout under the `packages/` directory for maximum modularity and maintenance.

---

## 📜 Changelog

### v3.0.0 (Latest Release)
*   **Refactored Workspace Layout**: Flattened repository packages under `packages/` (`main`, `renderer`, `server`, `client`).
*   **Added Resumable Chunking**: Sliced uploads into 1MB raw binary packages with status checking.
*   **Added Notes Chat**: Enabled local real-time note sharing between clients.
*   **Added File System Access API**: Recreated directory structures on the client side without zipping.
*   **Implemented electron-builder**: Upgraded packaging to `electron-builder` to generate single installation executables (`.exe`, `.AppImage`, `.deb`, `.zip`).
*   **Security Update**: Removed deprecated `nodeIntegration: true` and enabled `contextIsolation: true` in the Electron main thread.

### v2.0.0
*   Added dynamic IP detection and IP change listeners.
*   Introduced initial QR code generation for hotspot scanning.
*   Added on-the-fly zip downloads for directories.

### v1.0.0
*   Initial crud HTTP-based Express file transfer server.

---

## 🛠️ Prerequisites & Installation

1.  Connect both the host PC and the mobile device/client to the same local network (e.g., connect your PC to your mobile hotspot).
2.  Allow Node Share through your host OS firewalls for private and public networks.

### Distribution Packages (shippable single installers)
Binaries are compiled automatically in the `release/` folder after building:
-   **Windows**: `NodeShare Setup 3.0.0.exe` (NSIS Installer) & `NodeShare-3.0.0-portable.exe`
-   **Linux**: `NodeShare-3.0.0.AppImage` & `main_3.0.0_amd64.deb`
-   **macOS**: `NodeShare-3.0.0-mac.zip`

---

## 💻 Developer Guide

### Workspace Setup
Install root dependencies and link workspaces:
```bash
npm install
```

### Dev Mode
Run concurrently all developer dev servers:
```bash
npm run dev
```

### Production Build
Build React UI packages and package Electron installers:
```bash
# Build React UI packages
npm run build-ui

# Compile multi-platform installer packages via electron-builder
npm run build-app
```
