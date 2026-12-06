import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Corrective Navigation — Mobile App Home vs Dashboard Separation & Parity', () => {
  it('defines distinct Home and Dashboard tabs in MainTabParamList and App.tsx bottom navigator', () => {
    const typesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/navigation/types.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'App.tsx'), 'utf8');

    expect(typesSrc).toContain('Home: undefined;');
    expect(typesSrc).toContain('Dashboard: undefined;');
    expect(appSrc).toContain('name="Home"');
    expect(appSrc).toContain('component={HomeScreen}');
    expect(appSrc).toContain("tabBarLabel: 'Home'");
    expect(appSrc).toContain('name="Dashboard"');
    expect(appSrc).toContain('component={MobileDashboardScreen}');
    expect(appSrc).toContain("tabBarLabel: 'Dashboard'");
  });

  it('keeps MobileDashboardScreen separate with empty-state Connect Device -> Home and clickable logo -> Home', () => {
    const screensSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/MainTabScreens.tsx'), 'utf8');

    expect(screensSrc).toContain('export const MobileDashboardScreen');
    expect(screensSrc).toContain('No devices registered yet.');
    expect(screensSrc).toContain("onAction={() => tabNav.navigate('Home')}");
    expect(screensSrc).toContain("accessibilityLabel=\"SMART SWITCH Home\"");
    expect(screensSrc).toContain("onPress={() => tabNav.navigate('Home')}");
    // HomeScreen no longer mixes Recent Activity inside the charging-control / connection home
    const homeEnd = screensSrc.indexOf('export const MobileDashboardScreen');
    const homeSlice = screensSrc.slice(0, homeEnd);
    expect(homeSlice).not.toContain('Recent Activity');
  });
});
