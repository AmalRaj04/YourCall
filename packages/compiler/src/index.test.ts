import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/compiler', () => {
  it('scaffold: @yourcall/compiler exports its package name', () => {
    expect(packageName).toBe('@yourcall/compiler');
  });
});
