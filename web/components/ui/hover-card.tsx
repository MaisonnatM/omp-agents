import * as React from "react"
import {
  HoverCard,
  HoverCardContent as HoverCardPrimitiveContent,
  HoverCardTrigger,
} from "@ui-sdk/react/hover-card"

import { cn } from "@/lib/utils"
import { POPUP_MOTION } from "./popover"

function HoverCardContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof HoverCardPrimitiveContent>) {
  return (
    <HoverCardPrimitiveContent
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden",
        POPUP_MOTION,
        className
      )}
      {...props}
    />
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
