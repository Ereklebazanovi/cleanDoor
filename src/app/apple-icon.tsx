import { brandIcon } from "@/lib/brandIcon";

/**
 * iOS home screen. 180x180 is the size Safari asks for, and iOS applies its
 * own rounded mask, so the mark stays inside the safe area rather than
 * bleeding to the edge. Next emits the <link rel="apple-touch-icon"> tag.
 */
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return brandIcon({ size: 180, coverage: 0.74 });
}
