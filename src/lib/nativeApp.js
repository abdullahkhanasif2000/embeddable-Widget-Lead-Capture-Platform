// Store builds only: window.base44App exists, or the launch URL carried base44_native=1.
const launchedNatively =
  typeof window !== "undefined" && /[?&]base44_native=1(?:&|#|$)/.test(window.location.href);

export function isNativeApp() {
  if (typeof window === "undefined") return false;
  return Boolean(window.base44App) || launchedNatively;
}

export function nativePlatform() {
  if (typeof window === "undefined") return null;
  return window.base44App?.platform ?? (launchedNatively ? "native" : null);
}