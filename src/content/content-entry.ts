export const ZALO_WEB_ORIGIN = "https://chat.zalo.me";

export function isAllowedZaloOrigin(origin: string): boolean {
  return origin === ZALO_WEB_ORIGIN;
}

export function bootstrapContentBaseline(currentOrigin: string): boolean {
  return isAllowedZaloOrigin(currentOrigin);
}

if (typeof window !== "undefined" && typeof window.location !== "undefined") {
  bootstrapContentBaseline(window.location.origin);
}
