import * as React from "react";
import { cn } from "@/lib/utils";
import { PERMISSION_TONE_CLASS, type PermissionTone } from "@/components/ui/tone";

export type ScopeChipTone = PermissionTone | "neutral";

// Tint fills bind the alpha-encoded tokens (never opaque-token + opacity).
const TONE_CLASS: Record<ScopeChipTone, string> = {
  neutral: "border-border bg-paper-sunk text-ink-soft",
  allowed: `border-moss/35 bg-moss-wash text-moss-text`,
  scoped: `border-warn/35 bg-warn-wash text-warn`,
  denied: `border-danger/35 bg-danger-wash text-danger`,
};

export interface ScopeChipProps {
  /** The scope string, e.g. "read:files" or "write:repo". Rendered in mono. */
  scope: string;
  /** Tone influences border/text colour. Defaults to "neutral". */
  tone?: ScopeChipTone;
  /** Optional leading icon (Lucide component). */
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  className?: string;
}

export function ScopeChip({ scope, tone = "neutral", icon: Icon, className }: ScopeChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 font-mono text-[10px]",
        TONE_CLASS[tone],
        className,
      )}
    >
      {Icon && <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={2} />}
      {scope}
    </span>
  );
}
