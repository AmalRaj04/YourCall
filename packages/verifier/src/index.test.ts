import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/verifier', () => {
  it('scaffold: @yourcall/verifier exports its package name', () => {
    expect(packageName).toBe('@yourcall/verifier');
  });
});
