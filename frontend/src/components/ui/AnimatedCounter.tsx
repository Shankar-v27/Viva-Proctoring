import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

export const AnimatedCounter: React.FC<{
  value: number | null | undefined;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  fallback?: string;
}> = ({ value, decimals = 0, suffix = '', prefix = '', fallback = '—' }) => {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(value ?? 0);

  useEffect(() => {
    if (value === null || value === undefined || Number.isNaN(value)) return;
    if (prefersReduced) {
      setDisplay(value);
      return;
    }

    const startVal = display;
    const endVal = value;
    if (startVal === endVal) return;

    const duration = 380;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, prefersReduced]);

  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span>{fallback}</span>;
  }

  return (
    <span className="tabular-nums">
      {prefix}
      {display.toFixed(decimals)}
      {suffix}
    </span>
  );
};
