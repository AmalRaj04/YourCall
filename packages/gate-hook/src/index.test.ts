import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/gate-hook', () => {
  it('scaffold: @yourcall/gate-hook exports its package name', () => {
    expect(packageName).toBe('@yourcall/gate-hook');
  });
});
