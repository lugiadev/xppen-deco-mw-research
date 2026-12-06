/**
 * Device identity constants. Shared by `device/` (which enumerates) and
 * `state/` (which reports), so neither module owns the other.
 */

export const VENDOR_ID = 0x28bd;
/** Application firmware: the runtime device the app can talk to. */
export const RUNTIME_PID = 0x0936;
/** Bootloader: enumerates, offers no mode change. */
export const BOOTLOADER_PID = 0xfff1;

/** Vendor-defined top-level collection on MI_02. */
export const VENDOR_USAGE_PAGE = 0xff0a;

export function linkForProductId(productId: number): "runtime" | "bootloader" | "unknown" {
  if (productId === RUNTIME_PID) return "runtime";
  if (productId === BOOTLOADER_PID) return "bootloader";
  return "unknown";
}
