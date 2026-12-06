import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/demo-agent', () => {
  it('scaffold: @yourcall/demo-agent exports its package name', () => {
    expect(packageName).toBe('@yourcall/demo-agent');
  });
});
