// Test environment: simulated IndexedDB, Node WebCrypto
import "fake-indexeddb/auto";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
// Interface in English during tests (source language)
globalThis.localStorage?.setItem("pticha.lang", "en");
try { Object.defineProperty(globalThis.navigator, "language", { value: "en-GB", configurable: true }); } catch {}
