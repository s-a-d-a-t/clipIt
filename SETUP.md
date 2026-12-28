# ClipIt Setup & Usage Guide

This guide explains how to install, configure, and use **ClipIt** from GitHub on modern GNOME Shell distributions (GNOME 45–49, including Ubuntu 23.10+, 24.04 LTS, 24.10+, Fedora, Arch, and Debian).

## Requirements

* GNOME Shell 45–49 (Wayland or X11)
* `git`
* `glib-compile-schemas` (included in `libglib2.0-bin` / `libglib2.0-dev-bin`)

If `glib-compile-schemas` is not installed (Ubuntu/Debian):

```bash
sudo apt update && sudo apt install -y git libglib2.0-bin
```

---

## 1. Clone the Repository

```bash
git clone https://github.com/s-a-d-a-t/clipIt.git
cd clipIt
```

---

## 2. Compile the GSettings Schema

```bash
glib-compile-schemas schemas/
```

---

## 3. Install the Extension

Install ClipIt into your user GNOME Shell extensions directory (no `sudo` required):

```bash
mkdir -p ~/.local/share/gnome-shell/extensions/clipit@local
cp -r metadata.json extension.js clipboardMonitor.js historyManager.js storage.js popup.js prefs.js stylesheet.css schemas ~/.local/share/gnome-shell/extensions/clipit@local/
```

---

## 4. Free the `Super + V` Shortcut (Recommended)

By default, GNOME binds both `Super + V` and `Super + M` to the notification tray. To let ClipIt use `Super + V` while keeping `Super + M` for notifications:

```bash
gsettings set org.gnome.shell.keybindings toggle-message-tray "['<Super>m']"
```

*(To restore GNOME's default later: `gsettings reset org.gnome.shell.keybindings toggle-message-tray`)*

---

## 5. Reload Session & Enable ClipIt

On Wayland, GNOME Shell only scans new extension folders when a login session starts:

1. **Log out and log back in.**
2. Enable ClipIt:
   ```bash
   gnome-extensions enable clipit@local
   ```
3. Verify it is active:
   ```bash
   gnome-extensions info clipit@local
   ```

---

## 6. How to Use

* **Open ClipIt:** Press **`Super + V`** or click the clipboard icon in the top-right panel.
* **Restore an item:** Click it, or use `Up` / `Down` and press `Enter`. ClipIt restores the text or image to your system clipboard so you can paste it with `Ctrl + V` (or `Ctrl + Shift + V` in terminals).
* **Search & Filter:** Type immediately to search, or click **All**, **Text**, or **Images**.
* **Pin / Unpin:** Click the pin icon or press `Ctrl + P` on the selected item. Pinned items survive history limits and **Clear**.
* **Delete:** Click the trash icon or press `Shift + Delete` (or `Delete` when the search bar is empty).
* **Private Mode:** Click **Private** in the popup header (or toggle it from the top-right menu) to pause clipboard capture.
* **Preferences:** Run `gnome-extensions prefs clipit@local` or select **Preferences** from the top-right menu to configure history limit, image capture, max image size, whitespace filtering, and copy/restore notifications.

---

## 7. Updating from GitHub

```bash
cd clipIt
git pull
glib-compile-schemas schemas/
cp -r metadata.json extension.js clipboardMonitor.js historyManager.js storage.js popup.js prefs.js stylesheet.css schemas ~/.local/share/gnome-shell/extensions/clipit@local/
```

Then **log out and log back in** for GNOME Shell to load the updated files.

---

## 8. Disabling, Uninstalling & Recovery

* **Disable:**
  ```bash
  gnome-extensions disable clipit@local
  ```
* **Uninstall extension files:**
  ```bash
  rm -rf ~/.local/share/gnome-shell/extensions/clipit@local
  ```
  *(Saved history remains in `~/.local/share/clipit/` unless you also remove that folder.)*
* **Emergency recovery (disable all user extensions):**
  ```bash
  gsettings set org.gnome.shell disable-user-extensions true
  ```
