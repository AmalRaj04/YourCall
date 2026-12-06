import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/voice', () => {
  it('scaffold: @yourcall/voice exports its package name', () => {
    expect(packageName).toBe('@yourcall/voice');
  });
});
