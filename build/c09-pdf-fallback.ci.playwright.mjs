/* Run the actual C03 worker-upgrade matrix using C09's fallback path. */
process.env.FORCE_NO_LOCK = '1';
await import('./c03-pdf-upgrade.ci.playwright.mjs');
