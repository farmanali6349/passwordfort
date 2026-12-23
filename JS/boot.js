/**
 * Password Fort — browser entry point.
 *
 * Kept separate from main.js so tests can import the app factory without
 * starting a second instance. index.html loads this file.
 */
import { createApp } from './main.js';

// Tell the watchdog the module graph loaded, so it stops waiting to show its
// failure message.
window.__pwfortStarted = true;
window.__pwfortClearWatchdog?.();

createApp();
