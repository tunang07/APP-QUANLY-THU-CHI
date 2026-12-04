import { describe, expect, it } from 'vitest';
import {
  buildVerifiedVietQrPayload,
  computeCrc16CcittFalse,
  createDefaultLedgerAccounts,
} from '@/db/v2/presets';
import { resolveBudgetCycleWindow } from '@/domain/finance/budgetCycle';
import {
  extractSignedShortcutText,
  parseVietnameseBankNotification,
} from '@/domain/nlp/bankSmsParser';
import { recordNlpPersonalMemory } from '@/domain/nlp/personalLearner';
import { parseVietnameseLedgerInput } from '@/domain/nlp/vietnameseNlp';
import { evaluateVndExpression } from '@/lib/finance/calculator';

describe('Pipeline NLP Tiếng Việt 5 Tầng — Golden Dataset chống lỗi P1-11..P1-15', () => {
  const accounts = createDefaultLedgerAccounts();
  const fixedNow = new Date('2026-12-05T14:00:00+07:00');

  it('không khớp nhầm từ khóa con: "bán đồ" và "thanh toán" không bao giờ rơi vào Ăn uống (P1-11)', () => {
    const r1 = parseVietnameseLedgerInput({
      rawInput: 'bán đồ cũ 300k mb',
      accounts,
      now: fixedNow,
    });
    expect(r1.kind).toBe('income');
    expect(r1.categoryAccountId).toBe('cat_resell');
    expect(r1.amount).toBe(300_000);
    expect(r1.walletAccountId).toBe('wallet_mb');

    const r2 = parseVietnameseLedgerInput({
      rawInput: 'thanh toán tiền wifi 150k vcb',
      accounts,
      now: fixedNow,
    });
    expect(r2.kind).toBe('expense');
    expect(r2.categoryAccountId).toBe('cat_housing');
    expect(r2.amount).toBe(150_000);
  });

  it('khớp cụm từ dài trước ngắn sau: "nước ép" vào Đồ uống, không rơi vào Tiền nước (P1-11)', () => {
    const res = parseVietnameseLedgerInput({
      rawInput: 'nước ép cam 30k momo',
      accounts,
      now: fixedNow,
    });
    expect(res.categoryAccountId).toBe('cat_drink');
    expect(res.amount).toBe(30_000);
    expect(res.walletAccountId).toBe('wallet_momo');
  });

  it('xử lý chính xác "nạp ví 500k từ vcb sang momo" — không bắt nhầm chữ "ví" thành Tiền mặt (P1-12)', () => {
    const res = parseVietnameseLedgerInput({
      rawInput: 'nạp ví 500k từ vcb sang momo',
      accounts,
      now: fixedNow,
    });
    expect(res.kind).toBe('transfer');
    expect(res.amount).toBe(500_000);
    expect(res.walletAccountId).toBe('wallet_vcb');
    expect(res.toWalletAccountId).toBe('wallet_momo');
  });

  it('tiêu thụ thời gian & Negative Context Window: "lớp 12", "15 phút", "lúc 12:30" không biến thành tiền (P1-13)', () => {
    const r1 = parseVietnameseLedgerInput({
      rawInput: 'học lớp 12 đợi 15 phút lúc 12:30',
      accounts,
      now: fixedNow,
    });
    expect(r1.amount).toBeNull();

    const r2 = parseVietnameseLedgerInput({
      rawInput: 'mua 2 ly trà sữa 70k momo lúc 14h30 hôm qua',
      accounts,
      now: fixedNow,
    });
    expect(r2.amount).toBe(70_000);
    expect(r2.categoryAccountId).toBe('cat_drink');
    expect(r2.dateOffsetDays).toBe(-1);
  });

  it('nhận diện hoàn tiền (refund), lương 1tr5, tiếng lóng lít/củ & Unicode NFD của iOS', () => {
    const nfdText = 'hoàn tiền shopee 85k mb'.normalize('NFD');
    const rRefund = parseVietnameseLedgerInput({
      rawInput: nfdText,
      accounts,
      now: fixedNow,
    });
    expect(rRefund.kind).toBe('refund');
    expect(rRefund.amount).toBe(85_000);
    expect(rRefund.categoryAccountId).toBe('cat_shopping');
    expect(rRefund.walletAccountId).toBe('wallet_mb');

    const rSalary = parseVietnameseLedgerInput({
      rawInput: 'nhận lương gia sư 1tr5 mb',
      accounts,
      now: fixedNow,
    });
    expect(rSalary.kind).toBe('income');
    expect(rSalary.amount).toBe(1_500_000);
    expect(rSalary.categoryAccountId).toBe('cat_parttime');

    const rSlang = parseVietnameseLedgerInput({
      rawInput: 'đổ xăng 2 lít tiền mặt',
      accounts,
      now: fixedNow,
    });
    expect(rSlang.amount).toBe(200_000);
    expect(rSlang.categoryAccountId).toBe('cat_transport');
    expect(rSlang.walletAccountId).toBe('wallet_cash');
  });

  it('Tầng 4 — Bộ nhớ cá nhân học thói quen quán quen theo thời gian (P1-14)', () => {
    let mem = recordNlpPersonalMemory({
      existing: [],
      note: 'Quán Cô Ba cổng sau',
      categoryAccountId: 'cat_food',
      walletAccountId: 'wallet_cash',
      amount: 35_000,
      timestamp: fixedNow.getTime() - 86_400_000,
    });
    mem = recordNlpPersonalMemory({
      existing: mem,
      note: 'Quán Cô Ba',
      categoryAccountId: 'cat_food',
      walletAccountId: 'wallet_cash',
      amount: 35_000,
      timestamp: fixedNow.getTime(),
    });

    const parsed = parseVietnameseLedgerInput({
      rawInput: 'quán cô ba 35k',
      accounts,
      memory: mem,
      now: fixedNow,
    });
    expect(parsed.categoryAccountId).toBe('cat_food');
    expect(parsed.walletAccountId).toBe('wallet_cash');
    expect(parsed.matchedByMemory).toBe(true);
  });

  it('bóc tách biến động số dư VCB/MB/MoMo & chữ ký Shortcut [VIBEVÍ]', () => {
    expect(extractSignedShortcutText('[VIBEVÍ] trà sữa 35k momo')).toBe(
      'trà sữa 35k momo'
    );
    expect(extractSignedShortcutText('văn bản rác bình thường')).toBeNull();

    const vcb = parseVietnameseBankNotification(
      'SD TK 1029384756 -49,000VND luc 14:20. ND: HIGHLANDS COFFEE',
      accounts
    );
    expect(vcb?.kind).toBe('expense');
    expect(vcb?.amount).toBe(49_000);
    expect(vcb?.walletAccountId).toBe('wallet_vcb');
    expect(vcb?.categoryAccountId).toBe('cat_drink');

    const mb = parseVietnameseBankNotification(
      'TK 098xxx|GD: +2,200,000VND 05/12|ND: LUONG GIA SU',
      accounts
    );
    expect(mb?.kind).toBe('income');
    expect(mb?.amount).toBe(2_200_000);
    expect(mb?.walletAccountId).toBe('wallet_mb');
  });

  it('máy tính an toàn: tạo mới tự nhân .000đ, sửa giá trị 500đ KHÔNG tự nhân x1000 (P1-5)', () => {
    expect(evaluateVndExpression('35+5+5', true).vndAmount).toBe(45_000);
    expect(evaluateVndExpression('500', false).vndAmount).toBe(500);
    expect(evaluateVndExpression('1.5tr', true).vndAmount).toBe(1_500_000);
  });

  it('chu kỳ ngân sách linh hoạt (P1-3, P1-4) & kiểm tra EMVCo CRC-16/CCITT-FALSE', () => {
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

    // Test vector chuẩn quốc tế cho CRC-16/CCITT-FALSE
    expect(computeCrc16CcittFalse('123456789')).toBe('29B1');
    const qr = buildVerifiedVietQrPayload({
      bankBin: '970422',
      accountNo: '0123456789',
      amount: 50_000,
      addInfo: 'Tra no',
    });
    expect(qr.isValid).toBe(true);
    expect(qr.crc.length).toBe(4);
  });
});
