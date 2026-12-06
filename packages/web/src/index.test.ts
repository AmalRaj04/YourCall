import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/web', () => {
  it('scaffold: @yourcall/web exports its package name', () => {
    expect(packageName).toBe('@yourcall/web');
  });
});
