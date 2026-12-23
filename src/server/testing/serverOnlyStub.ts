/**
 * Stand-in for the "server-only" package in tests (see vitest.config.ts).
 * The real package exists only to stop server code being bundled into the
 * browser; tests never run in a browser, so this empty module is enough.
 */
export {};
