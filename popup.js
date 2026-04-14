// Elements
const historyList = document.getElementById('historyList');
const searchInput = document.getElementById('searchInput');
const itemCount = document.getElementById('itemCount');
const clearAllBtn = document.getElementById('clearAll');
const exportJsonBtn = document.getElementById('exportJson');
const toast = document.getElementById('toast');

let allItems = [];

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    loadHistory();
    setupEventListeners();
    listenForUpdates();
});

function setupEventListeners() {
    // Search with Highlight
    searchInput.addEventListener('input', (e) => {
        const term = e.target.value.toLowerCase().trim();
        const filtered = allItems.filter(item => 
            item.text.toLowerCase().includes(term) || 
            item.hostname.toLowerCase().includes(term)
        );
        renderHistory(filtered, term);
    });

    // Clear All Unpinned
    clearAllBtn.addEventListener('click', async () => {
        const unpinnedCount = allItems.filter(i => !i.pinned).length;
        if (unpinnedCount === 0) {
            showToast('No unpinned items to clear');
            return;
        }

        if (confirm(`Are you sure you want to clear ${unpinnedCount} unpinned items?`)) {
            const pinned = allItems.filter(item => item.pinned);
            await chrome.storage.local.set({ history: pinned });
            loadHistory();
            showToast('Unpinned items cleared');
        }
    });

    // Human-Readable Export (TXT)
    exportJsonBtn.addEventListener('click', () => {
        if (allItems.length === 0) {
            showToast('History is empty');
            return;
        }
        
        const header = `COPY TRACKER HISTORY - EXPORTED ON ${new Date().toLocaleString()}\n` + 
                       `==================================================\n\n`;
        
        const body = allItems.map(item => {
            const time = new Date(item.timestamp).toLocaleString();
            const status = item.pinned ? '[PINNED] ' : '';
            return `${status}${time} | ${item.hostname.toUpperCase()}\n` +
                   `--------------------------------------------------\n` +
                   `${item.text}\n` +
                   `--------------------------------------------------\n\n`;
        }).join('');

        const blob = new Blob([header + body], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `copy_history_${new Date().toISOString().split('T')[0]}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('Exporting History (.txt)...');
    });
}

function loadHistory() {
    chrome.storage.local.get({ history: [] }, (data) => {
        allItems = data.history;
        renderHistory(allItems);
    });
}

function renderHistory(items, searchTerm = '') {
    historyList.innerHTML = '';
    itemCount.textContent = `${items.length} item${items.length === 1 ? '' : 's'}`;

    if (items.length === 0) {
        historyList.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">${searchTerm ? '🔍' : '📁'}</div>
                <p class="empty-text">${searchTerm ? 'No matches found' : 'Your history is empty'}</p>
                <p class="empty-hint">${searchTerm ? 'Try a different search term.' : 'Copied text will automatically appear here.'}</p>
            </div>`;
        return;
    }

    // Sort: Pinned first, then by timestamp descending
    const sorted = [...items].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.timestamp - a.timestamp;
    });

    sorted.forEach(item => {
        const card = document.createElement('div');
        card.className = `history-item ${item.pinned ? 'is-pinned' : ''}`;
        
        const timestamp = formatRelativeTime(item.timestamp);
        const highlightedText = highlightText(item.text, searchTerm);
        // Uppercase hostname for that professional Look from the screenshot
        const displayHost = (item.hostname || 'Unknown Source').toUpperCase();
        const highlightedHost = highlightText(displayHost, searchTerm);

        const isLongText = item.text.length > 200 || item.text.split('\n').length > 5;

        card.innerHTML = `
            <div class="item-text-wrapper ${isLongText ? 'can-expand' : ''}">
                <div class="item-text" id="text-${item.id}">${highlightedText}</div>
                ${isLongText ? `<button class="expand-btn" id="expand-${item.id}">Show more</button>` : ''}
            </div>
            <div class="item-footer">
                <div class="item-info">
                    <span class="item-site" title="${item.url || ''}">${highlightedHost}</span>
                    <span class="item-time">${timestamp}</span>
                </div>
                <div class="item-actions">
                    <button class="action-btn pin ${item.pinned ? 'active' : ''}" title="${item.pinned ? 'Unpin' : 'Pin'}">
                        📌
                    </button>
                    <button class="action-btn copy" title="Copy text">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    </button>
                    <button class="action-btn delete" title="Delete item">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                    </button>
                </div>
            </div>
        `;



        // Card Listeners
        const pinBtn = card.querySelector('.pin');
        const copyBtn = card.querySelector('.copy');
        const delBtn = card.querySelector('.delete');
        const expandBtn = card.querySelector('.expand-btn');

        pinBtn.onclick = (e) => { e.stopPropagation(); togglePin(item.id); };
        copyBtn.onclick = (e) => { e.stopPropagation(); copyToClipboard(item.text); };
        delBtn.onclick = (e) => { e.stopPropagation(); deleteItem(item.id); };
        
        if (expandBtn) {
            expandBtn.onclick = (e) => {
                e.stopPropagation();
                const textEl = card.querySelector('.item-text');
                const isExpanded = textEl.classList.toggle('expanded');
                expandBtn.textContent = isExpanded ? 'Show less' : 'Show more';
            };
        }
        
        card.onclick = () => copyToClipboard(item.text);

        historyList.appendChild(card);
    });
}

function highlightText(text, term) {
    if (!term) return escapeHtml(text);
    const regex = new RegExp(`(${escapeRegExp(term)})`, 'gi');
    return escapeHtml(text).replace(regex, '<mark>$1</mark>');
}

async function togglePin(id) {
    const updated = allItems.map(item => 
        item.id === id ? { ...item, pinned: !item.pinned } : item
    );
    await chrome.storage.local.set({ history: updated });
    loadHistory();
}

async function deleteItem(id) {
    const updated = allItems.filter(item => item.id !== id);
    await chrome.storage.local.set({ history: updated });
    loadHistory();
    showToast('Deleted item');
}

async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast('Copied to clipboard');
    } catch (err) {
        console.error('Failed to copy:', err);
    }
}

function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => {
        toast.classList.remove('show');
    }, 2000);
}

function formatRelativeTime(timestamp) {
    const diff = Date.now() - timestamp;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    return new Date(timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function listenForUpdates() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.history) {
            console.log('[Copy Tracker] Storage updated, refreshing UI...');
            allItems = changes.history.newValue || [];
            const term = searchInput.value.toLowerCase().trim();
            if (term) {
                const filtered = allItems.filter(item => 
                    item.text.toLowerCase().includes(term) || 
                    item.hostname.toLowerCase().includes(term)
                );
                renderHistory(filtered, term);
            } else {
                renderHistory(allItems);
            }
        }
    });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
