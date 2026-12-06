import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/core', () => {
  it('scaffold: @yourcall/core exports its package name', () => {
    expect(packageName).toBe('@yourcall/core');
  });
});
