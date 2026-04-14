/**
 * The Fort Knox Connection - Copy Tracker Content Engine
 * Includes Visual Debugging and Robust Selection Recovery.
 * 10,000% No-Duplicate Atomic Logic.
 */

const DEBUG_TAG = '[Copy Tracker]';
const DEBUG_STYLE = 'background: #0078d4; color: #fff; padding: 2px 5px; border-radius: 3px; font-weight: bold;';

// Global Lock State
if (!window.copyTrackerState) {
    window.copyTrackerState = {
        initialized: true,
        instanceId: Math.random().toString(36).substring(7),
        lastCaptureTime: 0,
        lastCapturedText: ''
    };
}
const state = window.copyTrackerState;

/**
 * Normalization utility for comparison
 */
function normalizeText(text) {
    return (text || '').trim().replace(/\s+/g, ' ');
}

// Check if extension context is valid
function checkContext() {
    if (!chrome.runtime?.id) return false;
    return true;
}

if (checkContext()) {
    console.log('%c' + DEBUG_TAG + ' Universal Tracking Engine Active', DEBUG_STYLE);
}

// The standard 'copy' event is the Source of Truth for all copy actions 
// (Ctrl+C, Cmd+C, Right-click -> Copy, and Edit -> Copy).
window.addEventListener('copy', (e) => {
    if (!checkContext()) return;
    
    // We try to grab the text synchronously from the event if possible
    let clipboardData = e.clipboardData?.getData('text/plain');
    captureFlow('DOM_EVENT_COPY', clipboardData);
}, true);

/**
 * Stage 2: The Capture Flow (Atomic)
 */
async function captureFlow(source, providedText = null) {
    const now = Date.now();
    
    // 500ms Master Lock: Prevents redundant signals while still being responsive
    if (now - state.lastCaptureTime < 500) {
        return;
    }
    state.lastCaptureTime = now;

    // 1. Prioritize provided text (from event.clipboardData)
    // 2. Fallback to getDeepSelection()
    let captured = (providedText || getDeepSelection() || '').trim();

    if (captured.length > 0) {
        sendToBackground(captured, source);
    }

    // 3. The Delayed Clipboard Peek (Safety fallback)
    // Runs after a short delay to ensure the system clipboard has updated.
    setTimeout(async () => {
        try {
            // navigator.clipboard.readText() is the final fallback for 
            // sites with extremely complex/obfuscated copy logic.
            const clipboardText = await navigator.clipboard.readText();
            const clipboardCleaned = (clipboardText || '').trim();
            
            if (clipboardCleaned && normalizeText(clipboardCleaned) !== normalizeText(captured)) {
                sendToBackground(clipboardCleaned, source + '_CLIPBOARD_PEEK');
                captured = clipboardCleaned;
            }
        } catch (err) {
            // This fallback is expected to fail on many sites due to security restrictions
            // when not triggered by an explicit user paste action.
        }
    }, 200); 
}

/**
 * Stage 3: The Message Broadcaster
 */
function sendToBackground(text, source) {
    if (!text || text.length === 0) return;
    
    const normalized = normalizeText(text);
    const lastNormalized = normalizeText(state.lastCapturedText);

    // Tab-level deduplication: Ignore if same text was JUST captured
    if (normalized === lastNormalized && (Date.now() - state.lastCaptureTime < 1500)) {
        return;
    }

    state.lastCapturedText = text;

    chrome.runtime.sendMessage({
        type: 'COPY_EVENT',
        text: text,
        hostname: window.location.hostname,
        url: window.location.href,
        source: source,
        timestamp: Date.now()
    }).catch(err => {
        console.debug(DEBUG_TAG + ' Message failed (context invalidated):', err.message);
    });
}

/**
 * Robust Selection Extraction
 */
function getDeepSelection() {
    const selection = window.getSelection();
    if (selection && selection.toString()) return selection.toString();

    if (document.activeElement?.shadowRoot) {
        const shadowSel = document.activeElement.shadowRoot.getSelection ? 
                         document.activeElement.shadowRoot.getSelection() : null;
        if (shadowSel && shadowSel.toString()) return shadowSel.toString();
    }

    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        try {
            const start = active.selectionStart;
            const end = active.selectionEnd;
            if (start !== null && end !== null && start !== end) {
                return active.value.substring(start, end);
            }
        } catch (e) {}
    }
    return '';
}
