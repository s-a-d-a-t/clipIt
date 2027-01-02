# ClipIt

A lightweight, native clipboard history extension for GNOME Shell 45–49 (Ubuntu 23.10+, 24.04 LTS, 24.10+, and other GNOME Linux distributions).

## Tech Stack

* **Language & Runtime:** JavaScript (ES Modules) running on GJS
* **Target Environment:** GNOME Shell 45–49 on Wayland or X11 (tested on Ubuntu 24.04 LTS / GNOME 46 Wayland)
* **UI & Styling:** GNOME Shell Toolkit (`St`), `Clutter`, `Libadwaita` (`Adw`) & `GTK 4` (preferences), CSS
* **Platform APIs:** `Meta.Selection` & `St.Clipboard` (clipboard), `Gio` & `GLib` (async file I/O, SHA-256 hashing), `GdkPixbuf` (thumbnails), `GSettings` (preferences)

## Features

* **Text & Image Capture:** Automatically detects copied text, URLs, screenshots, and images via `Meta.Selection` and `St.Clipboard`.
* **Local Persistence:** Stores history and image/thumbnail files locally under `~/.local/share/clipit/` using atomic file writes (no Base64 blobs in JSON, no external databases or daemons).
* **Popup Interface (`Super + V`):**
  * Live search bar and type filter tabs (`All`, `Text`, `Images`, `Emoji`).
  * Built-in Emoji picker tab with categorized emojis, category search, and one-click insertion.
  * Pinned and Recent sections with image thumbnails and URL/size metadata.
  * Auto-paste on selection (optional, via Preferences) and top-bar indicator menu for quick access, Private Mode, clearing unpinned items, and Preferences.
* **Privacy & Preferences:**
  * Private Mode to pause clipboard monitoring.
  * Configurable history limit (`10`–`500`, default `50`), popup size (`width` / `height` in pixels), max image size (`1`–`50 MB`), whitespace-only filtering, auto-paste toggle, Emoji tab toggle, and optional copy/restore notifications.

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| Global | `Super + V` | Open or close ClipIt popup |
| Popup | `Up` / `Down` | Move selection |
| Popup | `Enter` | Restore selected item to clipboard |
| Popup | `Ctrl + P` | Pin or unpin selected item |
| Popup | `Shift + Delete` (or `Delete` when search is empty) | Delete selected item |
| Popup | `Esc` | Close popup |

---

## Project Structure

```text
clipIt/
├── metadata.json          # Extension metadata (GNOME Shell 45–49)
├── extension.js           # Lifecycle, top-bar menu, keybinding, settings wiring
├── clipboardMonitor.js    # Isolated Meta.Selection & St.Clipboard wrapper
├── historyManager.js      # Deduplication, pinning, search, history limits
├── storage.js             # Local storage & async GdkPixbuf thumbnails
├── popup.js               # Native St popup UI & keyboard navigation
├── emojiData.js           # Categorized emoji set for the Emoji tab
├── prefs.js               # Adwaita preferences window
├── stylesheet.css         # Popup styling
└── schemas/
    └── org.gnome.shell.extensions.clipit.gschema.xml
```

User data is stored separately in:

```text
~/.local/share/clipit/
├── history.json
├── images/
└── thumbnails/
```

---

## Setup & Installation

### 1. Compile the GSettings Schema

```bash
glib-compile-schemas schemas/
```

### 2. Install to User Extensions Directory

```bash
mkdir -p ~/.local/share/gnome-shell/extensions/clipit@local
cp -r metadata.json extension.js clipboardMonitor.js historyManager.js storage.js popup.js emojiData.js prefs.js stylesheet.css schemas ~/.local/share/gnome-shell/extensions/clipit@local/
```

### 3. Free `Super + V` (Optional, Recommended)

GNOME Shell binds `Super + V` and `Super + M` to the notification tray by default. To let ClipIt use `Super + V` while keeping `Super + M` for notifications:

```bash
gsettings set org.gnome.shell.keybindings toggle-message-tray "['<Super>m']"
```

*(To restore the default later: `gsettings reset org.gnome.shell.keybindings toggle-message-tray`)*

### 4. Reload GNOME Session & Enable

On Wayland, GNOME Shell scans new extension folders on login:

1. **Log out and log back in.**
2. Enable ClipIt:
   ```bash
   gnome-extensions enable clipit@local
   ```
3. Open Preferences (optional):
   ```bash
   gnome-extensions prefs clipit@local
   ```

---

## Troubleshooting & Recovery

* **Check extension status:**
  ```bash
  gnome-extensions info clipit@local
  ```
* **View logs:**
  ```bash
  journalctl -f -o cat /usr/bin/gnome-shell | grep --line-buffered -i "ClipIt"
  ```
* **Disable ClipIt:**
  ```bash
  gnome-extensions disable clipit@local
  ```
* **Emergency recovery (disable all user extensions):**
  ```bash
  gsettings set org.gnome.shell disable-user-extensions true
  ```
