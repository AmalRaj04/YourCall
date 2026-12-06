import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/sim', () => {
  it('scaffold: @yourcall/sim exports its package name', () => {
    expect(packageName).toBe('@yourcall/sim');
  });
});
