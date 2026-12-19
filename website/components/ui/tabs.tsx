// Adapted from shadcn/ui Tabs (MIT).
"use client"

import * as TabsPrimitive from "@radix-ui/react-tabs"
import { useState, type ComponentProps } from "react"
import { cn } from "@/lib/utils"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      orientation={orientation}
      className={cn(
        "group/tabs flex data-[orientation=horizontal]:flex-col",
        className,
      )}
      {...props}
    />
  )
}

function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "inline-flex w-fit items-center gap-0.5 rounded-[10px] bg-(--wash) p-1 text-(--muted) group-data-[orientation=vertical]/tabs:flex-col",
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  onMouseDown,
  onKeyDown,
  onBlur,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  // Radix focuses the trigger on mouse down. Browsers can carry the keyboard
  // outline over from the previous tab when focus moves programmatically.
  const [pointerFocus, setPointerFocus] = useState(false)
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      onMouseDown={(event) => {
        onMouseDown?.(event)
        if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey)
          setPointerFocus(true)
      }}
      onKeyDown={(event) => {
        setPointerFocus(false)
        onKeyDown?.(event)
      }}
      onBlur={(event) => {
        setPointerFocus(false)
        onBlur?.(event)
      }}
      className={cn(
        "inline-flex min-h-10 flex-auto items-center justify-center gap-1.5 rounded-[7px] px-3.5 text-sm font-[540] whitespace-nowrap group-data-[orientation=vertical]/tabs:w-full",
        "hover:text-(--ink) data-[state=active]:bg-white data-[state=active]:text-(--ink) data-[state=active]:shadow-xs motion-safe:transition-[color,background-color,box-shadow]",
        "focus-visible:-outline-offset-3 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4",
        pointerFocus && "focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("min-w-0 flex-1", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
