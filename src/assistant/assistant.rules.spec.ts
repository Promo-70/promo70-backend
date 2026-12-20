import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { assistantText, decide } from './assistant.rules.js';

const c = (...confidences: number[]) =>
  confidences.map((confidence, i) => ({ confidence, id: i }));

describe('decide', () => {
  it.each([
    [0.49, 'ABSTAIN', false],
    [0.5, 'ANSWER', true],
    [0.7, 'ANSWER', true],
    [0.71, 'ANSWER', false],
  ] as const)(
    'best confidence %s -> %s (warning %s)',
    (confidence, status, lowConfidence) => {
      const decision = decide('ANSWER', c(confidence));
      expect(decision.status).toBe(status);
      expect(decision.lowConfidence).toBe(lowConfidence);
    },
  );

  it('compares the best of the candidates and keeps 5, by confidence', () => {
    const decision = decide('ANSWER', c(0.3, 0.9, 0.55, 0.6, 0.65, 0.8, 0.4));
    expect(decision.candidates.map((x) => x.confidence)).toEqual([
      0.9, 0.8, 0.65, 0.6, 0.55,
    ]);
    expect(decision.lowConfidence).toBe(false);
  });

  it('CLARIFY lists no parts; ABSTAIN or nothing left abstains; out-of-range confidences are dropped', () => {
    expect(decide('CLARIFY', c(0.9))).toEqual({
      status: 'CLARIFY',
      lowConfidence: false,
      candidates: [],
    });
    expect(decide('ABSTAIN', c(0.9)).status).toBe('ABSTAIN');
    expect(decide('ANSWER', []).status).toBe('ABSTAIN');
    expect(decide('ANSWER', c(1.5, Number.NaN)).status).toBe('ABSTAIN');
  });
});

describe('assistantText', () => {
  it('trims; empty is REQUIRED; over 1000 characters is INVALID', async () => {
    expect(assistantText('  pastillas de freno  ')).toBe('pastillas de freno');
    await expectValidationError(
      Promise.resolve().then(() => assistantText('   ')),
      'text',
      'REQUIRED',
    );
    await expectValidationError(
      Promise.resolve().then(() => assistantText('x'.repeat(1001))),
      'text',
      'INVALID',
    );
  });
});
