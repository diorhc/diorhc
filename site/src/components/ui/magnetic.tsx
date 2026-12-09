import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

interface MagneticProps {
  children: ReactNode;
  strength?: number;
  maxOffset?: number;
  className?: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Lightweight desktop magnetic wrapper mutating transform directly via ref
 * for zero-re-render 60 FPS spring pulls on buttons and icon pills.
 */
export function Magnetic({
  children,
  strength = 0.24,
  maxOffset = 7,
  className,
}: MagneticProps) {
  const prefersReducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const enabledRef = useRef(false);

  useEffect(() => {
    const fine =
      window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
    enabledRef.current = fine && !prefersReducedMotion;
    if (!enabledRef.current && ref.current) {
      ref.current.style.transform = "";
    }
  }, [prefersReducedMotion]);

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabledRef.current || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = clamp(
      (e.clientX - (rect.left + rect.width / 2)) * strength,
      -maxOffset,
      maxOffset
    );
    const dy = clamp(
      (e.clientY - (rect.top + rect.height / 2)) * strength,
      -maxOffset,
      maxOffset
    );
    ref.current.style.transition = "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)";
    ref.current.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  };

  const handlePointerLeave = () => {
    if (!ref.current) return;
    ref.current.style.transition = "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)";
    ref.current.style.transform = "translate3d(0px, 0px, 0)";
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("inline-flex", className)}
    >
      {children}
    </div>
  );
}
