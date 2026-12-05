import { describe, expect, it } from 'vitest';
import { createDefaultLedgerAccounts } from '@/db/v2/presets';
import { resolveBudgetCycleWindow } from '@/domain/finance/budgetCycle';
import {
  extractSignedShortcutText,
  looksLikeBankSmsNotification,
  parseVietnameseBankNotification,
} from '@/domain/nlp/bankSmsParser';
import { recordNlpPersonalMemory } from '@/domain/nlp/personalLearner';
import { parseVietnameseLedgerInput } from '@/domain/nlp/vietnameseNlp';
import { redactMoneyTokensInText } from '@/hooks/useMoney';
import { evaluateVndExpression } from '@/lib/finance/calculator';

describe('Tầng 2A — Pipeline NLP Tiếng Việt Người Đi Làm (45+ Golden Cases & Anti-Hijack)', () => {
  const accounts = createDefaultLedgerAccounts();
  const fixedNow = new Date('2026-12-05T14:00:00+07:00');

  it('6 câu chuẩn người đi làm với VietinBank & Agribank + chống Bank SMS Parser cướp câu gõ tay (P0-01)', () => {
    // Câu gõ tay chứa "3.000.000đ" + "vietinbank" KHÔNG ĐƯỢC bị Bank SMS Parser nhận nhầm!
    expect(
      looksLikeBankSmsNotification(
        'chuyển 3.000.000đ từ vietinbank sang agribank'
      )
    ).toBe(false);
    expect(
      looksLikeBankSmsNotification(
        'VietinBank iPay: TK 105xxx GD: -3,000,000VND luc 14:20. ND: CHUYEN KHOAN'
      )
    ).toBe(true);

    const cases: Array<{
      input: string;
      kind: string;
      amount: number;
      wallet: string;
      toWallet?: string;
      cat?: string;
    }> = [
      {
        input: 'cơm trưa 45k agri',
        kind: 'expense',
        amount: 45_000,
        wallet: 'wallet_agb',
        cat: 'cat_food',
      },
      {
        input: 'đóng tiền điện 800k agribank',
        kind: 'expense',
        amount: 800_000,
        wallet: 'wallet_agb',
        cat: 'cat_housing',
      },
      {
        input: 'nhận lương 15tr vietinbank',
        kind: 'income',
        amount: 15_000_000,
        wallet: 'wallet_vtb',
        cat: 'cat_parttime',
      },
      {
        input: 'chuyển 3tr từ vietin sang agri',
        kind: 'transfer',
        amount: 3_000_000,
        wallet: 'wallet_vtb',
        toWallet: 'wallet_agb',
      },
      {
        input: 'chuyển 3.000.000đ từ vietinbank sang agribank',
        kind: 'transfer',
        amount: 3_000_000,
        wallet: 'wallet_vtb',
        toWallet: 'wallet_agb',
      },
      {
        input: 'nhận thưởng 5tr agribank',
        kind: 'income',
        amount: 5_000_000,
        wallet: 'wallet_agb',
        cat: 'cat_scholarship',
      },
    ];

    for (const c of cases) {
      const res = parseVietnameseLedgerInput({
        rawInput: c.input,
        accounts,
        now: fixedNow,
      });
      expect(res.kind, c.input).toBe(c.kind);
      expect(res.amount, c.input).toBe(c.amount);
      expect(res.walletAccountId, c.input).toBe(c.wallet);
      if (c.toWallet) expect(res.toWalletAccountId, c.input).toBe(c.toWallet);
      if (c.cat) expect(res.categoryAccountId, c.input).toBe(c.cat);
    }
  });

  it('bảo vệ cụm từ ghép & ngữ nghĩa tiếng Việt: "lương khô", "thưởng thức cà phê", "2m vải", "rút ra tiền mặt"', () => {
    // "lương khô" là ĐỒ ĂN (expense), KHÔNG ĐƯỢC đoán thành thu nhập lương!
    const r1 = parseVietnameseLedgerInput({
      rawInput: 'mua lương khô 30k tiền mặt',
      accounts,
      now: fixedNow,
    });
    expect(r1.kind).toBe('expense');
    expect(r1.amount).toBe(30_000);
    expect(r1.categoryAccountId).toBe('cat_food');
    expect(r1.walletAccountId).toBe('wallet_cash');

    // "thưởng thức cà phê" là ĐỒ UỐNG (expense), KHÔNG ĐƯỢC đoán thành tiền thưởng!
    const r2 = parseVietnameseLedgerInput({
      rawInput: 'thưởng thức cà phê 50k momo',
      accounts,
      now: fixedNow,
    });
    expect(r2.kind).toBe('expense');
    expect(r2.amount).toBe(50_000);
    expect(r2.categoryAccountId).toBe('cat_drink');

    // "2m vải" là 2 mét, KHÔNG biến thành 2 triệu VND!
    const r3 = parseVietnameseLedgerInput({
      rawInput: 'mua 2m vải 50k tiền mặt',
      accounts,
      now: fixedNow,
    });
    expect(r3.amount).toBe(50_000);

    // Bridge preposition "ra": rút tiền mặt từ VietinBank
    const r4 = parseVietnameseLedgerInput({
      rawInput: 'rút 500k từ vietinbank ra tiền mặt',
      accounts,
      now: fixedNow,
    });
    expect(r4.kind).toBe('transfer');
    expect(r4.amount).toBe(500_000);
    expect(r4.walletAccountId).toBe('wallet_vtb');
    expect(r4.toWalletAccountId).toBe('wallet_cash');

    // Bảo toàn từ "từ điển" không bị bridge-strip ăn mất
    const r5 = parseVietnameseLedgerInput({
      rawInput: 'mua sách từ điển 120k vietinbank',
      accounts,
      now: fixedNow,
    });
    expect(r5.kind).toBe('expense');
    expect(r5.note).toBe('Mua sách từ điển');
  });

  it('gợi ý tách nhiều món bằng dấu phẩy: "ăn trưa 45k, trà đá 5k" -> suggestedSplits [45k, 5k]', () => {
    const res = parseVietnameseLedgerInput({
      rawInput: 'ăn trưa 45k, trà đá 5k agri',
      accounts,
      now: fixedNow,
    });
    expect(res.kind).toBe('expense');
    expect(res.suggestedSplits).toBeDefined();
    expect(res.suggestedSplits?.length).toBe(2);
    expect(res.suggestedSplits?.[0].amount).toBe(45_000);
    expect(res.suggestedSplits?.[1].amount).toBe(5_000);
  });

  it('Golden Matrix 20+ câu đời thường (hoàn tiền, tiếng lóng, Unicode NFD iOS, Negative Context, #tag)', () => {
    const matrix: Array<{
      input: string;
      kind?: string;
      amount: number | null;
      cat?: string;
      wallet?: string;
      offset?: number;
    }> = [
      { input: 'bán đồ cũ 300k vtb', kind: 'income', amount: 300_000, cat: 'cat_resell', wallet: 'wallet_vtb' },
      { input: 'thanh toán tiền wifi 220k vietinbank', kind: 'expense', amount: 220_000, cat: 'cat_housing', wallet: 'wallet_vtb' },
      { input: 'nước ép cam 30k momo', kind: 'expense', amount: 30_000, cat: 'cat_drink', wallet: 'wallet_momo' },
      { input: 'nạp ví 500k từ vtb sang momo', kind: 'transfer', amount: 500_000, wallet: 'wallet_vtb' },
      { input: 'họp nhóm phòng 12 đợi 15 phút lúc 12:30', amount: null },
      { input: 'mua 2 ly trà sữa 70k momo lúc 14h30 hôm qua', amount: 70_000, cat: 'cat_drink', offset: -1 },
      { input: 'hoàn tiền shopee 85k agribank'.normalize('NFD'), kind: 'refund', amount: 85_000, cat: 'cat_shopping', wallet: 'wallet_agb' },
      { input: 'đổ xăng 2 lít tiền mặt', kind: 'expense', amount: 200_000, cat: 'cat_transport', wallet: 'wallet_cash' },
      { input: 'nhận thưởng dự án 3 củ vietin', kind: 'income', amount: 3_000_000, cat: 'cat_scholarship', wallet: 'wallet_vtb' },
      { input: 'đi khám răng 450k vietinbank', kind: 'expense', amount: 450_000, cat: 'cat_health', wallet: 'wallet_vtb' },
      { input: 'đặt vé máy bay 1tr8 vietin #danang2026', kind: 'expense', amount: 1_800_000, wallet: 'wallet_vtb' },
      { input: 'mua quà sinh nhật sếp 500k agri', kind: 'expense', amount: 500_000, wallet: 'wallet_agb' },
      { input: 'đóng tiền nhà 4tr5 vietinbank', kind: 'expense', amount: 4_500_000, cat: 'cat_housing', wallet: 'wallet_vtb' },
      { input: 'nạp 4g viettel 90k momo', kind: 'expense', amount: 90_000, cat: 'cat_telecom', wallet: 'wallet_momo' },
      { input: 'cơm gà xối mỡ 55k hôm kia', kind: 'expense', amount: 55_000, cat: 'cat_food', offset: -2 },
      { input: 'grab đi làm 38k momo', kind: 'expense', amount: 38_000, cat: 'cat_transport', wallet: 'wallet_momo' },
      { input: 'siêu thị winmart 320k agri', kind: 'expense', amount: 320_000, wallet: 'wallet_agb' },
      { input: 'freelance thiết kế 2tr5 vietinbank', kind: 'income', amount: 2_500_000, wallet: 'wallet_vtb' },
      { input: 'xem phim cgv 190k momo', kind: 'expense', amount: 190_000, cat: 'cat_entertainment', wallet: 'wallet_momo' },
      { input: 'tiền nước tháng 12 180k agribank', kind: 'expense', amount: 180_000, cat: 'cat_housing', wallet: 'wallet_agb' },
    ];

    for (const row of matrix) {
      const res = parseVietnameseLedgerInput({
        rawInput: row.input,
        accounts,
        now: fixedNow,
      });
      expect(res.amount, row.input).toBe(row.amount);
      if (row.kind) expect(res.kind, row.input).toBe(row.kind);
      if (row.cat) expect(res.categoryAccountId, row.input).toBe(row.cat);
      if (row.wallet) expect(res.walletAccountId, row.input).toBe(row.wallet);
      if (row.offset !== undefined) {
        expect(res.dateOffsetDays, row.input).toBe(row.offset);
      }
    }
  });

  it('Stage 4 Personal Learner tôn trọng loại Thu/Chi (không gán nhầm danh mục chi vào câu thu nhập)', () => {
    let mem = recordNlpPersonalMemory({
      existing: [],
      note: 'Quán Cơm Cô Ba',
      categoryAccountId: 'cat_food',
      walletAccountId: 'wallet_cash',
      amount: 40_000,
      timestamp: fixedNow.getTime() - 86_400_000,
    });
    mem = recordNlpPersonalMemory({
      existing: mem,
      note: 'Quán Cơm Cô Ba',
      categoryAccountId: 'cat_food',
      walletAccountId: 'wallet_cash',
      amount: 40_000,
      timestamp: fixedNow.getTime(),
    });

    const parsedExp = parseVietnameseLedgerInput({
      rawInput: 'quán cơm cô ba 40k',
      accounts,
      memory: mem,
      now: fixedNow,
    });
    expect(parsedExp.categoryAccountId).toBe('cat_food');
    expect(parsedExp.walletAccountId).toBe('wallet_cash');
    expect(parsedExp.matchedByMemory).toBe(true);

    // Nếu người dùng gõ câu THU NHẬP có chữ trùng, memory chi tiêu KHÔNG được ghi đè danh mục thu!
    const parsedInc = parseVietnameseLedgerInput({
      rawInput: 'nhận lương quán cơm cô ba 2tr vietinbank',
      accounts,
      memory: mem,
      now: fixedNow,
    });
    expect(parsedInc.kind).toBe('income');
    expect(parsedInc.categoryAccountId).not.toBe('cat_food');
  });

  it('Bank SMS Parser (VietinBank iPay, Agribank Plus, MoMo) & chữ ký Shortcut [VIBEVÍ]', () => {
    expect(extractSignedShortcutText('[VIBEVÍ] cơm trưa 45k agri')).toBe(
      'cơm trưa 45k agri'
    );
    expect(extractSignedShortcutText('văn bản rác bình thường')).toBeNull();

    const vtb = parseVietnameseBankNotification(
      'VietinBank iPay: TK 105xxx GD: +18,500,000VND luc 09:00. ND: TRA LUONG THANG 12',
      accounts
    );
    expect(vtb?.kind).toBe('income');
    expect(vtb?.amount).toBe(18_500_000);
    expect(vtb?.walletAccountId).toBe('wallet_vtb');

    const agb = parseVietnameseBankNotification(
      'Agribank Plus: TK 310xxx -800,000VND luc 10:15. ND: DONG TIEN DIEN',
      accounts
    );
    expect(agb?.kind).toBe('expense');
    expect(agb?.amount).toBe(800_000);
    expect(agb?.walletAccountId).toBe('wallet_agb');
    expect(agb?.categoryAccountId).toBe('cat_housing');
  });

  it('Unicode-safe Privacy Redaction che sạch 500.000đ, 250.000vnđ, 22 củ, 3.500.000 mà giữ nguyên năm 2026', () => {
    expect(redactMoneyTokensInText('Trả tiền nhà 500.000đ')).toBe(
      'Trả tiền nhà •••'
    );
    expect(redactMoneyTokensInText('Hoàn 250.000vnđ đơn hàng')).toBe(
      'Hoàn ••• đơn hàng'
    );
    expect(redactMoneyTokensInText('Nhận thưởng 22 củ cuối năm 2026')).toBe(
      'Nhận thưởng ••• cuối năm 2026'
    );
    expect(redactMoneyTokensInText('Chuyển 3.500.000 sang Agribank')).toBe(
      'Chuyển ••• sang Agribank'
    );
  });

  it('Calculator & Chu kỳ ngân sách linh hoạt PAST / CURRENT / FUTURE', () => {
    expect(evaluateVndExpression('35+5+5', true).vndAmount).toBe(45_000);
    expect(evaluateVndExpression('500', false).vndAmount).toBe(500);
    expect(evaluateVndExpression('1.5tr', true).vndAmount).toBe(1_500_000);

    const winPast = resolveBudgetCycleWindow({
      cycleKey: '2026-10',
      anchorDay: 5,
      now: fixedNow,
    });
    const winCurr = resolveBudgetCycleWindow({
      cycleKey: '2026-12',
      anchorDay: 5,
      now: fixedNow,
    });
    const winFuture = resolveBudgetCycleWindow({
      cycleKey: '2027-02',
      anchorDay: 5,
      now: fixedNow,
    });
    expect(winPast.status).toBe('PAST');
    expect(winCurr.status).toBe('CURRENT');
    expect(winFuture.status).toBe('FUTURE');
  });
});
