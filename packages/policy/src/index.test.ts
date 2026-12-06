import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/policy', () => {
  it('scaffold: @yourcall/policy exports its package name', () => {
    expect(packageName).toBe('@yourcall/policy');
  });
});
