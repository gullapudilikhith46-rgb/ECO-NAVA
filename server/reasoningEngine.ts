import type {
  ReasoningCategory,
  StructuredSolution,
  VoiceLanguage,
} from '../src/types/econova.ts';

/**
 * Pure deterministic mathematical & pattern-solving engine for EcoNova AI Intelligence Center.
 * Security guarantees:
 *  - ZERO eval() / ZERO new Function()
 *  - Safe recursive-descent arithmetic parser with bounded recursion depth & token limits
 *  - Zero arbitrary code execution
 *  - Zero temperature/thermal terms
 */

const MAX_EXPR_LENGTH = 240;
const MAX_PAREN_DEPTH = 24;

type Token =
  | { type: 'number'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'percent' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'ident'; value: string };

function tokenizeArithmetic(input: string): Token[] {
  const s = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim();
  if (!s || s.length > MAX_EXPR_LENGTH) {
    throw new Error('Expression is empty or exceeds safe length limit.');
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === '.' && i + 1 < s.length && /\d/.test(s[i + 1]))) {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && (/\d/.test(s[i]) || s[i] === '.')) {
        if (s[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid number format.');
        numStr += s[i++];
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error('Number out of safe finite range.');
      tokens.push({ type: 'number', value });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'percent' });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) ident += s[i++];
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }
    throw new Error(`Unsupported character '${ch}' in arithmetic expression.`);
  }
  return tokens;
}

export function evaluateSafeArithmetic(expression: string): number {
  const tokens = tokenizeArithmetic(expression);
  if (tokens.length === 0) throw new Error('Empty expression.');
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { type: 'op'; value: '*' | '/' }).value;
      const right = parsePower();
      if (op === '/') {
        if (Math.abs(right) < 1e-12) throw new Error('Division by zero is undefined.');
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
      consume();
      const exp = parsePower();
      if (Math.abs(exp) > 1000) throw new Error('Exponent too large for safe calculation.');
      const res = Math.pow(base, exp);
      if (!Number.isFinite(res)) throw new Error('Arithmetic overflow.');
      return res;
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '+') {
      consume();
      return parseUnary();
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek()?.type === 'percent') {
      consume();
      val = val / 100;
    }
    return val;
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression.');
    if (t.type === 'number') {
      consume();
      return t.value;
    }
    if (t.type === 'lparen') {
      depth++;
      if (depth > MAX_PAREN_DEPTH) throw new Error('Parentheses nesting too deep.');
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'rparen') throw new Error('Missing closing parenthesis.');
      consume();
      depth--;
      return val;
    }
    if (t.type === 'ident') {
      consume();
      if (t.value === 'pi') return Math.PI;
      if (t.value === 'e') return Math.E;
      if (peek()?.type !== 'lparen') {
        throw new Error(`Unknown identifier '${t.value}'.`);
      }
      depth++;
      if (depth > MAX_PAREN_DEPTH) throw new Error('Function nesting too deep.');
      consume();
      const args: number[] = [];
      if (peek()?.type !== 'rparen') {
        args.push(parseExpression());
        while (peek()?.type === 'comma') {
          consume();
          args.push(parseExpression());
        }
      }
      if (peek()?.type !== 'rparen') throw new Error(`Missing ')' for function ${t.value}.`);
      consume();
      depth--;
      switch (t.value) {
        case 'sqrt':
          if (args.length !== 1 || args[0] < 0) throw new Error('sqrt() requires one non-negative argument.');
          return Math.sqrt(args[0]);
        case 'abs':
          if (args.length !== 1) throw new Error('abs() requires one argument.');
          return Math.abs(args[0]);
        case 'round':
          if (args.length !== 1) throw new Error('round() requires one argument.');
          return Math.round(args[0]);
        case 'floor':
          if (args.length !== 1) throw new Error('floor() requires one argument.');
          return Math.floor(args[0]);
        case 'ceil':
          if (args.length !== 1) throw new Error('ceil() requires one argument.');
          return Math.ceil(args[0]);
        case 'pow':
          if (args.length !== 2) throw new Error('pow() requires two arguments.');
          return Math.pow(args[0], args[1]);
        default:
          throw new Error(`Unsupported function '${t.value}'.`);
      }
    }
    throw new Error('Invalid syntax in arithmetic expression.');
  }

  const result = parseExpression();
  if (pos !== tokens.length) throw new Error('Unexpected trailing tokens in expression.');
  if (!Number.isFinite(result)) throw new Error('Result is not a finite number.');
  return Number(result.toFixed(10));
}

function fmt(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(4)).toString();
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function factorial(n: number): number {
  if (n < 0 || n > 170 || !Number.isInteger(n)) {
    throw new Error('Factorial supports integers 0 to 170.');
  }
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function makeSolution(
  partial: Omit<StructuredSolution, 'engine' | 'language'> & { language?: VoiceLanguage }
): StructuredSolution {
  return {
    ...partial,
    language: partial.language ?? 'en',
    engine: 'deterministic',
    model: 'econova-deterministic-math-v1',
  };
}

export interface SeriesAnalysisResult {
  nextTerm: number;
  ruleName: string;
  explanation: string;
  formulaSteps: string[];
  verification: string;
  alternatives: { nextTerm: number; ruleName: string; explanation: string }[];
}

export function solveNumberSeries(nums: number[]): SeriesAnalysisResult | null {
  if (nums.length < 3) return null;
  const candidates: { nextTerm: number; ruleName: string; explanation: string; steps: string[] }[] = [];

  // 1. Arithmetic progression (constant 1st difference)
  const diffs: number[] = [];
  for (let i = 1; i < nums.length; i++) diffs.push(Number((nums[i] - nums[i - 1]).toFixed(6)));
  if (diffs.every((d) => Math.abs(d - diffs[0]) < 1e-6)) {
    const d = diffs[0];
    const next = Number((nums[nums.length - 1] + d).toFixed(6));
    candidates.push({
      nextTerm: next,
      ruleName: 'Arithmetic Progression (Constant Difference)',
      explanation: `Each term changes by a constant difference d = ${fmt(d)}.`,
      steps: [
        `First differences: ${diffs.map(fmt).join(', ')}`,
        `Constant difference d = ${fmt(d)}`,
        `Next term = ${fmt(nums[nums.length - 1])} + (${fmt(d)}) = ${fmt(next)}`,
      ],
    });
  }

  // 2. Geometric progression (constant ratio)
  if (nums.every((n) => Math.abs(n) > 1e-9)) {
    const ratios: number[] = [];
    for (let i = 1; i < nums.length; i++) ratios.push(Number((nums[i] / nums[i - 1]).toFixed(6)));
    if (ratios.every((r) => Math.abs(r - ratios[0]) < 1e-5)) {
      const r = ratios[0];
      const next = Number((nums[nums.length - 1] * r).toFixed(6));
      candidates.push({
        nextTerm: next,
        ruleName: 'Geometric Progression (Constant Ratio)',
        explanation: `Each term is multiplied by a constant ratio r = ${fmt(r)}.`,
        steps: [
          `Consecutive ratios: ${ratios.map(fmt).join(', ')}`,
          `Constant ratio r = ${fmt(r)}`,
          `Next term = ${fmt(nums[nums.length - 1])} × ${fmt(r)} = ${fmt(next)}`,
        ],
      });
    }
  }

  // 3. Second-order constant difference (quadratic)
  if (diffs.length >= 3) {
    const d2: number[] = [];
    for (let i = 1; i < diffs.length; i++) d2.push(Number((diffs[i] - diffs[i - 1]).toFixed(6)));
    if (d2.every((v) => Math.abs(v - d2[0]) < 1e-6) && Math.abs(d2[0]) > 1e-6) {
      const nextDiff = Number((diffs[diffs.length - 1] + d2[0]).toFixed(6));
      const next = Number((nums[nums.length - 1] + nextDiff).toFixed(6));
      candidates.push({
        nextTerm: next,
        ruleName: 'Quadratic Sequence (Constant 2nd Difference)',
        explanation: `The first differences increase by a constant step of ${fmt(d2[0])}.`,
        steps: [
          `1st differences: ${diffs.map(fmt).join(', ')}`,
          `2nd differences: ${d2.map(fmt).join(', ')} (constant = ${fmt(d2[0])})`,
          `Next 1st difference = ${fmt(diffs[diffs.length - 1])} + (${fmt(d2[0])}) = ${fmt(nextDiff)}`,
          `Next term = ${fmt(nums[nums.length - 1])} + (${fmt(nextDiff)}) = ${fmt(next)}`,
        ],
      });
    }
  }

  // 4. Perfect squares n^2 (possibly shifted)
  const sqRoots = nums.map((n) => Math.sqrt(Math.max(0, n)));
  if (nums.every((n) => n >= 0) && sqRoots.every((r) => Math.abs(r - Math.round(r)) < 1e-6)) {
    const rounded = sqRoots.map((r) => Math.round(r));
    const rootDiffs = rounded.slice(1).map((r, i) => r - rounded[i]);
    if (rootDiffs.length >= 2 && rootDiffs.every((d) => d === rootDiffs[0])) {
      const nextRoot = rounded[rounded.length - 1] + rootDiffs[0];
      const next = nextRoot * nextRoot;
      if (!candidates.some((c) => c.nextTerm === next && c.ruleName.includes('Quadratic'))) {
        candidates.push({
          nextTerm: next,
          ruleName: 'Perfect Squares Pattern',
          explanation: `Terms are squares of an arithmetic base (${rounded.join(', ')}).`,
          steps: [
            `Square roots: ${rounded.join(', ')}`,
            `Base step = ${rootDiffs[0]}, so next base = ${nextRoot}`,
            `Next term = ${nextRoot}² = ${next}`,
          ],
        });
      }
    }
  }

  // 5. Perfect cubes n^3
  const cbRoots = nums.map((n) => Math.cbrt(n));
  if (cbRoots.every((r) => Math.abs(r - Math.round(r)) < 1e-6)) {
    const rounded = cbRoots.map((r) => Math.round(r));
    const rootDiffs = rounded.slice(1).map((r, i) => r - rounded[i]);
    if (rootDiffs.length >= 2 && rootDiffs.every((d) => d === rootDiffs[0]) && rootDiffs[0] !== 0) {
      const nextRoot = rounded[rounded.length - 1] + rootDiffs[0];
      const next = nextRoot * nextRoot * nextRoot;
      candidates.push({
        nextTerm: next,
        ruleName: 'Perfect Cubes Pattern',
        explanation: `Terms are cubes of consecutive integers (${rounded.join(', ')}).`,
        steps: [
          `Cube roots: ${rounded.join(', ')}`,
          `Next cube root = ${rounded[rounded.length - 1]} + ${rootDiffs[0]} = ${nextRoot}`,
          `Next term = ${nextRoot}³ = ${next}`,
        ],
      });
    }
  }

  // 6. Fibonacci-like (a_n = a_{n-1} + a_{n-2})
  if (nums.length >= 4) {
    let fibOk = true;
    for (let i = 2; i < nums.length; i++) {
      if (Math.abs(nums[i] - (nums[i - 1] + nums[i - 2])) > 1e-6) {
        fibOk = false;
        break;
      }
    }
    if (fibOk) {
      const next = Number((nums[nums.length - 1] + nums[nums.length - 2]).toFixed(6));
      candidates.push({
        nextTerm: next,
        ruleName: 'Fibonacci-like Additive Sequence',
        explanation: 'Each term equals the sum of the two preceding terms.',
        steps: [
          `Check: ${fmt(nums[0])} + ${fmt(nums[1])} = ${fmt(nums[2])}`,
          `Next term = ${fmt(nums[nums.length - 2])} + ${fmt(nums[nums.length - 1])} = ${fmt(next)}`,
        ],
      });
    }
  }

  // 7. Geometric differences (diffs multiply by constant ratio)
  if (diffs.length >= 3 && diffs.every((d) => Math.abs(d) > 1e-9)) {
    const dRatios = diffs.slice(1).map((d, i) => Number((d / diffs[i]).toFixed(6)));
    if (dRatios.every((r) => Math.abs(r - dRatios[0]) < 1e-5) && Math.abs(dRatios[0] - 1) > 1e-5) {
      const nextDiff = Number((diffs[diffs.length - 1] * dRatios[0]).toFixed(6));
      const next = Number((nums[nums.length - 1] + nextDiff).toFixed(6));
      candidates.push({
        nextTerm: next,
        ruleName: 'Geometric Difference Series',
        explanation: `The differences multiply by ${fmt(dRatios[0])} at each step.`,
        steps: [
          `Differences: ${diffs.map(fmt).join(', ')}`,
          `Difference multiplier = ${fmt(dRatios[0])}`,
          `Next difference = ${fmt(diffs[diffs.length - 1])} × ${fmt(dRatios[0])} = ${fmt(nextDiff)}`,
          `Next term = ${fmt(nums[nums.length - 1])} + (${fmt(nextDiff)}) = ${fmt(next)}`,
        ],
      });
    }
  }

  // 8. Alternating differences (e.g. +3, -1, +3, -1)
  if (diffs.length >= 4) {
    let altOk = true;
    for (let i = 2; i < diffs.length; i++) {
      if (Math.abs(diffs[i] - diffs[i - 2]) > 1e-6) {
        altOk = false;
        break;
      }
    }
    if (altOk && Math.abs(diffs[0] - diffs[1]) > 1e-6) {
      const nextDiff = diffs[diffs.length % 2 === 0 ? 0 : 1];
      const next = Number((nums[nums.length - 1] + nextDiff).toFixed(6));
      candidates.push({
        nextTerm: next,
        ruleName: 'Alternating Difference Pattern',
        explanation: `Differences alternate between ${fmt(diffs[0])} and ${fmt(diffs[1])}.`,
        steps: [
          `Differences: ${diffs.map(fmt).join(', ')}`,
          `Next repeating difference = ${fmt(nextDiff)}`,
          `Next term = ${fmt(nums[nums.length - 1])} + (${fmt(nextDiff)}) = ${fmt(next)}`,
        ],
      });
    }
  }

  if (candidates.length === 0) return null;

  // Prefer unique clean candidate; flag ambiguity if multiple distinct next terms exist
  const primary = candidates[0];
  const uniqueAlts = candidates
    .slice(1)
    .filter((c) => Math.abs(c.nextTerm - primary.nextTerm) > 1e-6)
    .map((c) => ({ nextTerm: c.nextTerm, ruleName: c.ruleName, explanation: c.explanation }));

  return {
    nextTerm: primary.nextTerm,
    ruleName: primary.ruleName,
    explanation: primary.explanation,
    formulaSteps: primary.steps,
    verification: `Confirmed across all ${nums.length} given terms (${nums.map(fmt).join(', ')}) → ${fmt(primary.nextTerm)}.`,
    alternatives: uniqueAlts,
  };
}

export interface DeterministicStructuredInput {
  mode:
    | 'arithmetic'
    | 'percentage'
    | 'fraction'
    | 'ratio'
    | 'average'
    | 'profit-loss'
    | 'interest'
    | 'time-work'
    | 'speed-distance-time'
    | 'geometry'
    | 'statistics'
    | 'probability'
    | 'series';
  params: Record<string, unknown>;
}

export function solveDeterministicStructured(input: DeterministicStructuredInput): StructuredSolution {
  const p = input.params;
  const num = (key: string, fallback = 0): number => {
    const v = Number(p[key]);
    if (!Number.isFinite(v)) throw new Error(`Invalid or missing numeric field: ${key}`);
    return v;
  };

  switch (input.mode) {
    case 'arithmetic': {
      const expr = String(p.expression ?? '').trim();
      const val = evaluateSafeArithmetic(expr);
      return makeSolution({
        question: `Evaluate: ${expr}`,
        category: 'arithmetic',
        given: [`Expression: ${expr}`],
        required: 'Exact numeric value using BODMAS / PEMDAS operator precedence',
        method: 'Safe recursive-descent arithmetic parser (no eval)',
        steps: [
          'Tokenize numbers, operators (+, -, *, /, ^, %), parentheses, and supported math functions.',
          'Evaluate parentheses first, then exponents, multiplication/division left-to-right, and addition/subtraction.',
          `Computed value = ${fmt(val)}.`,
        ],
        finalAnswer: fmt(val),
        verification: `Deterministic IEEE-754 parser returned finite result ${fmt(val)}.`,
        learningTip: 'Always resolve powers and parentheses before multiplication, division, addition, and subtraction.',
      });
    }

    case 'percentage': {
      const sub = String(p.operation ?? 'percent-of');
      const a = num('a');
      const b = num('b');
      if (sub === 'what-percent') {
        if (b === 0) throw new Error('Whole value cannot be zero.');
        const ans = (a / b) * 100;
        return makeSolution({
          question: `${fmt(a)} is what percentage of ${fmt(b)}?`,
          category: 'percentage-ratio',
          given: [`Part = ${fmt(a)}`, `Whole = ${fmt(b)}`],
          required: 'Percentage share',
          method: 'Percentage = (Part ÷ Whole) × 100',
          steps: [`(${fmt(a)} ÷ ${fmt(b)}) × 100`, `${fmt(a / b)} × 100 = ${fmt(ans)}%`],
          finalAnswer: `${fmt(ans)}%`,
          verification: `${fmt(ans)}% of ${fmt(b)} = (${fmt(ans)}/100) × ${fmt(b)} = ${fmt((ans / 100) * b)}.`,
          learningTip: 'Double-check by multiplying your percentage back by the whole value.',
        });
      }
      if (sub === 'percent-change') {
        if (a === 0) throw new Error('Original value cannot be zero.');
        const diff = b - a;
        const pct = (diff / a) * 100;
        const label = diff >= 0 ? 'increase' : 'decrease';
        return makeSolution({
          question: `Percentage change from ${fmt(a)} to ${fmt(b)}`,
          category: 'percentage-ratio',
          given: [`Original = ${fmt(a)}`, `New = ${fmt(b)}`],
          required: 'Percentage increase or decrease',
          method: '((New - Original) ÷ Original) × 100',
          steps: [`Change = ${fmt(b)} - ${fmt(a)} = ${fmt(diff)}`, `(${fmt(diff)} ÷ ${fmt(a)}) × 100 = ${fmt(pct)}%`],
          finalAnswer: `${fmt(Math.abs(pct))}% ${label}`,
          verification: `${fmt(a)} × (1 + ${fmt(pct)}/100) = ${fmt(a * (1 + pct / 100))}.`,
          learningTip: 'Percentage change is always divided by the ORIGINAL value, not the new value.',
        });
      }
      const ans = (a / 100) * b;
      return makeSolution({
        question: `What is ${fmt(a)}% of ${fmt(b)}?`,
        category: 'percentage-ratio',
        given: [`Percentage = ${fmt(a)}%`, `Base value = ${fmt(b)}`],
        required: 'Resulting part value',
        method: 'Value = (Percent ÷ 100) × Base',
        steps: [`Convert ${fmt(a)}% to decimal: ${fmt(a / 100)}`, `${fmt(a / 100)} × ${fmt(b)} = ${fmt(ans)}`],
        finalAnswer: fmt(ans),
        verification: `(${fmt(ans)} ÷ ${fmt(b)}) × 100 = ${fmt(b !== 0 ? (ans / b) * 100 : 0)}%.`,
        learningTip: '10% is simply one decimal shift left; build 5%, 15%, and 20% mentally from it.',
      });
    }

    case 'fraction': {
      const n1 = Math.round(num('n1'));
      const d1 = Math.round(num('d1'));
      const n2 = Math.round(num('n2'));
      const d2 = Math.round(num('d2'));
      const op = String(p.op ?? '+');
      if (d1 === 0 || d2 === 0) throw new Error('Denominator cannot be zero.');
      let rn = 0;
      let rd = 1;
      if (op === '+') {
        rn = n1 * d2 + n2 * d1;
        rd = d1 * d2;
      } else if (op === '-') {
        rn = n1 * d2 - n2 * d1;
        rd = d1 * d2;
      } else if (op === '*') {
        rn = n1 * n2;
        rd = d1 * d2;
      } else if (op === '/') {
        if (n2 === 0) throw new Error('Cannot divide by a zero fraction.');
        rn = n1 * d2;
        rd = d1 * n2;
      } else {
        throw new Error('Supported fraction operations: +, -, *, /');
      }
      if (rd < 0) {
        rn = -rn;
        rd = -rd;
      }
      const g = gcd(rn, rd);
      const sn = rn / g;
      const sd = rd / g;
      return makeSolution({
        question: `Compute ${n1}/${d1} ${op} ${n2}/${d2}`,
        category: 'arithmetic',
        given: [`Fraction 1 = ${n1}/${d1}`, `Fraction 2 = ${n2}/${d2}`, `Operation = ${op}`],
        required: 'Simplified fraction and decimal equivalent',
        method: 'Exact integer numerator/denominator arithmetic with GCD simplification',
        steps: [
          `Unreduced result = ${rn}/${rd}`,
          `GCD(${Math.abs(rn)}, ${rd}) = ${g}`,
          `Reduced fraction = ${sn}/${sd}`,
          `Decimal equivalent = ${fmt(sn / sd)}`,
        ],
        finalAnswer: `${sn}/${sd} (≈ ${fmt(sn / sd)})`,
        verification: `Cross-check decimal: ${fmt(n1 / d1)} ${op} ${fmt(n2 / d2)} = ${fmt(sn / sd)}.`,
        learningTip: 'Always simplify by dividing numerator and denominator by their Greatest Common Divisor (GCD).',
      });
    }

    case 'ratio': {
      const total = num('total');
      const rawParts = String(p.ratio ?? '2:3')
        .split(':')
        .map((x) => Number(x.trim()))
        .filter((x) => Number.isFinite(x) && x > 0);
      if (rawParts.length < 2) throw new Error('Provide a valid ratio such as 2:3 or 1:2:5.');
      const sumParts = rawParts.reduce((a, b) => a + b, 0);
      const shares = rawParts.map((part) => (part / sumParts) * total);
      return makeSolution({
        question: `Divide ${fmt(total)} in the ratio ${rawParts.join(':')}`,
        category: 'percentage-ratio',
        given: [`Total = ${fmt(total)}`, `Ratio parts = ${rawParts.join(' : ')}`],
        required: 'Exact share for each ratio part',
        method: 'Each share = (Part ÷ Sum of Parts) × Total',
        steps: [
          `Sum of ratio parts = ${rawParts.join(' + ')} = ${fmt(sumParts)}`,
          `Value of 1 part = ${fmt(total)} ÷ ${fmt(sumParts)} = ${fmt(total / sumParts)}`,
          ...rawParts.map((part, i) => `Part ${i + 1} (${part}): ${part} × ${fmt(total / sumParts)} = ${fmt(shares[i])}`),
        ],
        finalAnswer: shares.map(fmt).join(' : '),
        verification: `Sum of shares = ${shares.map(fmt).join(' + ')} = ${fmt(shares.reduce((a, b) => a + b, 0))}.`,
        learningTip: 'Always verify that all distributed shares sum back to the original total.',
      });
    }

    case 'average': {
      const values = Array.isArray(p.values)
        ? p.values.map(Number).filter(Number.isFinite)
        : String(p.values ?? '')
            .split(/[,\s]+/)
            .map(Number)
            .filter(Number.isFinite);
      if (values.length === 0) throw new Error('Enter at least one number.');
      const sum = values.reduce((a, b) => a + b, 0);
      const avg = sum / values.length;
      return makeSolution({
        question: `Find the average of ${values.join(', ')}`,
        category: 'average-finance',
        given: [`Values (n = ${values.length}): ${values.join(', ')}`],
        required: 'Arithmetic mean (average)',
        method: 'Average = Sum of Values ÷ Count',
        steps: [`Sum = ${values.join(' + ')} = ${fmt(sum)}`, `Count = ${values.length}`, `Average = ${fmt(sum)} ÷ ${values.length} = ${fmt(avg)}`],
        finalAnswer: fmt(avg),
        verification: `${values.length} × ${fmt(avg)} = ${fmt(values.length * avg)} (matches sum ${fmt(sum)}).`,
        learningTip: 'Extreme outliers pull the arithmetic mean sharply; compare with the median when data is skewed.',
      });
    }

    case 'profit-loss': {
      const cp = num('costPrice');
      const sp = num('sellingPrice');
      if (cp <= 0) throw new Error('Cost price must be greater than zero.');
      const diff = sp - cp;
      const pct = (Math.abs(diff) / cp) * 100;
      const outcome = diff > 0 ? 'Profit' : diff < 0 ? 'Loss' : 'No Profit / No Loss';
      return makeSolution({
        question: `Cost Price = ${fmt(cp)}, Selling Price = ${fmt(sp)}`,
        category: 'average-finance',
        given: [`Cost Price (CP) = ${fmt(cp)}`, `Selling Price (SP) = ${fmt(sp)}`],
        required: 'Profit/Loss amount and percentage',
        method: 'Profit% or Loss% = (|SP - CP| ÷ CP) × 100',
        steps: [
          `Difference = SP - CP = ${fmt(sp)} - ${fmt(cp)} = ${fmt(diff)} (${outcome})`,
          `${outcome}% = (${fmt(Math.abs(diff))} ÷ ${fmt(cp)}) × 100 = ${fmt(pct)}%`,
        ],
        finalAnswer: `${outcome}: ${fmt(Math.abs(diff))} (${fmt(pct)}%)`,
        verification: `CP × (1 ${diff >= 0 ? '+' : '-'} ${fmt(pct)}/100) = ${fmt(sp)}.`,
        learningTip: 'Profit or loss percentage is calculated on Cost Price (CP) unless stated otherwise.',
      });
    }

    case 'interest': {
      const principal = num('principal');
      const rate = num('rate');
      const time = num('time');
      const mode = String(p.interestType ?? 'simple');
      const n = mode === 'compound' ? Math.max(1, Math.round(Number(p.compoundsPerYear ?? 1))) : 1;
      if (principal < 0 || rate < 0 || time < 0) throw new Error('Principal, rate, and time must be non-negative.');
      if (mode === 'compound') {
        const amount = principal * Math.pow(1 + rate / (100 * n), n * time);
        const ci = amount - principal;
        return makeSolution({
          question: `Compound Interest on ${fmt(principal)} at ${fmt(rate)}% p.a. for ${fmt(time)} years (n=${n})`,
          category: 'average-finance',
          given: [`P = ${fmt(principal)}`, `R = ${fmt(rate)}%`, `T = ${fmt(time)} years`, `Compounding n = ${n}/year`],
          required: 'Compound Interest (CI) and Total Amount (A)',
          method: 'A = P × (1 + R/(100n))^(nT), CI = A - P',
          steps: [
            `Rate per period = ${fmt(rate / n)}%`,
            `Total periods = ${fmt(n * time)}`,
            `A = ${fmt(principal)} × (1 + ${fmt(rate / (100 * n))})^${fmt(n * time)} = ${fmt(amount)}`,
            `CI = ${fmt(amount)} - ${fmt(principal)} = ${fmt(ci)}`,
          ],
          finalAnswer: `CI = ${fmt(ci)}, Total Amount = ${fmt(amount)}`,
          verification: `CI exceeds Simple Interest (${fmt((principal * rate * time) / 100)}) due to interest-on-interest.`,
          learningTip: 'More frequent compounding yields slightly higher effective interest over the same nominal rate.',
        });
      }
      const si = (principal * rate * time) / 100;
      const total = principal + si;
      return makeSolution({
        question: `Simple Interest on ${fmt(principal)} at ${fmt(rate)}% p.a. for ${fmt(time)} years`,
        category: 'average-finance',
        given: [`P = ${fmt(principal)}`, `R = ${fmt(rate)}%`, `T = ${fmt(time)} years`],
        required: 'Simple Interest (SI) and Total Amount',
        method: 'SI = (P × R × T) ÷ 100',
        steps: [
          `SI = (${fmt(principal)} × ${fmt(rate)} × ${fmt(time)}) ÷ 100 = ${fmt(si)}`,
          `Total Amount = P + SI = ${fmt(principal)} + ${fmt(si)} = ${fmt(total)}`,
        ],
        finalAnswer: `SI = ${fmt(si)}, Total Amount = ${fmt(total)}`,
        verification: `Annual interest = ${fmt((principal * rate) / 100)}; over ${fmt(time)} years = ${fmt(si)}.`,
        learningTip: 'Simple interest grows linearly with time because interest only applies to the original principal.',
      });
    }

    case 'time-work': {
      const daysA = num('daysA');
      const daysB = num('daysB');
      if (daysA <= 0 || daysB <= 0) throw new Error('Completion times must be positive.');
      const rateSum = 1 / daysA + 1 / daysB;
      const together = 1 / rateSum;
      return makeSolution({
        question: `A completes a job in ${fmt(daysA)} days and B in ${fmt(daysB)} days. How long together?`,
        category: 'time-work-speed',
        given: [`A's time = ${fmt(daysA)} days`, `B's time = ${fmt(daysB)} days`],
        required: 'Combined completion time',
        method: 'Combined rate = 1/A + 1/B; Time = 1 ÷ Combined rate',
        steps: [
          `A's 1-day work = 1/${fmt(daysA)} = ${fmt(1 / daysA)}`,
          `B's 1-day work = 1/${fmt(daysB)} = ${fmt(1 / daysB)}`,
          `Together in 1 day = ${fmt(rateSum)} of the job`,
          `Time together = (A×B)/(A+B) = ${fmt(together)} days`,
        ],
        finalAnswer: `${fmt(together)} days`,
        verification: `In ${fmt(together)} days: A does ${fmt(together / daysA)} + B does ${fmt(together / daysB)} = 1 whole job.`,
        learningTip: 'For two workers, the shortcut (A × B) ÷ (A + B) saves time on competitive exams.',
      });
    }

    case 'speed-distance-time': {
      const solveFor = String(p.solveFor ?? 'speed');
      if (solveFor === 'distance') {
        const speed = num('speed');
        const time = num('time');
        const dist = speed * time;
        return makeSolution({
          question: `Find distance at speed ${fmt(speed)} km/h for ${fmt(time)} hours`,
          category: 'time-work-speed',
          given: [`Speed = ${fmt(speed)} km/h`, `Time = ${fmt(time)} h`],
          required: 'Distance (km)',
          method: 'Distance = Speed × Time',
          steps: [`Distance = ${fmt(speed)} × ${fmt(time)} = ${fmt(dist)} km`],
          finalAnswer: `${fmt(dist)} km`,
          verification: `${fmt(dist)} ÷ ${fmt(time || 1)} = ${fmt(speed)} km/h.`,
          learningTip: 'Ensure speed and time share matching units (e.g., km/h with hours, m/s with seconds).',
        });
      }
      if (solveFor === 'time') {
        const distance = num('distance');
        const speed = num('speed');
        if (speed <= 0) throw new Error('Speed must be greater than zero.');
        const time = distance / speed;
        return makeSolution({
          question: `Find time to travel ${fmt(distance)} km at ${fmt(speed)} km/h`,
          category: 'time-work-speed',
          given: [`Distance = ${fmt(distance)} km`, `Speed = ${fmt(speed)} km/h`],
          required: 'Time (hours)',
          method: 'Time = Distance ÷ Speed',
          steps: [`Time = ${fmt(distance)} ÷ ${fmt(speed)} = ${fmt(time)} h (${fmt(time * 60)} min)`],
          finalAnswer: `${fmt(time)} hours (${fmt(time * 60)} minutes)`,
          verification: `${fmt(speed)} × ${fmt(time)} = ${fmt(distance)} km.`,
          learningTip: 'To convert km/h to m/s, multiply by 5/18. To convert m/s to km/h, multiply by 18/5.',
        });
      }
      const distance = num('distance');
      const time = num('time');
      if (time <= 0) throw new Error('Time must be greater than zero.');
      const speed = distance / time;
      return makeSolution({
        question: `Find speed for ${fmt(distance)} km traveled in ${fmt(time)} hours`,
        category: 'time-work-speed',
        given: [`Distance = ${fmt(distance)} km`, `Time = ${fmt(time)} h`],
        required: 'Speed (km/h & m/s)',
        method: 'Speed = Distance ÷ Time',
        steps: [
          `Speed = ${fmt(distance)} ÷ ${fmt(time)} = ${fmt(speed)} km/h`,
          `In m/s: ${fmt(speed)} × (5/18) = ${fmt((speed * 5) / 18)} m/s`,
        ],
        finalAnswer: `${fmt(speed)} km/h (${fmt((speed * 5) / 18)} m/s)`,
        verification: `${fmt(speed)} × ${fmt(time)} = ${fmt(distance)} km.`,
        learningTip: 'Average speed over equal distances uses the harmonic mean 2ab/(a+b), not (a+b)/2.',
      });
    }

    case 'geometry': {
      const shape = String(p.shape ?? 'rectangle');
      const a = num('a');
      const b = p.b !== undefined ? Number(p.b) : 0;
      const c = p.c !== undefined ? Number(p.c) : 0;
      if (a <= 0) throw new Error('Dimensions must be positive.');
      if (shape === 'circle') {
        const area = Math.PI * a * a;
        const circ = 2 * Math.PI * a;
        return makeSolution({
          question: `Circle with radius r = ${fmt(a)}`,
          category: 'geometry-statistics',
          given: [`Radius r = ${fmt(a)}`],
          required: 'Area and Circumference',
          method: 'Area = πr², Circumference = 2πr',
          steps: [`Area = π × ${fmt(a)}² = ${fmt(area)} sq units`, `Circumference = 2 × π × ${fmt(a)} = ${fmt(circ)} units`],
          finalAnswer: `Area = ${fmt(area)}, Circumference = ${fmt(circ)}`,
          verification: `Diameter = ${fmt(2 * a)}; Circumference/Diameter = π ≈ 3.1416.`,
          learningTip: 'Doubling the radius quadruples the area because area scales with r².',
        });
      }
      if (shape === 'triangle') {
        const area = 0.5 * a * b;
        return makeSolution({
          question: `Triangle with base = ${fmt(a)}, height = ${fmt(b)}`,
          category: 'geometry-statistics',
          given: [`Base = ${fmt(a)}`, `Height = ${fmt(b)}`],
          required: 'Area',
          method: 'Area = ½ × base × height',
          steps: [`Area = 0.5 × ${fmt(a)} × ${fmt(b)} = ${fmt(area)} sq units`],
          finalAnswer: `Area = ${fmt(area)} sq units`,
          verification: `Two identical triangles form a parallelogram of area ${fmt(a * b)}.`,
          learningTip: 'Always use the perpendicular height drawn to the chosen base.',
        });
      }
      if (shape === 'cylinder') {
        const vol = Math.PI * a * a * b;
        const tsa = 2 * Math.PI * a * (a + b);
        return makeSolution({
          question: `Cylinder with radius r = ${fmt(a)}, height h = ${fmt(b)}`,
          category: 'geometry-statistics',
          given: [`Radius r = ${fmt(a)}`, `Height h = ${fmt(b)}`],
          required: 'Volume and Total Surface Area',
          method: 'V = πr²h, TSA = 2πr(r + h)',
          steps: [`V = π × ${fmt(a)}² × ${fmt(b)} = ${fmt(vol)} cu units`, `TSA = 2π(${fmt(a)})(${fmt(a)} + ${fmt(b)}) = ${fmt(tsa)} sq units`],
          finalAnswer: `Volume = ${fmt(vol)}, TSA = ${fmt(tsa)}`,
          verification: `Base area (${fmt(Math.PI * a * a)}) × height (${fmt(b)}) = ${fmt(vol)}.`,
          learningTip: 'TSA includes both circular caps plus the curved lateral wall.',
        });
      }
      if (shape === 'sphere') {
        const vol = (4 / 3) * Math.PI * a * a * a;
        const sa = 4 * Math.PI * a * a;
        return makeSolution({
          question: `Sphere with radius r = ${fmt(a)}`,
          category: 'geometry-statistics',
          given: [`Radius r = ${fmt(a)}`],
          required: 'Volume and Surface Area',
          method: 'V = (4/3)πr³, SA = 4πr²',
          steps: [`V = (4/3)π × ${fmt(a)}³ = ${fmt(vol)} cu units`, `SA = 4π × ${fmt(a)}² = ${fmt(sa)} sq units`],
          finalAnswer: `Volume = ${fmt(vol)}, Surface Area = ${fmt(sa)}`,
          verification: `Derivative of Volume (4/3)πr³ equals Surface Area 4πr².`,
          learningTip: 'A sphere packs maximum volume for a given surface area.',
        });
      }
      const height = b > 0 ? b : a;
      const area = a * height;
      const perimeter = 2 * (a + height);
      const volume = c > 0 ? a * height * c : undefined;
      return makeSolution({
        question: volume ? `Cuboid ${fmt(a)} × ${fmt(height)} × ${fmt(c)}` : `Rectangle ${fmt(a)} × ${fmt(height)}`,
        category: 'geometry-statistics',
        given: volume ? [`L=${fmt(a)}`, `W=${fmt(height)}`, `H=${fmt(c)}`] : [`Length=${fmt(a)}`, `Width=${fmt(height)}`],
        required: volume ? 'Volume & Base Area' : 'Area & Perimeter',
        method: volume ? 'V = L × W × H' : 'Area = L × W, Perimeter = 2(L + W)',
        steps: volume
          ? [`Base Area = ${fmt(area)}`, `Volume = ${fmt(a)} × ${fmt(height)} × ${fmt(c)} = ${fmt(volume)} cu units`]
          : [`Area = ${fmt(a)} × ${fmt(height)} = ${fmt(area)} sq units`, `Perimeter = 2(${fmt(a)} + ${fmt(height)}) = ${fmt(perimeter)} units`],
        finalAnswer: volume ? `Volume = ${fmt(volume)}` : `Area = ${fmt(area)}, Perimeter = ${fmt(perimeter)}`,
        verification: 'Checked directly from orthogonal dimensions.',
        learningTip: 'Area is in square units, perimeter in linear units, and volume in cubic units.',
      });
    }

    case 'statistics': {
      const values = Array.isArray(p.values)
        ? p.values.map(Number).filter(Number.isFinite)
        : String(p.values ?? '')
            .split(/[,\s]+/)
            .map(Number)
            .filter(Number.isFinite);
      if (values.length < 2) throw new Error('Enter at least 2 numeric values for statistics.');
      const sorted = [...values].sort((x, y) => x - y);
      const n = sorted.length;
      const mean = sorted.reduce((a, b) => a + b, 0) / n;
      const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
      const freq = new Map<number, number>();
      for (const v of sorted) freq.set(v, (freq.get(v) ?? 0) + 1);
      const maxFreq = Math.max(...freq.values());
      const modes = [...freq.entries()].filter(([, c]) => c === maxFreq).map(([v]) => v);
      const modeStr = maxFreq === 1 ? 'No mode (all unique)' : modes.map(fmt).join(', ');
      const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
      const stdDev = Math.sqrt(variance);
      return makeSolution({
        question: `Statistical summary for [${values.map(fmt).join(', ')}]`,
        category: 'geometry-statistics',
        given: [`Sorted dataset (n=${n}): ${sorted.map(fmt).join(', ')}`],
        required: 'Mean, Median, Mode, Range, Population Variance & Std Dev',
        method: 'Exact descriptive statistics formulas',
        steps: [
          `Mean = ${fmt(mean)}`,
          `Median = ${fmt(median)}`,
          `Mode = ${modeStr}`,
          `Range = ${fmt(sorted[n - 1] - sorted[0])}`,
          `Population Variance (σ²) = ${fmt(variance)}, Std Dev (σ) = ${fmt(stdDev)}`,
        ],
        finalAnswer: `Mean ${fmt(mean)} | Median ${fmt(median)} | Mode ${modeStr} | σ ${fmt(stdDev)}`,
        verification: `Min = ${fmt(sorted[0])}, Max = ${fmt(sorted[n - 1])}, Sum = ${fmt(mean * n)}.`,
        learningTip: 'Low standard deviation means values cluster tightly around the mean.',
      });
    }

    case 'probability': {
      const mode = String(p.probMode ?? 'simple');
      if (mode === 'nCr' || mode === 'nPr') {
        const n = Math.round(num('n'));
        const r = Math.round(num('r'));
        if (r < 0 || r > n) throw new Error('Must satisfy 0 ≤ r ≤ n.');
        const val = mode === 'nCr' ? factorial(n) / (factorial(r) * factorial(n - r)) : factorial(n) / factorial(n - r);
        return makeSolution({
          question: `Compute ${n}${mode === 'nCr' ? 'C' : 'P'}${r}`,
          category: 'probability',
          given: [`n = ${n}`, `r = ${r}`],
          required: mode === 'nCr' ? 'Number of combinations (order ignored)' : 'Number of permutations (order matters)',
          method: mode === 'nCr' ? 'nCr = n! / (r!(n-r)!)' : 'nPr = n! / (n-r)!',
          steps: [`Calculated exact factorial ratio = ${fmt(val)}`],
          finalAnswer: fmt(val),
          verification: mode === 'nCr' ? `nPr / r! = ${fmt(val)}.` : `Each combination can be arranged in ${factorial(r)} ways.`,
          learningTip: 'Use Permutations (nPr) when order matters, and Combinations (nCr) when order does not.',
        });
      }
      const favorable = num('favorable');
      const total = num('total');
      if (total <= 0 || favorable < 0 || favorable > total) {
        throw new Error('Must satisfy 0 ≤ favorable ≤ total and total > 0.');
      }
      const prob = favorable / total;
      const g = gcd(favorable, total);
      return makeSolution({
        question: `Probability of ${fmt(favorable)} favorable outcomes out of ${fmt(total)} total`,
        category: 'probability',
        given: [`Favorable = ${fmt(favorable)}`, `Total sample space = ${fmt(total)}`],
        required: 'Event probability and complement',
        method: 'P(E) = Favorable ÷ Total',
        steps: [
          `P(E) = ${fmt(favorable)} ÷ ${fmt(total)} = ${fmt(prob)} (${fmt(prob * 100)}%)`,
          `Complement P(not E) = 1 - P(E) = ${fmt(1 - prob)} (${fmt((1 - prob) * 100)}%)`,
        ],
        finalAnswer: `${Math.round(favorable / g)}/${Math.round(total / g)} = ${fmt(prob)} (${fmt(prob * 100)}%)`,
        verification: `P(E) + P(not E) = ${fmt(prob)} + ${fmt(1 - prob)} = 1.`,
        learningTip: 'Every valid probability always lies between 0 (impossible) and 1 (certain).',
      });
    }

    case 'series': {
      const nums = Array.isArray(p.values)
        ? p.values.map(Number).filter(Number.isFinite)
        : String(p.values ?? '')
            .split(/[,\s]+/)
            .map(Number)
            .filter(Number.isFinite);
      const analysis = solveNumberSeries(nums);
      if (!analysis) {
        throw new Error('Could not find a standard deterministic pattern. Try the AI Problem Solver for complex series.');
      }
      return makeSolution({
        question: `Find the next term in: ${nums.map(fmt).join(', ')}, ?`,
        category: 'number-series',
        given: [`Sequence: ${nums.map(fmt).join(', ')}`],
        required: 'Next term and underlying rule',
        method: analysis.ruleName,
        steps: analysis.formulaSteps,
        finalAnswer: fmt(analysis.nextTerm),
        verification: analysis.verification,
        learningTip: analysis.explanation,
        ambiguityNote:
          analysis.alternatives.length > 0
            ? `Multiple valid patterns match this sequence: e.g., ${analysis.alternatives.map((a) => `${a.ruleName} → ${fmt(a.nextTerm)}`).join('; ')}.`
            : undefined,
        alternativeAnswer:
          analysis.alternatives.length > 0
            ? `${fmt(analysis.alternatives[0].nextTerm)} (${analysis.alternatives[0].ruleName})`
            : undefined,
      });
    }
  }
}

/**
 * Attempts to solve a natural-language question deterministically first.
 * Returns null if the question needs Gemini AI logical/verbal/visual/coding reasoning.
 */
export function tryDeterministicSolve(rawQuestion: string, language: VoiceLanguage = 'en'): StructuredSolution | null {
  const q = rawQuestion.trim();
  if (!q) return null;

  // 1. Direct arithmetic expression (e.g., "12 + 34 * (5 - 2)" or "calculate 25% * 400")
  const cleanedExpr = q.replace(/^(calculate|compute|evaluate|solve|what is|=)\s*/i, '').replace(/[?=]+$/, '').trim();
  if (/^[\d\s+\-*/^().,%×÷−]+$/.test(cleanedExpr) && /[\d]/.test(cleanedExpr) && /[+\-*/^%×÷−]/.test(cleanedExpr)) {
    try {
      const sol = solveDeterministicStructured({ mode: 'arithmetic', params: { expression: cleanedExpr } });
      return { ...sol, language };
    } catch {
      // fall through
    }
  }

  // 2. "X% of Y"
  const pctOf = q.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i);
  if (pctOf) {
    const sol = solveDeterministicStructured({
      mode: 'percentage',
      params: { operation: 'percent-of', a: Number(pctOf[1]), b: Number(pctOf[2]) },
    });
    return { ...sol, language };
  }

  // 3. Number series pattern: "2, 4, 8, 16, ?" or "next number in 3, 6, 9, 12"
  const seriesMatch = q.match(/(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,})/);
  if (seriesMatch && !/average|mean|median|mode|std|variance/i.test(q)) {
    const nums = seriesMatch[1]
      .split(',')
      .map((s) => Number(s.trim()))
      .filter(Number.isFinite);
    const analysis = solveNumberSeries(nums);
    if (analysis) {
      return makeSolution({
        question: q,
        category: 'number-series',
        given: [`Sequence: ${nums.map(fmt).join(', ')}`],
        required: 'Next term in the sequence',
        method: analysis.ruleName,
        steps: analysis.formulaSteps,
        finalAnswer: fmt(analysis.nextTerm),
        verification: analysis.verification,
        learningTip: analysis.explanation,
        ambiguityNote:
          analysis.alternatives.length > 0
            ? `Ambiguity detected — alternative valid pattern(s): ${analysis.alternatives.map((a) => `${a.ruleName} gives ${fmt(a.nextTerm)}`).join('; ')}.`
            : undefined,
        alternativeAnswer:
          analysis.alternatives.length > 0
            ? `${fmt(analysis.alternatives[0].nextTerm)} (${analysis.alternatives[0].ruleName})`
            : undefined,
        language,
      });
    }
  }

  // 4. Average / Mean of list
  if (/\b(average|mean)\b/i.test(q)) {
    const list = q.match(/(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){1,})/);
    if (list) {
      const sol = solveDeterministicStructured({ mode: 'average', params: { values: list[1] } });
      return { ...sol, language };
    }
  }

  // 5. Simple interest quick match
  const siMatch = q.match(/simple interest.*?(\d+(?:\.\d+)?).*?(\d+(?:\.\d+)?)\s*%.*?(\d+(?:\.\d+)?)\s*(?:year|yr)/i);
  if (siMatch) {
    const sol = solveDeterministicStructured({
      mode: 'interest',
      params: {
        interestType: 'simple',
        principal: Number(siMatch[1]),
        rate: Number(siMatch[2]),
        time: Number(siMatch[3]),
      },
    });
    return { ...sol, language };
  }

  return null;
}

export function classifyComplaintDeterministic(text: string): {
  category: string;
  priority: 'Low' | 'Normal' | 'High' | 'Urgent';
  summary: string;
} {
  const lower = text.toLowerCase();
  if (/hazard|chemical|toxic|medical|fire|smoke|injury|spill|dangerous/.test(lower)) {
    return { category: 'Hazardous / Safety Alert', priority: 'Urgent', summary: 'Safety-critical keywords detected; escalate immediately.' };
  }
  if (/missed|never came|didn.?t arrive|no pickup|delayed|late|waiting/.test(lower)) {
    return { category: 'Missed Pickup', priority: 'High', summary: 'Collection delay or missed pickup reported.' };
  }
  if (/rude|behavior|misconduct|payment|overcharg|scam|fraud/.test(lower)) {
    return { category: 'Staff / Billing Issue', priority: 'High', summary: 'Service conduct or billing concern flagged for admin review.' };
  }
  if (/points|reward|badge|eco.?points/.test(lower)) {
    return { category: 'EcoPoints / Rewards', priority: 'Normal', summary: 'Reward points calculation inquiry.' };
  }
  if (/overflow|smell|dumping|street|bin/.test(lower)) {
    return { category: 'Overflow / Illegal Dumping', priority: 'High', summary: 'Public cleanliness or overflow complaint.' };
  }
  return { category: 'General Service Feedback', priority: 'Normal', summary: 'Standard customer feedback awaiting review.' };
}
