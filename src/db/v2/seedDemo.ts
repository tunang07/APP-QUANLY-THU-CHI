import {
  addDays,
  format,
  getDaysInMonth,
  setDate,
  setHours,
  setMinutes,
  startOfMonth,
  subMonths,
} from 'date-fns';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildDebtSettleEntry,
  buildExpenseEntry,
  buildIncomeEntry,
  buildRefundEntry,
  buildSplitBillEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import type {
  CashflowBehavior,
  LedgerAccount,
  LedgerEntry,
  QuickTemplate,
  RecurringBill,
} from '@/domain/ledger/types';
import { demoDb } from './database';
import {
  createDefaultLedgerAccounts,
  DEFAULT_USER_SETTINGS,
} from './presets';

function makeTs(
  baseMonthStart: Date,
  day: number,
  hour: number,
  minute: number
): number {
  const maxDay = getDaysInMonth(baseMonthStart);
  const clamped = Math.min(Math.max(1, day), maxDay);
  return setMinutes(setHours(setDate(baseMonthStart, clamped), hour), minute).getTime();
}

/**
 * Tạo lại sạch sẽ Sandbox `vibevidb_demo` với 2 tháng dữ liệu Sổ cái Kép hoàn hảo:
 * - Bất biến sum(postings) === 0 trên 100% giao dịch
 * - Có đủ cả: Thu nhập cố định, Chi cố định (tiền trọ tách biệt!), Chi biến đổi, Hoàn tiền Shopee (refund),
 *   Chia hóa đơn nhóm đa bút toán, Trả nợ từng phần, Hũ tiết kiệm gắn ví mẹ (asset_envelope),
 *   và Template 1 chạm!
 * - TUYỆT ĐỐI KHÔNG ĐỤNG TỚI `vibevidb_prod`!
 */
export async function rebuildDemoSandboxDatabase(): Promise<{
  entryCount: number;
}> {
  await demoDb.delete();
  await demoDb.open();

  const now = new Date();
  const currMonthStart = startOfMonth(now);
  const prevMonthStart = startOfMonth(subMonths(now, 1));
  const todayDay = now.getDate();
  const currCycle = format(now, 'yyyy-MM');
  const prevCycle = format(prevMonthStart, 'yyyy-MM');

  const baseAccounts = createDefaultLedgerAccounts(now.getTime() - 86_400_000 * 65);

  // Hũ tích lũy gắn chặt với ví mẹ (asset_envelope -> parentWalletId)
  const demoEnvelopes: LedgerAccount[] = [
    {
      id: 'env_ipad',
      name: 'Hũ iPad Air học tập',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vcb',
      targetAmount: 12_500_000,
      deadline: addDays(now, 95).getTime(),
      color: '#6366F1',
      icon: '📱',
      sortOrder: 1,
      createdAt: now.getTime() - 86_400_000 * 60,
      archivedAt: null,
    },
    {
      id: 'env_dalat',
      name: 'Quỹ Đà Lạt cuối kỳ',
      type: 'asset_envelope',
      parentWalletId: 'wallet_mb',
      targetAmount: 3_000_000,
      deadline: addDays(now, 45).getTime(),
      color: '#10B981',
      icon: '🌲',
      sortOrder: 2,
      createdAt: now.getTime() - 86_400_000 * 45,
      archivedAt: null,
    },
    {
      id: 'env_emergency',
      name: 'Quỹ dự phòng khẩn cấp',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vcb',
      targetAmount: 2_000_000,
      color: '#F59E0B',
      icon: '🛡️',
      sortOrder: 3,
      createdAt: now.getTime() - 86_400_000 * 55,
      archivedAt: null,
    },
  ];

  // Tài khoản đối tác sổ nợ (receivable & payable)
  const demoCounterparties: LedgerAccount[] = [
    {
      id: 'recv_minh',
      name: 'Minh K68 (Nhóm Đồ án)',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: now.getTime() - 86_400_000 * 10,
      archivedAt: null,
    },
    {
      id: 'recv_huong',
      name: 'Hương CLB Truyền thông',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: now.getTime() - 86_400_000 * 8,
      archivedAt: null,
    },
    {
      id: 'pay_tuan',
      name: 'Tuấn (Cùng phòng trọ)',
      type: 'payable',
      color: '#F43F5E',
      icon: '🧾',
      createdAt: now.getTime() - 86_400_000 * 5,
      archivedAt: null,
    },
  ];

  const entries: LedgerEntry[] = [];
  const pushSafe = (entry: LedgerEntry) => {
    if (entry.occurredAt <= now.getTime()) {
      entries.push(entry);
    }
  };

  // Số dư đầu kỳ 2 tháng trước
  const openTs = makeTs(prevMonthStart, 1, 7, 0);
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_vcb',
      deltaAmount: 5_200_000,
      isOpening: true,
      occurredAt: openTs,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ Vietcombank',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_mb',
      deltaAmount: 2_450_000,
      isOpening: true,
      occurredAt: openTs + 1000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ MB Bank',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_momo',
      deltaAmount: 350_000,
      isOpening: true,
      occurredAt: openTs + 2000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ MoMo',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_cash',
      deltaAmount: 300_000,
      isOpening: true,
      occurredAt: openTs + 3000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ Tiền mặt',
    })
  );

  // Chuyển tiền vào các Hũ tiết kiệm (Từ ví mẹ -> Hũ, tổng tài sản giữ nguyên!)
  pushSafe(
    buildTransferEntry({
      amount: 3_500_000,
      fromAccountId: 'wallet_vcb',
      toAccountId: 'env_ipad',
      occurredAt: makeTs(prevMonthStart, 1, 8, 0),
      budgetCycle: prevCycle,
      note: 'Khoanh quỹ mua iPad từ Vietcombank',
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 1_200_000,
      fromAccountId: 'wallet_mb',
      toAccountId: 'env_dalat',
      occurredAt: makeTs(prevMonthStart, 1, 8, 5),
      budgetCycle: prevCycle,
      note: 'Khoanh quỹ du lịch Đà Lạt',
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 1_000_000,
      fromAccountId: 'wallet_vcb',
      toAccountId: 'env_emergency',
      occurredAt: makeTs(prevMonthStart, 1, 8, 10),
      budgetCycle: prevCycle,
      note: 'Khoanh quỹ dự phòng khẩn cấp',
    })
  );

  // === THÁNG TRƯỚC ===
  pushSafe(
    buildIncomeEntry({
      amount: 4_500_000,
      walletAccountId: 'wallet_vcb',
      categoryAccountId: 'cat_family',
      behavior: 'fixed',
      occurredAt: makeTs(prevMonthStart, 1, 9, 0),
      budgetCycle: prevCycle,
      note: 'Gia đình chuyển khoản sinh hoạt tháng',
    })
  );
  pushSafe(
    buildIncomeEntry({
      amount: 2_200_000,
      walletAccountId: 'wallet_mb',
      categoryAccountId: 'cat_parttime',
      behavior: 'fixed',
      occurredAt: makeTs(prevMonthStart, 5, 20, 30),
      budgetCycle: prevCycle,
      note: 'Lương gia sư & làm thêm tháng trước',
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 1_200_000,
      fromAccountId: 'wallet_vcb',
      toAccountId: 'wallet_momo',
      occurredAt: makeTs(prevMonthStart, 2, 9, 15),
      budgetCycle: prevCycle,
      note: 'Nạp MoMo từ VCB',
    })
  );
  pushSafe(
    buildExpenseEntry({
      amount: 2_200_000,
      walletAccountId: 'wallet_vcb',
      categoryAccountId: 'cat_housing',
      behavior: 'fixed',
      occurredAt: makeTs(prevMonthStart, 3, 19, 30),
      budgetCycle: prevCycle,
      note: 'Tiền phòng trọ + điện nước tháng trước',
      tags: ['#codinh'],
    })
  );

  const prevExpenses: Array<{
    day: number;
    hour: number;
    amt: number;
    w: string;
    c: string;
    b: CashflowBehavior;
    note: string;
  }> = [
    { day: 1, hour: 12, amt: 35_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Cơm tấm sườn trứng cổng sau' },
    { day: 2, hour: 14, amt: 25_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Trà sữa kem tuyết Mixue' },
    { day: 4, hour: 8, amt: 20_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Bánh mì chả cá buổi sáng' },
    { day: 4, hour: 17, amt: 70_000, w: 'wallet_momo', c: 'cat_transport', b: 'discretionary', note: 'Đổ xăng RON 95-III đầy bình' },
    { day: 5, hour: 12, amt: 40_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Bún bò Huế căn tin' },
    { day: 7, hour: 9, amt: 90_000, w: 'wallet_momo', c: 'cat_telecom', b: 'fixed', note: 'Gia hạn gói 4G Viettel ST90N' },
    { day: 8, hour: 15, amt: 49_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Highlands PhinDi Hạnh Nhân' },
    { day: 9, hour: 11, amt: 65_000, w: 'wallet_mb', c: 'cat_study', b: 'irregular', note: 'Photo giáo trình Giải thuật' },
    { day: 10, hour: 20, amt: 165_000, w: 'wallet_mb', c: 'cat_entertainment', b: 'discretionary', note: 'Xem phim CGV U22 + bắp nước' },
    { day: 12, hour: 12, amt: 35_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Cơm gà xối mỡ' },
    { day: 14, hour: 18, amt: 240_000, w: 'wallet_postpaid', c: 'cat_shopping', b: 'discretionary', note: 'Đặt áo thun Shopee' },
    { day: 16, hour: 19, amt: 65_000, w: 'wallet_momo', c: 'cat_food', b: 'discretionary', note: 'Mì cay cấp độ 2' },
    { day: 19, hour: 12, amt: 35_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Cơm bình dân trưa' },
    { day: 20, hour: 17, amt: 75_000, w: 'wallet_momo', c: 'cat_transport', b: 'discretionary', note: 'Đổ xăng tuần mới' },
    { day: 22, hour: 14, amt: 30_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Cà phê muối chú Long' },
    { day: 25, hour: 19, amt: 180_000, w: 'wallet_mb', c: 'cat_food', b: 'discretionary', note: 'Ăn nướng cùng nhóm đồ án' },
    { day: 27, hour: 12, amt: 30_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Mì trộn trứng lòng đào' },
  ];

  for (const item of prevExpenses) {
    pushSafe(
      buildExpenseEntry({
        amount: item.amt,
        walletAccountId: item.w,
        categoryAccountId: item.c,
        behavior: item.b,
        occurredAt: makeTs(prevMonthStart, item.day, item.hour, 15),
        budgetCycle: prevCycle,
        note: item.note,
      })
    );
  }

  // Minh họa Hoàn tiền Shopee (Refund): giảm chi ròng cat_shopping, KHÔNG tăng Thu nhập!
  pushSafe(
    buildRefundEntry({
      amount: 80_000,
      walletAccountId: 'wallet_mb',
      categoryAccountId: 'cat_shopping',
      behavior: 'discretionary',
      occurredAt: makeTs(prevMonthStart, 18, 14, 0),
      budgetCycle: prevCycle,
      note: 'Shopee hoàn tiền 1 món hết hàng',
    })
  );

  // Trả dư nợ Ví trả sau tháng trước
  pushSafe(
    buildTransferEntry({
      amount: 240_000,
      fromAccountId: 'wallet_mb',
      toAccountId: 'wallet_postpaid',
      occurredAt: makeTs(prevMonthStart, 28, 20, 0),
      budgetCycle: prevCycle,
      note: 'Tất toán Ví Trả Sau MoMo đúng hạn',
    })
  );

  // === THÁNG HIỆN TẠI ===
  pushSafe(
    buildIncomeEntry({
      amount: 4_500_000,
      walletAccountId: 'wallet_vcb',
      categoryAccountId: 'cat_family',
      behavior: 'fixed',
      occurredAt: makeTs(currMonthStart, 1, 8, 30),
      budgetCycle: currCycle,
      note: 'Mẹ chuyển tiền sinh hoạt đầu tháng',
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 1_000_000,
      fromAccountId: 'wallet_vcb',
      toAccountId: 'wallet_momo',
      occurredAt: makeTs(currMonthStart, 1, 9, 0),
      budgetCycle: currCycle,
      note: 'Nạp MoMo từ VCB',
    })
  );

  if (todayDay >= 2) {
    pushSafe(
      buildExpenseEntry({
        amount: 2_200_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_housing',
        behavior: 'fixed',
        occurredAt: makeTs(currMonthStart, 2, 19, 0),
        budgetCycle: currCycle,
        note: 'Tiền phòng trọ tháng này',
        tags: ['#codinh'],
      })
    );
  }
  if (todayDay >= 3) {
    pushSafe(
      buildIncomeEntry({
        amount: 2_200_000,
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_parttime',
        behavior: 'fixed',
        occurredAt: makeTs(currMonthStart, 3, 21, 0),
        budgetCycle: currCycle,
        note: 'Lương gia sư & part-time',
      })
    );
  }

  // Minh họa Chia bill nhóm đa bút toán (1 LedgerEntry duy nhất!)
  if (todayDay >= 4) {
    pushSafe(
      buildSplitBillEntry({
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        myShare: 110_000,
        friendShares: [
          { counterpartyAccountId: 'recv_minh', counterpartyName: 'Minh K68 (Nhóm Đồ án)', amount: 110_000 },
          { counterpartyAccountId: 'recv_huong', counterpartyName: 'Hương CLB Truyền thông', amount: 110_000 },
        ],
        occurredAt: makeTs(currMonthStart, 4, 19, 30),
        budgetCycle: currCycle,
        note: 'Lẩu Dookki nhóm đồ án (chia 3 người)',
      })
    );
    // Hương trả trước 50k (trả từng phần — tự động còn nợ 60k!)
    pushSafe(
      buildDebtSettleEntry({
        direction: 'collect',
        amount: 50_000,
        walletAccountId: 'wallet_momo',
        counterpartyAccountId: 'recv_huong',
        counterpartyName: 'Hương CLB Truyền thông',
        occurredAt: makeTs(currMonthStart, Math.min(todayDay, 5), 1, 15),
        budgetCycle: currCycle,
        note: 'Hương chuyển trả trước 50k tiền lẩu',
      })
    );
  }

  // Mình nợ Tuấn 95k tiền Wi-Fi + nước bình (ghi nợ 1-1 chuẩn sổ cái kép!)
  pushSafe(
    buildDebtIssueEntry({
      direction: 'borrowed',
      amount: 95_000,
      walletAccountId: 'wallet_cash',
      counterpartyAccountId: 'pay_tuan',
      counterpartyName: 'Tuấn (Cùng phòng trọ)',
      occurredAt: makeTs(currMonthStart, Math.min(todayDay, 2), 18, 0),
      budgetCycle: currCycle,
      note: 'Tuấn ứng trước tiền Wi-Fi & nước bình',
    })
  );

  const currExpenses: Array<{
    day: number;
    hour: number;
    amt: number;
    w: string;
    c: string;
    b: CashflowBehavior;
    note: string;
  }> = [
    { day: 1, hour: 12, amt: 35_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Cơm tấm sườn bì chả' },
    { day: 1, hour: 15, amt: 25_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Hồng trà kem cheese Mixue' },
    { day: 2, hour: 8, amt: 20_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Xôi xéo buổi sáng' },
    { day: 2, hour: 17, amt: 70_000, w: 'wallet_momo', c: 'cat_transport', b: 'discretionary', note: 'Đổ xăng Petrolimex' },
    // Ngày 3 chỉ có thu nhập -> Ngày 0đ chi tiêu!
    { day: 4, hour: 12, amt: 45_000, w: 'wallet_momo', c: 'cat_food', b: 'discretionary', note: 'Phở bò tái lăn' },
    { day: 4, hour: 14, amt: 49_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Highlands trà sen vàng chạy deadline' },
    { day: 4, hour: 20, amt: 145_000, w: 'wallet_postpaid', c: 'cat_shopping', b: 'irregular', note: 'Mua chuột không dây học code' },
    { day: 5, hour: 1, amt: 32_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Cà phê sữa đá thức khuya vibecode' },
    { day: 8, hour: 12, amt: 40_000, w: 'wallet_momo', c: 'cat_food', b: 'discretionary', note: 'Cơm trộn Hàn Quốc' },
    { day: 10, hour: 14, amt: 35_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Matcha Latte đá xay' },
    { day: 12, hour: 12, amt: 35_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Cơm rang dưa bò' },
    { day: 14, hour: 19, amt: 155_000, w: 'wallet_mb', c: 'cat_entertainment', b: 'discretionary', note: 'Thuê sân cầu lông CLB' },
  ];

  for (const item of currExpenses) {
    if (item.day <= todayDay) {
      const safeHour =
        item.day === todayDay ? Math.min(item.hour, Math.max(0, now.getHours() - 1)) : item.hour;
      pushSafe(
        buildExpenseEntry({
          amount: item.amt,
          walletAccountId: item.w,
          categoryAccountId: item.c,
          behavior: item.b,
          occurredAt: makeTs(currMonthStart, item.day, safeHour, 10),
          budgetCycle: currCycle,
          note: item.note,
        })
      );
    }
  }

  const demoBills: RecurringBill[] = [
    {
      id: 'bill_rent',
      name: 'Tiền phòng trọ & dịch vụ',
      amount: 2_200_000,
      categoryAccountId: 'cat_housing',
      walletAccountId: 'wallet_vcb',
      behavior: 'fixed',
      dayOfMonth: 2,
      lastPaidCycle: todayDay >= 2 ? currCycle : prevCycle,
      isActive: true,
      archivedAt: null,
    },
    {
      id: 'bill_4g',
      name: 'Gói 4G Viettel ST90N',
      amount: 90_000,
      categoryAccountId: 'cat_telecom',
      walletAccountId: 'wallet_momo',
      behavior: 'fixed',
      dayOfMonth: 7,
      lastPaidCycle: prevCycle,
      isActive: true,
      archivedAt: null,
    },
    {
      id: 'bill_electric',
      name: 'Tiền điện nước chia phòng',
      amount: 320_000,
      categoryAccountId: 'cat_housing',
      walletAccountId: 'wallet_vcb',
      behavior: 'fixed',
      dayOfMonth: 12,
      lastPaidCycle: prevCycle,
      isActive: true,
      archivedAt: null,
    },
    {
      id: 'bill_yt',
      name: 'YouTube Premium & iCloud 50GB',
      amount: 44_000,
      categoryAccountId: 'cat_telecom',
      walletAccountId: 'wallet_momo',
      behavior: 'fixed',
      dayOfMonth: 25,
      lastPaidCycle: prevCycle,
      isActive: true,
      archivedAt: null,
    },
  ];

  const demoTemplates: QuickTemplate[] = [
    {
      id: 'tpl_comtrua',
      label: 'Cơm trưa 35k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 35_000,
      walletAccountId: 'wallet_cash',
      categoryAccountId: 'cat_food',
      note: 'Cơm tấm sườn trứng',
      usageCount: 18,
      pinned: true,
      lastUsedAt: now.getTime(),
    },
    {
      id: 'tpl_guixe',
      label: 'Gửi xe 5k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 5_000,
      walletAccountId: 'wallet_cash',
      categoryAccountId: 'cat_transport',
      note: 'Vé gửi xe giảng đường',
      usageCount: 15,
      pinned: true,
      lastUsedAt: now.getTime(),
    },
    {
      id: 'tpl_cafe',
      label: 'Cà phê 35k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 35_000,
      walletAccountId: 'wallet_momo',
      categoryAccountId: 'cat_drink',
      note: 'Cà phê sữa đá',
      usageCount: 12,
      pinned: true,
      lastUsedAt: now.getTime(),
    },
    {
      id: 'tpl_xang',
      label: 'Đổ xăng 70k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 70_000,
      walletAccountId: 'wallet_momo',
      categoryAccountId: 'cat_transport',
      note: 'Đổ xăng RON 95',
      usageCount: 6,
      pinned: false,
      lastUsedAt: now.getTime(),
    },
  ];

  await demoDb.transaction(
    'rw',
    [
      demoDb.accounts,
      demoDb.entries,
      demoDb.recurringBills,
      demoDb.quickTemplates,
      demoDb.settings,
    ],
    async () => {
      await demoDb.accounts.bulkPut([
        ...baseAccounts,
        ...demoEnvelopes,
        ...demoCounterparties,
      ]);
      await demoDb.entries.bulkPut(entries);
      await demoDb.recurringBills.bulkPut(demoBills);
      await demoDb.quickTemplates.bulkPut(demoTemplates);
      await demoDb.settings.put({
        ...DEFAULT_USER_SETTINGS,
        monthlyBudget: 5_500_000,
        ledgerEpoch: openTs,
      });
    }
  );

  return { entryCount: entries.length };
}
