import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/server', () => {
  it('scaffold: @yourcall/server exports its package name', () => {
    expect(packageName).toBe('@yourcall/server');
  });
});
