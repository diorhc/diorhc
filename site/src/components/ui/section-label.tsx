import { MotionConfig, motion } from "motion/react";
import { TextScramble } from "@/components/ui/text-scramble";
import { cn } from "@/lib/utils";

interface SectionLabelProps {
  id: string;
  text: string;
  className?: string;
  /**
   * Visual label only: the section already has a real heading (an sr-only
   * h2), so this copy renders as an aria-hidden div instead of a second h2.
   */
  decorative?: boolean;
}

/**
 * Minimal section heading styled exclusively as a lime monospace index label
 * flanked by expanding hairline rules that assemble smoothly into view.
 */
export function SectionLabel({ id, text, className, decorative }: SectionLabelProps) {
  const Heading = decorative ? motion.div : motion.h2;
  return (
    <MotionConfig reducedMotion="user">
      <div className={cn("mb-10 flex items-center justify-center gap-4", className)}>
        <motion.span
          aria-hidden="true"
          initial={{ scaleX: 0, opacity: 0 }}
          whileInView={{ scaleX: 1, opacity: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="h-px max-w-[120px] flex-1 origin-right bg-gradient-to-r from-transparent to-[var(--border-strong)]"
        />
        <Heading
          id={id}
          aria-hidden={decorative || undefined}
          initial={{ opacity: 0, y: 10, filter: "blur(5px)" }}
          whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="font-mono-code shrink-0 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)] sm:text-sm"
        >
          <TextScramble text={text} trigger="inView" durationMs={460} />
        </Heading>
        <motion.span
          aria-hidden="true"
          initial={{ scaleX: 0, opacity: 0 }}
          whileInView={{ scaleX: 1, opacity: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="h-px max-w-[120px] flex-1 origin-left bg-gradient-to-l from-transparent to-[var(--border-strong)]"
        />
      </div>
    </MotionConfig>
  );
}
