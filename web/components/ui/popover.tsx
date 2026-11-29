import * as React from "react"
import {
  Popover,
  PopoverContent as PopoverPrimitiveContent,
  PopoverDescription as PopoverPrimitiveDescription,
  PopoverTitle as PopoverPrimitiveTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"

import { cn } from "@/lib/utils"

/** A popup's enter and exit: it grows from its trigger and fades, and skips both under reduced motion. The menus, popovers, and hover cards share it. */
export const POPUP_MOTION =
  "origin-(--transform-origin) transition-[opacity,scale,translate] duration-150 ease-out motion-reduce:transition-none data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-[side=bottom]:data-starting-style:-translate-y-2 data-[side=left]:data-starting-style:translate-x-2 data-[side=right]:data-starting-style:-translate-x-2 data-[side=top]:data-starting-style:translate-y-2"

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitiveContent>) {
  return (
    <PopoverPrimitiveContent
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden",
        POPUP_MOTION,
        className
      )}
      {...props}
    />
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitiveTitle>) {
  return <PopoverPrimitiveTitle className={cn("font-medium", className)} {...props} />
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitiveDescription>) {
  return (
    <PopoverPrimitiveDescription
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
}
