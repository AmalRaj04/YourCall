import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@yourcall/mcp', () => {
  it('scaffold: @yourcall/mcp exports its package name', () => {
    expect(packageName).toBe('@yourcall/mcp');
  });
});
