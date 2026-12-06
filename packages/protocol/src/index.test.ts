import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/protocol', () => {
  it('scaffold: @yourcall/protocol exports its package name', () => {
    expect(packageName).toBe('@yourcall/protocol');
  });
});
