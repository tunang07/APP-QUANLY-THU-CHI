export interface CalculatorEvalResult {
  rawValue: number;
  vndAmount: number;
  isAutoThousand: boolean;
  hasOperator: boolean;
  isValid: boolean;
}

/**
 * Bộ tính toán biểu thức an toàn (không dùng eval) cho Bàn phím máy tính In-sheet.
 * Hỗ trợ: +, -, × (*), ÷ (/), số thập phân, hậu tố 'k' (×1.000) và 'tr' (×1.000.000).
 * Đặc sản tiền Việt: Nếu kết quả dương < 1.000 (VD: gõ "35+5+5" = 45),
 * tự động quy đổi thông minh thành 45.000đ (có thể tắt nếu muốn).
 */
export function evaluateVndExpression(
  expr: string,
  autoThousandForSmallNumbers = true
): CalculatorEvalResult {
  const cleaned = expr
    .trim()
    .replace(/\s+/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.');

  if (!cleaned) {
    return {
      rawValue: 0,
      vndAmount: 0,
      isAutoThousand: false,
      hasOperator: false,
      isValid: true,
    };
  }

  // Mở rộng hậu tố tiền Việt ngay trong biểu thức:
  // VD: "1.5tr" -> "(1.5*1000000)", "1tr5" -> "1500000", "45k" -> "(45*1000)"
  const expanded = cleaned
    .replace(/(\d+)tr(\d+)/gi, (_m, a: string, b: string) => {
      const decimals = b.padEnd(6, '0').slice(0, 6);
      return String(Number(a) * 1_000_000 + Number(decimals));
    })
    .replace(/(\d+(?:\.\d+)?)tr/gi, '($1*1000000)')
    .replace(/(\d+(?:\.\d+)?)k/gi, '($1*1000)');

  // Bỏ toán tử treo ở cuối khi người dùng đang gõ dở (VD: "35+5+")
  const safeExpr = expanded.replace(/[+\-*/.]+$/, '');
  if (!safeExpr) {
    return {
      rawValue: 0,
      vndAmount: 0,
      isAutoThousand: false,
      hasOperator: false,
      isValid: true,
    };
  }

  const hasOperator = /[+\-*/]/.test(
    cleaned.replace(/^-/, '').replace(/[+\-*/]$/, '')
  );

  try {
    const raw = parseAndCalc(safeExpr);
    if (!Number.isFinite(raw) || raw < 0) {
      return {
        rawValue: 0,
        vndAmount: 0,
        isAutoThousand: false,
        hasOperator,
        isValid: false,
      };
    }

    const hadExplicitUnit = /[ktr]/i.test(cleaned);
    const shouldScaleThousand =
      autoThousandForSmallNumbers &&
      !hadExplicitUnit &&
      raw > 0 &&
      raw < 1000;

    const vndAmount = Math.round(shouldScaleThousand ? raw * 1000 : raw);

    return {
      rawValue: raw,
      vndAmount,
      isAutoThousand: shouldScaleThousand,
      hasOperator,
      isValid: true,
    };
  } catch {
    return {
      rawValue: 0,
      vndAmount: 0,
      isAutoThousand: false,
      hasOperator,
      isValid: false,
    };
  }
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'paren'; value: '(' | ')' };

function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
    } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
    } else if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      while (
        i < input.length &&
        ((input[i] >= '0' && input[i] <= '9') || input[i] === '.')
      ) {
        numStr += input[i];
        i++;
      }
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) throw new Error('Invalid number');
      tokens.push({ type: 'num', value: parsed });
    } else {
      throw new Error(`Unexpected char: ${ch}`);
    }
  }

  return tokens;
}

/**
 * Recursive Descent Parser chuẩn thứ tự ưu tiên nhân chia trước, cộng trừ sau
 */
function parseAndCalc(input: string): number {
  const tokens = tokenizeMath(input);
  let pos = 0;

  function parseExpression(): number {
    let left = parseTerm();
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos++;
        const right = parseTerm();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        pos++;
        const right = parseFactor();
        left = tok.value === '*' ? left * right : right === 0 ? 0 : left / right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseFactor(): number {
    const tok = tokens[pos];
    if (!tok) return 0;

    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      pos++;
      const val = parseFactor();
      return tok.value === '-' ? -val : val;
    }

    if (tok.type === 'paren' && tok.value === '(') {
      pos++;
      const val = parseExpression();
      if (tokens[pos]?.type === 'paren' && tokens[pos]?.value === ')') {
        pos++;
      }
      return val;
    }

    if (tok.type === 'num') {
      pos++;
      return tok.value;
    }

    throw new Error('Unexpected token');
  }

  return parseExpression();
}
