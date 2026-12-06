// ADR-13: the old working name must not reappear outside docs/.
import { execFileSync } from 'node:child_process';

const OLD_NAME = ['inter', 'lock'].join('');

/** @returns {string} matching lines, or '' when nothing matches */
function findOldName() {
  try {
    return execFileSync(
      'git',
      ['grep', '-n', '-i', '-I', OLD_NAME, '--', '.', ':(exclude)docs/**'],
      { encoding: 'utf8' },
    );
  } catch (error) {
    // git grep exits 1 when nothing matches, which is the passing case.
    if (error instanceof Error && 'status' in error && error.status === 1) {
      return '';
    }
    throw error;
  }
}

const matches = findOldName();
if (matches !== '') {
  console.error(`ADR-13: old name "${OLD_NAME}" found outside docs/:\n${matches}`);
  process.exit(1);
}
