import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {EMOJI_CATEGORIES} from './emojiData.js';

const MAX_PREVIEW_CHARS = 140;

function formatRelativeTime(timestamp) {
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSec < 60) {
        return 'just now';
    }
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) {
        return `${diffMin}m ago`;
    }
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) {
        return `${diffHr}h ago`;
    }
    return `${Math.floor(diffHr / 24)}d ago`;
}

function formatBytes(bytes) {
    if (!bytes || bytes < 1024) {
        return `${bytes ?? 0} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function makePreviewText(text) {
    const collapsed = text.replace(/\s+/g, ' ').trim();
    if (collapsed.length <= MAX_PREVIEW_CHARS) {
        return collapsed || '(whitespace)';
    }
    return `${collapsed.slice(0, MAX_PREVIEW_CHARS - 1)}…`;
}

function isUrl(text) {
    return /^https?:\/\/\S+$/i.test(text.trim());
}

/**
 * Compact, keyboard-navigable clipboard history popup.
 */
export class ClipItPopup {
    constructor({
        historyManager,
        onSelect,
        onTogglePrivate,
        isPrivateMode,
        onClearUnpinned,
        showEmojiTab = true,
        popupWidth = 560,
        popupHeight = 640,
    }) {
        this._history = historyManager;
        this._onSelect = onSelect;
        this._onTogglePrivate = onTogglePrivate;
        this._isPrivateMode = isPrivateMode;
        this._onClearUnpinned = onClearUnpinned;
        this._showEmojiTab = showEmojiTab;
        this._popupWidth = popupWidth;
        this._popupHeight = popupHeight;

        this._isOpen = false;
        this._grab = null;
        this._selectedIndex = 0;
        this._filterType = 'all';
        this._rows = [];
        this._filterButtons = {};

        this._buildUI();
    }

    _buildUI() {
        this._backdrop = new St.Widget({
            style_class: 'clipit-backdrop',
            reactive: true,
            visible: false,
            layout_manager: new Clutter.BinLayout(),
        });

        this._backdrop.connect('button-press-event', (_actor, event) => {
            const [x, y] = event.get_coords();
            const [px, py] = this._panel.get_transformed_position();
            const [pw, ph] = this._panel.get_transformed_size();
            const inside = x >= px && x <= px + pw && y >= py && y <= py + ph;
            if (!inside) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._backdrop.connect('key-press-event', (_actor, event) => {
            return this._onKeyPress(event);
        });

        this._panel = new St.BoxLayout({
            style_class: 'clipit-popup',
            vertical: true,
            reactive: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._backdrop.add_child(this._panel);

        // Header
        const header = new St.BoxLayout({
            style_class: 'clipit-header',
            x_expand: true,
        });
        this._panel.add_child(header);

        const title = new St.Label({
            text: 'Clipboard History',
            style_class: 'clipit-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        header.add_child(title);

        this._privateBtn = new St.Button({
            label: 'Private',
            style_class: 'clipit-header-btn',
            can_focus: true,
        });
        this._privateBtn.connect('clicked', () => {
            this._onTogglePrivate();
            this._updatePrivateUI();
        });
        header.add_child(this._privateBtn);

        this._clearBtn = new St.Button({
            label: 'Clear',
            style_class: 'clipit-header-btn',
            can_focus: true,
        });
        this._clearBtn.connect('clicked', () => {
            this._onClearUnpinned();
            this.refresh();
        });
        header.add_child(this._clearBtn);

        // Search bar
        this._searchEntry = new St.Entry({
            style_class: 'clipit-search',
            hint_text: 'Search clipboard history…',
            can_focus: true,
            x_expand: true,
        });
        this._searchEntry.clutter_text.connect('text-changed', () => {
            this._selectedIndex = 0;
            this.refresh();
        });
        this._searchEntry.clutter_text.connect('key-press-event', (_actor, event) => {
            return this._onKeyPress(event);
        });
        this._panel.add_child(this._searchEntry);

        // Filter tabs
        const filterBar = new St.BoxLayout({
            style_class: 'clipit-filter-bar',
            x_expand: true,
        });
        this._panel.add_child(filterBar);

        const tabs = [['all', 'All'], ['text', 'Text'], ['image', 'Images'], ['emoji', 'Emoji']];
        for (const [key, label] of tabs) {
            const btn = new St.Button({
                label,
                style_class: 'clipit-filter-btn',
                can_focus: false,
            });
            if (key === 'emoji' && !this._showEmojiTab) {
                btn.visible = false;
            }
            btn.connect('clicked', () => {
                this._filterType = key;
                this._selectedIndex = 0;
                this._updateFilterButtons();
                this.refresh();
            });
            this._filterButtons[key] = btn;
            filterBar.add_child(btn);
        }

        // Private mode notice banner
        this._privateBanner = new St.Label({
            text: 'Private Mode is active — new copies are not saved.',
            style_class: 'clipit-private-banner',
            visible: false,
            x_expand: true,
        });
        this._panel.add_child(this._privateBanner);

        // Scrollable list
        this._scrollView = new St.ScrollView({
            style_class: 'clipit-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            y_expand: true,
        });
        this._panel.add_child(this._scrollView);

        this._listBox = new St.BoxLayout({
            style_class: 'clipit-list',
            vertical: true,
            x_expand: true,
        });
        this._scrollView.add_child(this._listBox);

        Main.uiGroup.add_child(this._backdrop);
        this._backdrop.hide();
    }

    toggle() {
        if (this._isOpen) {
            this.close();
        } else {
            this.open();
        }
    }

    open() {
        if (this._isOpen) {
            return;
        }

        const monitor = Main.layoutManager.currentMonitor;
        this._backdrop.set_position(monitor.x, monitor.y);
        this._backdrop.set_size(monitor.width, monitor.height);
        this._applySize(monitor);

        this._searchEntry.set_text('');
        this._filterType = 'all';
        this._selectedIndex = 0;
        this._updateFilterButtons();
        this._updatePrivateUI();

        this._backdrop.show();
        this._grab = Main.pushModal(this._backdrop);
        this._isOpen = true;
        this.refresh();
        this._searchEntry.grab_key_focus();
    }

    close() {
        if (!this._isOpen) {
            return;
        }

        this._isOpen = false;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._backdrop.hide();
        this._listBox?.destroy_all_children();
        this._rows = [];
    }

    refresh() {
        if (!this._isOpen || !this._listBox) {
            return;
        }

        this._listBox.destroy_all_children();
        this._rows = [];

        const query = this._searchEntry.get_text();
        if (this._filterType === 'emoji') {
            this._renderEmojiGrid(query);
            return;
        }
        let matches = this._history.search(query);
        if (this._filterType !== 'all') {
            matches = matches.filter(e => e.type === this._filterType);
        }

        const pinned = matches.filter(e => e.pinned);
        const recent = matches.filter(e => !e.pinned);

        if (pinned.length === 0 && recent.length === 0) {
            const emptyLabel = new St.Label({
                text: query.trim() || this._filterType !== 'all'
                    ? 'No matching clipboard items.'
                    : 'Clipboard history is empty.\nCopy text or an image to get started.',
                style_class: 'clipit-empty',
                x_align: Clutter.ActorAlign.CENTER,
            });
            this._listBox.add_child(emptyLabel);
            return;
        }

        if (pinned.length > 0) {
            this._addSectionLabel('Pinned');
            for (const entry of pinned) {
                this._addEntryRow(entry);
            }
        }

        if (recent.length > 0) {
            this._addSectionLabel('Recent');
            for (const entry of recent) {
                this._addEntryRow(entry);
            }
        }

        if (this._selectedIndex >= this._rows.length) {
            this._selectedIndex = Math.max(0, this._rows.length - 1);
        }
        this._updateSelectionHighlight();
    }

    setSize(width, height) {
        this._popupWidth = width;
        this._popupHeight = height;
        const monitor = Main.layoutManager.currentMonitor;
        if (monitor) {
            this._applySize(monitor);
        }
        if (this._isOpen && this._filterType === 'emoji') {
            this.refresh();
        }
    }

    _applySize(monitor) {
        if (!this._panel || !monitor) {
            return;
        }
        const w = Math.min(Math.max(360, this._popupWidth), Math.max(360, monitor.width - 40));
        const h = Math.min(Math.max(360, this._popupHeight), Math.max(360, monitor.height - 80));
        this._panel.set_style(`width: ${w}px; height: ${h}px;`);
    }

    setShowEmojiTab(enabled) {
        this._showEmojiTab = Boolean(enabled);
        const emojiBtn = this._filterButtons['emoji'];
        if (emojiBtn) {
            emojiBtn.visible = this._showEmojiTab;
        }
        if (!this._showEmojiTab && this._filterType === 'emoji') {
            this._filterType = 'all';
            this._updateFilterButtons();
            this.refresh();
        }
    }

    _renderEmojiGrid(query) {
        this._listBox.destroy_all_children();
        this._rows = [];
        const q = (query ?? '').trim().toLowerCase();
        for (const cat of EMOJI_CATEGORIES) {
            const catMatch = q && cat.name.toLowerCase().includes(q);
            const list = (q && !catMatch)
                ? cat.emojis.filter(e => e.includes(q))
                : cat.emojis;
            if (list.length === 0) {
                continue;
            }
            this._addSectionLabel(cat.name);
            const cols = Math.max(6, Math.floor((this._popupWidth - 48) / 42));
            let rowBox = null;
            let count = 0;
            for (const em of list) {
                if (count % cols === 0) {
                    rowBox = new St.BoxLayout({x_expand: true});
                    this._listBox.add_child(rowBox);
                }
                const btn = new St.Button({
                    label: em,
                    style_class: 'clipit-emoji-btn',
                    can_focus: true,
                });
                btn.connect('clicked', () => {
                    this.close();
                    this._onSelect({type: 'text', text: em, id: null});
                });
                rowBox.add_child(btn);
                count++;
            }
        }
        if (this._listBox.get_children().length === 0) {
            const emptyLabel = new St.Label({
                text: 'No matching emoji.',
                style_class: 'clipit-empty',
                x_align: Clutter.ActorAlign.CENTER,
            });
            this._listBox.add_child(emptyLabel);
        }
    }

    _updatePrivateUI() {
        const active = this._isPrivateMode();
        this._privateBtn.label = active ? 'Private: ON' : 'Private';
        this._privateBanner.visible = active;
        if (active) {
            this._privateBtn.add_style_pseudo_class('checked');
        } else {
            this._privateBtn.remove_style_pseudo_class('checked');
        }
    }

    _updateFilterButtons() {
        for (const [key, btn] of Object.entries(this._filterButtons)) {
            if (key === this._filterType) {
                btn.add_style_pseudo_class('checked');
            } else {
                btn.remove_style_pseudo_class('checked');
            }
        }
    }

    _addSectionLabel(text) {
        const label = new St.Label({
            text,
            style_class: 'clipit-section-label',
        });
        this._listBox.add_child(label);
    }

    _addEntryRow(entry) {
        const rowIndex = this._rows.length;

        const row = new St.BoxLayout({
            style_class: 'clipit-row',
            reactive: true,
            can_focus: true,
            x_expand: true,
        });

        const contentBtn = new St.Button({
            style_class: 'clipit-row-main',
            x_expand: true,
            can_focus: false,
        });

        const contentBox = new St.BoxLayout({
            x_expand: true,
        });
        contentBtn.set_child(contentBox);

        if (entry.type === 'image') {
            const thumbPath = this._history.getThumbnailPath(entry);
            const hasThumb = thumbPath && Gio.File.new_for_path(thumbPath).query_exists(null);
            if (hasThumb) {
                const thumb = new St.Bin({
                    style_class: 'clipit-thumb',
                    style: `background-image: url("file://${thumbPath}");`,
                });
                contentBox.add_child(thumb);
            } else {
                const icon = new St.Icon({
                    icon_name: 'image-x-generic-symbolic',
                    icon_size: 32,
                    style_class: 'clipit-thumb-fallback',
                });
                contentBox.add_child(icon);
            }

            const metaBox = new St.BoxLayout({
                vertical: true,
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            metaBox.add_child(new St.Label({
                text: `Image (${entry.mimeType})`,
                style_class: 'clipit-item-text',
            }));
            metaBox.add_child(new St.Label({
                text: `${formatBytes(entry.byteLength)} · ${formatRelativeTime(entry.createdAt)}`,
                style_class: 'clipit-item-meta',
            }));
            contentBox.add_child(metaBox);
        } else {
            const metaBox = new St.BoxLayout({
                vertical: true,
                x_expand: true,
            });
            const textLabel = new St.Label({
                text: makePreviewText(entry.text),
                style_class: 'clipit-item-text',
            });
            textLabel.clutter_text.line_wrap = true;
            metaBox.add_child(textLabel);

            const prefix = isUrl(entry.text) ? 'URL · ' : '';
            metaBox.add_child(new St.Label({
                text: `${prefix}${entry.text.length} chars · ${formatRelativeTime(entry.createdAt)}`,
                style_class: 'clipit-item-meta',
            }));
            contentBox.add_child(metaBox);
        }

        contentBtn.connect('clicked', () => {
            this._activateEntry(entry);
        });
        row.add_child(contentBtn);

        // Pin / Unpin button
        const pinBtn = new St.Button({
            style_class: 'clipit-action-btn',
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                icon_name: 'view-pin-symbolic',
                icon_size: 16,
            }),
        });
        if (entry.pinned) {
            pinBtn.add_style_pseudo_class('checked');
        }
        pinBtn.connect('clicked', () => {
            this._history.togglePin(entry.id);
            this.refresh();
        });
        row.add_child(pinBtn);

        // Delete button
        const delBtn = new St.Button({
            style_class: 'clipit-action-btn clipit-delete-btn',
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                icon_name: 'user-trash-symbolic',
                icon_size: 16,
            }),
        });
        delBtn.connect('clicked', () => {
            this._history.deleteEntry(entry.id);
            this.refresh();
        });
        row.add_child(delBtn);

        row.connect('enter-event', () => {
            this._selectedIndex = rowIndex;
            this._updateSelectionHighlight();
        });

        this._rows.push({row, entry});
        this._listBox.add_child(row);
    }

    _updateSelectionHighlight() {
        for (let i = 0; i < this._rows.length; i++) {
            const {row} = this._rows[i];
            if (i === this._selectedIndex) {
                row.add_style_pseudo_class('selected');
            } else {
                row.remove_style_pseudo_class('selected');
            }
        }
    }

    _scrollToSelected() {
        const item = this._rows[this._selectedIndex];
        const adj = this._scrollView?.vadjustment;
        if (!item || !adj) {
            return;
        }
        const box = item.row.get_allocation_box();
        const pageTop = adj.value;
        const pageBottom = pageTop + adj.page_size;

        if (box.y1 < pageTop) {
            adj.value = box.y1;
        } else if (box.y2 > pageBottom) {
            adj.value = Math.max(0, box.y2 - adj.page_size);
        }
    }

    _onKeyPress(event) {
        const symbol = event.get_key_symbol();
        const state = event.get_state();
        const ctrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const shift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;

        if (symbol === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Down) {
            if (this._rows.length > 0) {
                this._selectedIndex = (this._selectedIndex + 1) % this._rows.length;
                this._updateSelectionHighlight();
                this._scrollToSelected();
            }
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Up) {
            if (this._rows.length > 0) {
                this._selectedIndex = (this._selectedIndex - 1 + this._rows.length) % this._rows.length;
                this._updateSelectionHighlight();
                this._scrollToSelected();
            }
            return Clutter.EVENT_STOP;
        }

        if (ctrl && (symbol === Clutter.KEY_p || symbol === Clutter.KEY_P)) {
            const item = this._rows[this._selectedIndex];
            if (item) {
                this._history.togglePin(item.entry.id);
                this.refresh();
            }
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Delete && (shift || this._searchEntry.get_text().length === 0)) {
            const item = this._rows[this._selectedIndex];
            if (item) {
                this._history.deleteEntry(item.entry.id);
                this.refresh();
            }
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter) {
            const item = this._rows[this._selectedIndex];
            if (item) {
                this._activateEntry(item.entry);
            }
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _activateEntry(entry) {
        this.close();
        this._onSelect(entry);
    }

    destroy() {
        this.close();
        if (this._backdrop) {
            Main.uiGroup.remove_child(this._backdrop);
            this._backdrop.destroy();
            this._backdrop = null;
        }
        this._panel = null;
        this._listBox = null;
        this._rows = [];
        this._filterButtons = {};
    }
}
