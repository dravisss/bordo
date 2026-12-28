export type PermissionTone = "allowed" | "scoped" | "denied";

export const PERMISSION_TONE_CLASS: Record<PermissionTone, string> = {
  allowed: "text-success-strong",
  scoped: "text-warning-fg",
  denied: "text-danger-strong",
};
