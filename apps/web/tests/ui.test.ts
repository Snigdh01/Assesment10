import { describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS } from '../src/lib/api';

describe('RouteSphere Frontend Config', () => {
  it('provides all 5 required logistics roles for demo & RBAC testing', () => {
    const roles = DEMO_ACCOUNTS.map((a) => a.role);
    expect(roles).toContain('dispatcher');
    expect(roles).toContain('driver');
    expect(roles).toContain('warehouse_operator');
    expect(roles).toContain('customer');
    expect(roles).toContain('fleet_administrator');
  });
});
