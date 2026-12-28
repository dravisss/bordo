"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

type Side = "top" | "right" | "bottom" | "left";

export interface TooltipProps
  extends Omit<React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Root>, "children"> {
  content?: React.ReactNode;
  children: React.ReactNode;
  side?: Side;
  delay?: number;
  className?: string;
}

export function TooltipProvider({
  children,
  delayDuration = 200,
  skipDelayDuration = 500,
}: {
  children: React.ReactNode;
  delayDuration?: number;
  skipDelayDuration?: number;
}) {
  return (
    <TooltipPrimitive.Provider
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
    >
      {children}
    </TooltipPrimitive.Provider>
  );
}

export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 max-w-[260px] text-pretty rounded-md bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground border border-border shadow-md",
          "origin-(--radix-tooltip-content-transform-origin)",
          "data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-[state=delayed-open]:duration-150",
          "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-100",
          "motion-reduce:animate-none!",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export function Tooltip({
  content,
  children,
  side = "top",
  delay,
  className,
  ...rootProps
}: TooltipProps) {
  // Compatibilidade dupla:
  // - Kanshō shorthand: <Tooltip content="..."><button/></Tooltip>
  // - shadcn/ui + assistant-ui: <Tooltip><TooltipTrigger/><TooltipContent/></Tooltip>
  if (content !== undefined) {
    return (
      <TooltipPrimitive.Root delayDuration={delay} {...rootProps}>
        <TooltipPrimitive.Trigger asChild>{children as React.ReactElement}</TooltipPrimitive.Trigger>
        <TooltipContent side={side} className={className}>
          {content}
        </TooltipContent>
      </TooltipPrimitive.Root>
    );
  }
  return (
    <TooltipPrimitive.Root delayDuration={delay} {...rootProps}>
      {children}
    </TooltipPrimitive.Root>
  );
}
