/**
 * The Fort Knox Connection - Background Service Worker
 * 10,000% No-Duplicate Atomic Logic.
 */

console.log('%c[Copy Tracker] Service Worker Alive', 'color: #0078d4; font-weight: bold;');

/**
 * Stage 0: Heartbeat / Keep-Alive Engine
 * Manifest V3 service workers sleep after inactivity. We use alarms to stay awake.
 */
async function createHeartbeat() {
    await chrome.alarms.create('heartbeat', { periodInMinutes: 0.33 }); // Every 20 seconds
    console.debug('[Copy Tracker] Heartbeat Engine Started');
}

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'heartbeat') {
        // No-op to keep the background context refreshed
        console.debug('[Copy Tracker] Heartbeat Pulse: ' + new Date().toLocaleTimeString());
    }
});

// Initialize heartbeat
createHeartbeat();

// Cross-tab recent-text cache for deduplication
const recentCaptures = new Map(); 

/**
 * Task Queue to ensure storage writes are atomic and serial.
 */
class StorageQueue {
    constructor() {
        this.queue = Promise.resolve();
    }
    add(task) {
        this.queue = this.queue.then(() => task()).catch(err => {
            console.error('[Copy Tracker] Queue Task Error:', err);
        });
        return this.queue;
    }
}
const storageQueue = new StorageQueue();

chrome.runtime.onInstalled.addListener(async () => {
    if (chrome.sidePanel) {
        chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
    
    // Automatic Tab Re-injection
    try {
        const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
        for (const tab of tabs) {
            chrome.scripting.executeScript({
                target: { tabId: tab.id, allFrames: true },
                files: ['content.js']
            }).catch(() => {});
        }
    } catch(e) {}
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'COPY_EVENT') {
        // Use the queue to process the message atomically
        storageQueue.add(() => processMessage(message, sender, sendResponse));
        return true; // Keep channel open for async response
    }
});

async function processMessage(message, sender, sendResponse) {
    const rawText = (message.text || '').trim();
    if (!rawText) {
        sendResponse?.({ status: 'empty' });
        return;
    }

    // Normalization: Squish whitespace for robust comparison
    const normalizedText = rawText.replace(/\s+/g, ' ');
    const hostname = message.hostname || 'Unknown Source';
    const now = Date.now();

    // 1. Cross-Tab Proximity Deduplication (2-second global Text Lock)
    // Removed hostname check to fix "Double Save" across sites/subdomains
    const last = recentCaptures.get(normalizedText);
    if (last && (now - last.time) < 2000) {
        console.log('[Copy Tracker] Suppressed duplicate capture (Global Lock)');
        sendResponse?.({ status: 'ignored_by_background_lock' });
        return;
    }
    recentCaptures.set(normalizedText, { time: now, hostname });

    try {
        const data = await chrome.storage.local.get({ history: [] });
        let history = data.history || [];

        // 2. Global Deduplication & Upsert Logic
        // Normalize for comparison
        const normalizedIn = rawText.replace(/\s+/g, ' ');
        const existingIndex = history.findIndex(item => 
            item.text.trim().replace(/\s+/g, ' ') === normalizedIn
        );

        let itemToKeep = null;
        if (existingIndex !== -1) {
            console.log('[Copy Tracker] Found existing match, updating timestamp (Upsert)');
            // Extract existing item to preserve its pinned status
            itemToKeep = history.splice(existingIndex, 1)[0];
            itemToKeep.timestamp = now;
            itemToKeep.hostname = hostname;
            itemToKeep.url = message.url || '';
        }

        const newItem = itemToKeep || {
            id: Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 9),
            text: rawText, 
            hostname: hostname,
            url: message.url || '',
            source: message.source || 'Standard',
            timestamp: now,
            pinned: false
        };

        // Always put newest (or updated) item at the beginning
        history.unshift(newItem);
        
        // Capacity Management: Keep 100 items, prioritizing pinned
        // We move pinned to the top of the array for storage consistency
        const pinned = history.filter(item => item.pinned);
        const unpinned = history.filter(item => !item.pinned);
        history = [...pinned, ...unpinned.slice(0, 100 - pinned.length)];

        await chrome.storage.local.set({ history });
        sendResponse?.({ status: 'success' });
        
    } catch (err) {
        console.error('[Copy Tracker] Background Storage Error:', err);
        sendResponse?.({ status: 'error' });
    } finally {
        // Cleanup old cache entries (older than 10 seconds)
        for (const [text, data] of recentCaptures.entries()) {
            if (now - data.time > 10000) {
                recentCaptures.delete(text);
            }
        }
    }
}
