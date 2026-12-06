import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateDurationMinutes, type RealtimeDeviceEvent } from '@smart-switch/shared-types';

describe('Prompt 3/3 — Mobile Visuals, Accessibility, Performance & Contract Parity', () => {
  it('enforces exact custom timer bounds (1–720 min) without zero fallback', () => {
    expect(validateDurationMinutes(0).valid).toBe(false);
    expect(validateDurationMinutes(-15).valid).toBe(false);
    expect(validateDurationMinutes(721).valid).toBe(false);
    expect(validateDurationMinutes(Number.NaN).valid).toBe(false);
    expect(validateDurationMinutes(1).valid).toBe(true);
    expect(validateDurationMinutes(720).valid).toBe(true);
  });

  it('keeps WebSocket charging.started & charging.stopped aligned across backend, shared-types, and MobileAppContext', () => {
    const started: RealtimeDeviceEvent['type'] = 'charging.started';
    const stopped: RealtimeDeviceEvent['type'] = 'charging.stopped';
    expect(started).toBe('charging.started');
    expect(stopped).toBe('charging.stopped');

    const backendEvents = fs.readFileSync(
      path.resolve(process.cwd(), '../backend/src/integrations/websocket/websocket.events.ts'),
      'utf8'
    );
    const mobileContext = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/MobileAppContext.tsx'),
      'utf8'
    );

    expect(backendEvents).toContain("'charging.started'");
    expect(backendEvents).toContain("'charging.stopped'");
    expect(mobileContext).toContain("'charging.started'");
    expect(mobileContext).toContain("'charging.stopped'");
  });

  it('includes reduced-motion listener cleanup, unique SVG gradient IDs, battery capsule, and duplicate timer lock on mobile', () => {
    const smartHomeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MobileSmartHome.tsx'),
      'utf8'
    );
    const mainTabsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/screens/MainTabScreens.tsx'),
      'utf8'
    );

    expect(smartHomeSrc).toContain('useId');
    expect(smartHomeSrc).toContain('reduceMotionChanged');
    expect(smartHomeSrc).toContain('sub?.remove?.()');
    expect(smartHomeSrc).toContain('export const MobileBatteryCapsule');
    expect(mainTabsSrc).toContain('<MobileBatteryCapsule');
    expect(mainTabsSrc).toContain('timerBusy');
    expect(mainTabsSrc).toContain('accessibilityLiveRegion="polite"');
  });
});
