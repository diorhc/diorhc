import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { playScrambleBlip } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { getBootComplete, subscribeBootComplete } from "@/lib/worldBridge";

const LATIN_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+·";
const CYRILLIC_GLYPHS = "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ0123456789/+·";
const PRESERVE_CHAR = /[\s/·\-.,:()[\]]/;

interface TextScrambleProps {
  text: string;
  className?: string;
  trigger?: "inView" | "boot";
  durationMs?: number;
  playSound?: boolean;
}

export function TextScramble({
  text,
  className,
  trigger = "inView",
  durationMs = 460,
  playSound = true,
}: TextScrambleProps) {
  const prefersReducedMotion = useReducedMotion();
  const rootRef = useRef<HTMLSpanElement>(null);
  const hasPlayedRef = useRef(false);
  const [scrambling, setScrambling] = useState(false);
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    setDisplay(text);
    hasPlayedRef.current = false;
    setScrambling(false);
  }, [text]);

  useEffect(() => {
    if (prefersReducedMotion) return;

    let rafId = 0;
    let cancelled = false;
    const pool = /[а-яё]/i.test(text) ? CYRILLIC_GLYPHS : LATIN_GLYPHS;
    const chars = Array.from(text);

    const runScramble = () => {
      if (cancelled || hasPlayedRef.current) return;
      hasPlayedRef.current = true;
      setScrambling(true);
      const start = performance.now();

      const step = (now: number) => {
        if (cancelled) return;
        const t = Math.min((now - start) / durationMs, 1);
        const revealFloat = t * chars.length;

        let out = "";
        for (let i = 0; i < chars.length; i++) {
          const ch = chars[i];
          if (PRESERVE_CHAR.test(ch) || i < Math.floor(revealFloat)) {
            out += ch;
          } else if (i < Math.ceil(revealFloat + 3)) {
            out += pool[Math.floor(Math.random() * pool.length)];
          } else {
            out += ch;
          }
        }
        setDisplay(out);
        if (playSound && t < 0.92) {
          playScrambleBlip();
        }

        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          setDisplay(text);
          setScrambling(false);
        }
      };

      rafId = requestAnimationFrame(step);
    };

    if (trigger === "boot") {
      if (getBootComplete()) {
        runScramble();
      } else {
        const unsub = subscribeBootComplete(() => {
          if (getBootComplete()) {
            unsub();
            runScramble();
          }
        });
        return () => {
          cancelled = true;
          cancelAnimationFrame(rafId);
          unsub();
        };
      }
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
      };
    }

    const el = rootRef.current;
    if (!el) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        io.disconnect();
        runScramble();
      },
      { threshold: 0.25 }
    );
    io.observe(el);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      io.disconnect();
    };
  }, [text, trigger, durationMs, playSound, prefersReducedMotion]);

  if (!scrambling || prefersReducedMotion) {
    return (
      <span ref={rootRef} className={className}>
        {text}
      </span>
    );
  }

  return (
    <span ref={rootRef} className={cn("relative inline-block", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="invisible select-none">
        {text}
      </span>
      <span aria-hidden="true" className="absolute inset-0 whitespace-nowrap">
        {display}
      </span>
    </span>
  );
}
