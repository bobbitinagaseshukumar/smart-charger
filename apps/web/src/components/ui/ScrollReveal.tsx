import React, { useEffect, useRef, useState } from 'react';

export type RevealDirection = 'left' | 'right' | 'top' | 'bottom' | 'zoom';

export interface ScrollRevealProps {
  children: React.ReactNode;
  direction?: RevealDirection;
  delayMs?: number;
  immediate?: boolean;
  inline?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  direction = 'bottom',
  delayMs = 0,
  immediate = false,
  inline = false,
  className,
  style,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState<boolean>(
    () =>
      immediate ||
      typeof window === 'undefined' ||
      typeof IntersectionObserver === 'undefined' ||
      prefersReducedMotion()
  );

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) {
      setVisible(true);
      return;
    }

    const rect = node.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
    if (rect.top <= viewportHeight * 0.96 && rect.bottom >= 0) {
      setVisible(true);
      return;
    }

    let revealed = false;
    const show = () => {
      if (revealed) return;
      revealed = true;
      setVisible(true);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting || entry.intersectionRatio > 0)) {
          show();
          observer.disconnect();
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' }
    );

    observer.observe(node);

    // Safety fallback so fast scrolling never leaves any box or button hidden.
    const safetyTimer = window.setTimeout(show, Math.min(1400, 850 + delayMs));

    return () => {
      observer.disconnect();
      window.clearTimeout(safetyTimer);
    };
  }, [delayMs, visible]);

  const mergedStyle: React.CSSProperties = {
    ...(delayMs > 0 ? ({ '--ss-reveal-delay': `${delayMs}ms` } as React.CSSProperties) : undefined),
    ...style,
  };

  const classes = [
    'ss-reveal',
    inline ? 'ss-reveal-inline' : '',
    visible ? 'is-visible' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={ref} className={classes} data-reveal={direction} style={mergedStyle}>
      {children}
    </div>
  );
};
