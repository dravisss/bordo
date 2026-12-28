import React, { useEffect, useState } from "react"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

function useBordoTheme(): "light" | "dark" {
  const read = (): "light" | "dark" => {
    if (typeof document === "undefined") return "light"
    const attr = document.documentElement.getAttribute("data-theme")
    if (attr === "dark" || document.documentElement.classList.contains("dark")) return "dark"
    return "light"
  }
  const [theme, setTheme] = useState<"light" | "dark">(read)
  useEffect(() => {
    if (typeof document === "undefined") return
    const obs = new MutationObserver(() => setTheme(read()))
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    })
    return () => obs.disconnect()
  }, [])
  return theme
}

const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useBordoTheme()

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "bg-popover text-popover-foreground border border-border shadow-lg rounded-[8px]",
          description: "text-muted-foreground",
          actionButton: "bg-moss text-white",
          cancelButton: "bg-paper-sunk text-foreground",
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-4 text-moss-text" />,
        info: <InfoIcon className="size-4 text-ink-soft" />,
        warning: <TriangleAlertIcon className="size-4 text-warn" />,
        error: <OctagonXIcon className="size-4 text-danger" />,
        loading: <Loader2Icon className="size-4 animate-spin text-moss-text" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "8px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
