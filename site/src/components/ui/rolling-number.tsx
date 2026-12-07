import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function DigitColumn({
  digit,
  reduced,
}: {
  digit: number;
  reduced: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block h-[1em] w-[0.62em] overflow-hidden align-baseline leading-none"
    >
      <motion.span
        initial={false}
        animate={{ y: `-${digit * 10}%` }}
        transition={
          reduced
            ? { duration: 0 }
            : { type: "spring", stiffness: 170, damping: 24, mass: 0.8 }
        }
        className="flex flex-col will-change-transform"
      >
        {DIGITS.map((d) => (
          <span
            key={d}
            className="inline-flex h-[1em] items-center justify-center leading-none"
          >
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

/**
 * SSR-safe rolling odometer counter: renders real formatted digits on the server
 * for SEO/zero hydration mismatch, then performs a clean reel spin-up once active.
 */
export function RollingNumber({
  value,
  active,
  lang,
  suffix = "+",
}: {
  value: number;
  active: boolean;
  lang: "ru" | "en";
  suffix?: string;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [zeroPhase, setZeroPhase] = useState(false);
  const spunRef = useRef(false);

  useEffect(() => {
    if (!active || spunRef.current || prefersReducedMotion) return;
    spunRef.current = true;
    setZeroPhase(true);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setZeroPhase(false));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [active, prefersReducedMotion]);

  const formatted = new Intl.NumberFormat(lang === "en" ? "en-US" : "ru-RU").format(
    value
  );
  const chars = Array.from(formatted);

  return (
    <span className="inline-flex items-baseline tabular-nums">
      <span className="sr-only">
        {formatted}
        {suffix}
      </span>
      {chars.map((char, idx) => {
        const isDigit = char >= "0" && char <= "9";
        if (!isDigit) {
          return (
            <span key={`sep-${idx}`} aria-hidden="true">
              {char}
            </span>
          );
        }
        const digit = zeroPhase ? 0 : Number(char);
        return (
          <DigitColumn
            key={`d-${chars.length - idx}`}
            digit={digit}
            reduced={prefersReducedMotion}
          />
        );
      })}
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </span>
  );
}
