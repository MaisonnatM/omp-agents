"use client";

import { forwardRef, useState, useEffect, useImperativeHandle, useRef, type HTMLAttributes } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { fontWeights } from "@/lib/font-weight";
import { useInView } from "@/lib/dither/motion";
import { useSize, type SizeVariant } from "@/lib/size-context";
import { GLYPH as infinity } from "@/components/spinner";
import { ShimmerText } from "@/components/shimmer-text";

const circle =
  "M 12 8 C 14.21 8 16 9.79 16 12 C 16 14.21 14.21 16 12 16 C 9.79 16 8 14.21 8 12 C 8 9.79 9.79 8 12 8 Z";

const words = ["Thinking", "Moonwalking", "Planning", "Refining"];
const longestWord = words.reduce((a, b) => (a.length >= b.length ? a : b));

interface ThinkingIndicatorProps extends HTMLAttributes<HTMLDivElement> {
  /** Show the circle⇄infinity glyph before the label. Set to `false`
   *  for a text-only indicator (e.g. inline before a streamed reply). */
  showIcon?: boolean;
  /** Step on the size ladder. Wins over the surrounding SizeProvider. */
  size?: SizeVariant;
}

const ThinkingIndicator = forwardRef<HTMLDivElement, ThinkingIndicatorProps>(
  ({ className, showIcon = true, size, ...props }, ref) => {
  const compactStep = useSize(size).variant === "compact";
  const glyphSize = compactStep ? 18 : 20;
  const root = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => root.current as HTMLDivElement);
  // Off screen, the CSS animations pause through `data-offscreen` and the words stop cycling.
  const onScreen = useInView(root);
  // Each step shows the next word; the step's number keys the spans so each change mounts them afresh, which restarts their CSS entrance and exit.
  const [step, setStep] = useState(0);
  // Reduced motion drops the infinite glyph morph and the word cycling — a
  // static glyph and label carry the same meaning without the movement.
  const reduceMotion = useReducedMotion() ?? false;

  useEffect(() => {
    if (reduceMotion || !onScreen) return;
    const interval = setInterval(() => setStep((s) => s + 1), 4000);
    return () => clearInterval(interval);
  }, [reduceMotion, onScreen]);

  return (
    <div
      ref={root}
      role="status"
      data-offscreen={onScreen ? undefined : ""}
      className={cn("flex items-center gap-2 px-3 py-2", className)}
      {...props}
    >
      {/* Static announcement — the cycling word display below is aria-hidden
          so screen readers hear one "Thinking…" instead of a re-announcement
          every 4 seconds. */}
      <span className="sr-only">Thinking…</span>
      {showIcon && (
        // The circle stretches into the infinity as it fades out and the infinity fades in, in transforms and opacity the compositor runs.
        <span aria-hidden="true" className="grid shrink-0 text-muted-foreground *:col-start-1 *:row-start-1">
          {!reduceMotion && <Glyph d={circle} size={glyphSize} className="thinking-glyph-circle" />}
          <Glyph d={infinity} size={glyphSize} className={cn(!reduceMotion && "thinking-glyph-infinity")} />
        </span>
      )}
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid overflow-hidden text-muted-foreground *:col-start-1 *:row-start-1",
          compactStep ? "text-[12px]" : "text-[13px]"
        )}
        style={{ fontVariationSettings: fontWeights.medium }}
      >
        <span className="invisible">{longestWord}</span>
        {step > 0 && (
          <span key={`out-${step}`} className="thinking-word-out">
            <ShimmerText>{words[(step - 1) % words.length]}</ShimmerText>
          </span>
        )}
        <span key={`in-${step}`} className={cn(step > 0 && "thinking-word-in")}>
          <ShimmerText>{words[step % words.length]}</ShimmerText>
        </span>
      </span>
    </div>
  );
});

ThinkingIndicator.displayName = "ThinkingIndicator";

function Glyph({ d, size, className }: { d: string; size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}

export { ThinkingIndicator };
export type { ThinkingIndicatorProps };
export default ThinkingIndicator;
