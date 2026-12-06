import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/state-machine', () => {
  it('scaffold: @yourcall/state-machine exports its package name', () => {
    expect(packageName).toBe('@yourcall/state-machine');
  });
});
