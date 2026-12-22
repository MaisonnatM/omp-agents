"use client";

import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { useShape } from "@/lib/shape-context";
import { useSizeVariant } from "@/lib/size-context";

const badgeColors = {
  gray: "#a3a3a3",
  red: "#ef4444",
  orange: "#f97316",
  amber: "#f59e0b",
  yellow: "#eab308",
  lime: "#84cc16",
  green: "#22c55e",
  emerald: "#10b981",
  teal: "#14b8a6",
  cyan: "#06b6d4",
  blue: "#3b82f6",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  purple: "#a855f7",
  fuchsia: "#d946ef",
  pink: "#ec4899",
  rose: "#f43f5e",
} as const;

type BadgeColor = keyof typeof badgeColors;

const badgeVariants = cva(
  "inline-flex items-center font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        solid: "",
        dot: "border border-border text-foreground",
      },
      // The two-step size ladder shared by every control — see /docs/sizes.
      size: {
        default: "h-6 px-2.5 text-[12px] gap-1.5",
        compact: "h-5 px-2 text-[11px] gap-1",
      },
    },
    defaultVariants: {
      variant: "solid",
      size: "default",
    },
  }
);

type BadgeSizeCanonical = "default" | "compact";

/** Public size values: the canonical two-size scale plus the pre-sizes-system
 *  aliases, kept so existing call sites keep compiling. Aliases resolve onto
 *  the canonical ladder (sm → compact; md/lg → default). */
type BadgeSize = BadgeSizeCanonical | "sm" | "md" | "lg";

const legacySizeAliases: Partial<Record<BadgeSize, BadgeSizeCanonical>> = {
  sm: "compact",
  md: "default",
  lg: "default",
};

interface BadgeProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, "color">,
    Omit<VariantProps<typeof badgeVariants>, "size"> {
  /** A palette color, or any CSS color, such as a GitHub label's. */
  color?: BadgeColor | (string & {});
  /** Omitted, the badge follows the surrounding SizeProvider. Legacy
   *  sm/md/lg values still resolve. */
  size?: BadgeSize;
  /** How loud a solid colored badge is: `soft` tints its background
   *  lightly; `strong` tints it twice as much and colors its word in the
   *  hue, for a status that needs attention first. */
  emphasis?: "soft" | "strong";
  /** Stands in the `dot` variant's dot, for a state that color alone would not tell apart. */
  mark?: ReactNode;
}

const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  (
    {
      className,
      variant = "solid",
      size: sizeProp,
      color = "gray",
      emphasis = "soft",
      mark,
      children,
      style,
      ...props
    },
    ref
  ) => {
    const shape = useShape();
    // Resolve the size: explicit prop (legacy aliases mapped onto the
    // canonical ladder) > surrounding SizeProvider > default.
    const contextSize = useSizeVariant();
    const size: BadgeSizeCanonical = sizeProp
      ? legacySizeAliases[sizeProp] ?? (sizeProp as BadgeSizeCanonical)
      : contextSize === "compact"
        ? "compact"
        : "default";
    const colorValue = color in badgeColors ? badgeColors[color as BadgeColor] : color;
    const isSolid = variant === "solid";

    const strong = emphasis === "strong";
    const colorStyle = isSolid
      ? color === "gray"
        ? { backgroundColor: "var(--accent)", color: "var(--foreground)" }
        : {
            color: strong ? `color-mix(in srgb, ${colorValue} 60%, var(--foreground))` : "var(--foreground)",
            backgroundColor: `color-mix(in srgb, ${colorValue} ${strong ? 30 : 15}%, var(--background))`,
          }
      : {};

    return (
      <span
        ref={ref}
        className={cn(badgeVariants({ variant, size }), shape.item, className)}
        style={{ ...colorStyle, ...style }}
        {...props}
      >
        {!isSolid && (mark ?? <BadgeDot color={color} size={size} />)}
        {/* text-box needs a block container — the badge root is a flex
            container, so the label gets its own span. Height is fixed (h-*),
            so trimming only recenters the letterforms. */}
        <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>
      </span>
    );
  }
);

Badge.displayName = "Badge";

/** The `dot` variant's colored dot alone, for a legend or a filter beside the badges it stands for. */
function BadgeDot({ color = "gray", size = "default" }: { color?: BadgeColor | (string & {}); size?: BadgeSizeCanonical }) {
  const dotSize = size === "compact" ? 6 : 7;
  const backgroundColor = color === "gray" ? "var(--muted-foreground)" : color in badgeColors ? badgeColors[color as BadgeColor] : color;
  return <span aria-hidden className="shrink-0 rounded-full" style={{ width: dotSize, height: dotSize, backgroundColor }} />;
}

export { Badge, BadgeDot, badgeVariants, badgeColors };
export type { BadgeProps, BadgeColor, BadgeSize };
