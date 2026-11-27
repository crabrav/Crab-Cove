# 🦀 Crab Cove

A universal desktop game launcher and library manager that scans, organizes, and launches your entire PC game collection from one place.

---

## ✨ Core Features

### 🔍 Automated & Manual Game Discovery
* **Multi-Source Library Scanning:** Automatically scans your drives and installed storefronts to detect your existing PC games without requiring manual setup.
* **Non-Blocking Background Indexing:** Uses dedicated background worker threads to scan large game directories quickly while keeping the interface smooth and responsive.
* **Manual Game Importing:** Easily add standalone, DRM-free, or custom-installed executables directly into your library.
* **Smart Title Cleanup:** Automatically formats and cleans up raw folder or executable names into readable game titles.

### 📚 Unified Library & Persistent Storage
* **Centralized Collection:** Combines auto-detected titles and manually added games into a single, unified library view.
* **Persistent Library Data:** Saves your game entries, custom metadata, launch configurations, and user settings locally so your library is always ready when you open the app.

### 🚀 Launching & Session Tracking
* **One-Click Game Launching:** Launch any title directly from the interface, regardless of where it is installed on your system.
* **Active Process Monitoring:** Automatically detects when a launched game starts running and monitors its active process in the background.
* **Automatic Session Tracking:** Logs your play sessions from launch to exit so you can keep track of your gaming activity.

### 🎨 Personalization & Power-User Tools
* **Dynamic Accent Theming:** Customize the look and feel of the launcher with adaptive accent colors.
* **Command-Line Support (CLI):** Supports command-line arguments and launch flags for advanced users and custom shortcuts.

---

## 📥 Installation
1. Head over to the [**Releases**](../../releases) page on the right side of this repository.
2. Download the latest `.zip` archive for Windows.
3. Extract the folder anywhere on your PC and run **`Crab Cove.exe`**.

---

## 🗺️ Planned Updates (Roadmap)

### 🌐 Expanded Library & Discovery
- [ ] **More Storefronts & Platforms:** Add automatic detection for additional PC gaming platforms and subscription libraries to make Crab Cove truly universal.
- [ ] **Watched Folders:** Automatically monitor custom game directories and import newly installed titles in real time without manual re-scans.
- [ ] **Automatic Cover Art:** Search and fetch high-resolution cover artwork automatically for custom and standalone games.

### 🛠️ Library Management & Convenience
- [ ] **One-Click Game Management:** Install, uninstall, and verify game files directly from the launcher with a live download progress ring on game cards.
- [ ] **Collections, Tags & Backlog Tracking:** Organize games with custom collections, tags, backlog statuses (*Not Started*, *Playing*, *Finished*), and playtime sorting.
- [ ] **"Pick a Game for Me":** Random game picker with smart filters like *Under 5 GB* or *Never Played*.
- [ ] **Per-Game Launch Options:** Configure custom launch arguments, administrator privileges, or alternate executables for individual titles.
- [ ] **Built-In Update Checker:** Automatically check for and notify you when a new version of Crab Cove is released.

### 📊 Insights & Customization
- [ ] **Storage View:** Breakdown of which games take up the most space across each of your drives.
- [ ] **Play Stats & Recaps:** Track weekly hours, most-played titles, play streaks, and yearly gaming recaps.
- [ ] **Screenshots Gallery:** View local game screenshots in a dedicated gallery strip inside each game's details page.
- [ ] **UI Sound Effects & Extra Themes:** Optional, toggleable sound effects (selection pops and launch whooshes) alongside expanded color themes.

### 🖥️ Windows Integration
- [ ] **System & Taskbar Shortcuts:** Launch on Windows startup, summon Crab Cove from anywhere with a global hotkey, and quick-launch recent games from the taskbar right-click menu.
- [ ] **Discord Rich Presence:** Display your currently active game as a "Playing" status on Discord.
- [ ] **Code Signing & Package Manager Support:** Verified publisher signing to remove Windows SmartScreen warnings, plus easy installation via `winget`.
