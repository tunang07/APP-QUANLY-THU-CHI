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
  buildMultiCategoryExpenseEntry,
  buildPaydayAllocationEntry,
  buildRefundEntry,
  buildSplitBillEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import type {
  CashflowBehavior,
  EventBudget,
  LedgerAccount,
  LedgerEntry,
  QuickTemplate,
  RecurringBill,
} from '@/domain/ledger/types';
import { demoDb } from './database';
import {
  createDefaultDeviceConfig,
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
 * Tạo lại sạch sẽ Sandbox `vibevidb_demo` theo chân dung Người đi làm nhận lương
 * dùng 2 ngân hàng chính VietinBank & Agribank (TUYỆT ĐỐI KHÔNG ĐỤNG TỚI `vibevidb_prod`!)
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

  const baseAccounts: LedgerAccount[] = [
    ...createDefaultLedgerAccounts(now.getTime() - 86_400_000 * 65),
    {
      id: 'wallet_postpaid',
      name: 'Thẻ tín dụng',
      type: 'asset_wallet',
      walletSubType: 'credit',
      bankCode: 'CREDIT_CARD',
      creditLimit: 15_000_000,
      statementDay: 10,
      statementBalance: 450_000,
      color: '#BE185D',
      icon: '💳',
      sortOrder: 5,
      createdAt: now.getTime() - 86_400_000 * 65,
      archivedAt: null,
    },
  ];

  const demoEnvelopes: LedgerAccount[] = [
    {
      id: 'env_emergency',
      name: 'Quỹ dự phòng 6 tháng',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vtb',
      targetAmount: 30_000_000,
      deadline: addDays(now, 180).getTime(),
      color: '#10B981',
      icon: '🛡️',
      sortOrder: 1,
      createdAt: now.getTime() - 86_400_000 * 60,
      archivedAt: null,
    },
    {
      id: 'env_travel',
      name: 'Quỹ Du lịch & Nghỉ dưỡng',
      type: 'asset_envelope',
      parentWalletId: 'wallet_agb',
      targetAmount: 8_000_000,
      deadline: addDays(now, 90).getTime(),
      color: '#6366F1',
      icon: '✈️',
      sortOrder: 2,
      createdAt: now.getTime() - 86_400_000 * 50,
      archivedAt: null,
    },
    {
      id: 'env_upgrade',
      name: 'Quỹ Nâng cấp Thiết bị',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vtb',
      targetAmount: 15_000_000,
      deadline: addDays(now, 140).getTime(),
      color: '#F59E0B',
      icon: '💻',
      sortOrder: 3,
      createdAt: now.getTime() - 86_400_000 * 45,
      archivedAt: null,
    },
  ];

  const demoCounterparties: LedgerAccount[] = [
    {
      id: 'recv_minh',
      name: 'Minh (Team Dự án)',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: now.getTime() - 86_400_000 * 10,
      archivedAt: null,
    },
    {
      id: 'recv_huong',
      name: 'Hương (Phòng Kế hoạch)',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: now.getTime() - 86_400_000 * 8,
      archivedAt: null,
    },
    {
      id: 'pay_tuan',
      name: 'Tuấn (Nhóm Cầu lông)',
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

  const openTs = makeTs(prevMonthStart, 1, 7, 0);
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_vtb',
      deltaAmount: 14_500_000,
      isOpening: true,
      occurredAt: openTs,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ VietinBank',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_agb',
      deltaAmount: 6_200_000,
      isOpening: true,
      occurredAt: openTs + 1000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ Agribank',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_momo',
      deltaAmount: 650_000,
      isOpening: true,
      occurredAt: openTs + 2000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ MoMo',
    })
  );
  pushSafe(
    buildAdjustmentEntry({
      walletAccountId: 'wallet_cash',
      deltaAmount: 500_000,
      isOpening: true,
      occurredAt: openTs + 3000,
      budgetCycle: prevCycle,
      note: 'Số dư đầu kỳ Tiền mặt',
    })
  );

  // Khoanh hũ tích lũy
  pushSafe(
    buildTransferEntry({
      amount: 8_000_000,
      fromAccountId: 'wallet_vtb',
      toAccountId: 'env_emergency',
      occurredAt: makeTs(prevMonthStart, 1, 8, 0),
      budgetCycle: prevCycle,
      note: 'Khoanh Quỹ dự phòng từ VietinBank',
      isEnvelopeTransfer: true,
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 2_500_000,
      fromAccountId: 'wallet_agb',
      toAccountId: 'env_travel',
      occurredAt: makeTs(prevMonthStart, 1, 8, 5),
      budgetCycle: prevCycle,
      note: 'Khoanh Quỹ du lịch từ Agribank',
      isEnvelopeTransfer: true,
    })
  );
  pushSafe(
    buildTransferEntry({
      amount: 3_000_000,
      fromAccountId: 'wallet_vtb',
      toAccountId: 'env_upgrade',
      occurredAt: makeTs(prevMonthStart, 1, 8, 10),
      budgetCycle: prevCycle,
      note: 'Khoanh Quỹ thiết bị từ VietinBank',
      isEnvelopeTransfer: true,
    })
  );

  // === THÁNG TRƯỚC ===
  pushSafe(
    buildPaydayAllocationEntry({
      totalSalary: 18_000_000,
      incomeCategoryAccountId: 'cat_parttime',
      primaryWalletAccountId: 'wallet_vtb',
      allocations: [
        { targetAccountId: 'env_emergency', amount: 2_500_000 },
        { targetAccountId: 'env_upgrade', amount: 1_500_000 },
        { targetAccountId: 'wallet_agb', amount: 5_000_000 },
      ],
      occurredAt: makeTs(prevMonthStart, 1, 9, 0),
      budgetCycle: prevCycle,
      note: 'Lương tháng trước (Phân bổ tự động VietinBank)',
    })
  );
  pushSafe(
    buildIncomeEntry({
      amount: 2_500_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_resell',
      behavior: 'irregular',
      occurredAt: makeTs(prevMonthStart, 14, 18, 30),
      budgetCycle: prevCycle,
      note: 'Dự án freelance thiết kế hệ thống',
    })
  );
  pushSafe(
    buildExpenseEntry({
      amount: 3_200_000,
      walletAccountId: 'wallet_vtb',
      categoryAccountId: 'cat_housing',
      behavior: 'fixed',
      occurredAt: makeTs(prevMonthStart, 2, 19, 30),
      budgetCycle: prevCycle,
      note: 'Tiền thuê nhà + dịch vụ tháng trước',
      tags: ['#codinh'],
      recurringBillId: 'bill_rent',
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
    tags?: string[];
    billId?: string;
  }> = [
    { day: 2, hour: 12, amt: 55_000, w: 'wallet_agb', c: 'cat_food', b: 'discretionary', note: 'Cơm trưa văn phòng' },
    { day: 3, hour: 8, amt: 45_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Highlands PhinDi đầu tuần' },
    { day: 5, hour: 17, amt: 85_000, w: 'wallet_agb', c: 'cat_transport', b: 'discretionary', note: 'Đổ xăng RON 95-III đầy bình' },
    { day: 7, hour: 9, amt: 150_000, w: 'wallet_momo', c: 'cat_telecom', b: 'fixed', note: 'Gói 4G Viettel & iCloud', billId: 'bill_telecom' },
    { day: 9, hour: 19, amt: 450_000, w: 'wallet_postpaid', c: 'cat_shopping', b: 'discretionary', note: 'Áo sơ mi công sở Shopee' },
    { day: 12, hour: 12, amt: 60_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Bún bò Huế trưa' },
    { day: 15, hour: 20, amt: 280_000, w: 'wallet_agb', c: 'cat_entertainment', b: 'discretionary', note: 'Xem phim CGV cuối tuần' },
    { day: 18, hour: 18, amt: 500_000, w: 'wallet_agb', c: 'cat_health', b: 'fixed', note: 'Gia hạn thẻ tập Gym tháng', billId: 'bill_gym' },
    { day: 21, hour: 14, amt: 49_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Phúc Long trà đào cam sả' },
    { day: 24, hour: 19, amt: 360_000, w: 'wallet_vtb', c: 'cat_food', b: 'discretionary', note: 'Liên hoan team dự án' },
    { day: 26, hour: 11, amt: 800_000, w: 'wallet_agb', c: 'cat_housing', b: 'fixed', note: 'Đóng tiền điện nước tháng trước', billId: 'bill_electric' },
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
        tags: item.tags,
        recurringBillId: item.billId,
      })
    );
  }

  pushSafe(
    buildRefundEntry({
      amount: 120_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_shopping',
      behavior: 'discretionary',
      occurredAt: makeTs(prevMonthStart, 16, 14, 0),
      budgetCycle: prevCycle,
      note: 'Shopee hoàn tiền 1 món đổi size',
    })
  );

  // === THÁNG HIỆN TẠI ===
  pushSafe(
    buildPaydayAllocationEntry({
      totalSalary: 18_000_000,
      incomeCategoryAccountId: 'cat_parttime',
      primaryWalletAccountId: 'wallet_vtb',
      allocations: [
        { targetAccountId: 'env_emergency', amount: 3_000_000 },
        { targetAccountId: 'env_travel', amount: 1_500_000 },
        { targetAccountId: 'wallet_agb', amount: 5_000_000 },
      ],
      occurredAt: makeTs(currMonthStart, 1, 8, 30),
      budgetCycle: currCycle,
      note: 'Lương chính tháng này (Phân bổ VietinBank → Hũ & Agribank)',
    })
  );

  if (todayDay >= 2) {
    pushSafe(
      buildExpenseEntry({
        amount: 3_200_000,
        walletAccountId: 'wallet_vtb',
        categoryAccountId: 'cat_housing',
        behavior: 'fixed',
        occurredAt: makeTs(currMonthStart, 2, 19, 0),
        budgetCycle: currCycle,
        note: 'Tiền thuê nhà tháng này (VietinBank)',
        tags: ['#codinh'],
        recurringBillId: 'bill_rent',
      })
    );
  }

  if (todayDay >= 3) {
    pushSafe(
      buildMultiCategoryExpenseEntry({
        walletAccountId: 'wallet_agb',
        splits: [
          { categoryAccountId: 'cat_food', amount: 250_000 },
          { categoryAccountId: 'cat_shopping', amount: 140_000 },
          { categoryAccountId: 'cat_health', amount: 60_000 },
        ],
        behavior: 'discretionary',
        occurredAt: makeTs(currMonthStart, 3, 18, 20),
        budgetCycle: currCycle,
        note: 'Đi siêu thị WinMart cuối tuần (Tách 3 danh mục)',
        tags: ['#sieuthi'],
      })
    );
  }

  if (todayDay >= 4) {
    pushSafe(
      buildSplitBillEntry({
        walletAccountId: 'wallet_agb',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        myShare: 140_000,
        friendShares: [
          { counterpartyAccountId: 'recv_minh', counterpartyName: 'Minh (Team Dự án)', amount: 140_000 },
          { counterpartyAccountId: 'recv_huong', counterpartyName: 'Hương (Phòng Kế hoạch)', amount: 140_000 },
        ],
        occurredAt: makeTs(currMonthStart, 4, 19, 30),
        budgetCycle: currCycle,
        note: 'Ăn lẩu team công ty (chia 3 người)',
      })
    );
    pushSafe(
      buildDebtSettleEntry({
        direction: 'collect',
        amount: 80_000,
        walletAccountId: 'wallet_vtb',
        counterpartyAccountId: 'recv_huong',
        counterpartyName: 'Hương (Phòng Kế hoạch)',
        occurredAt: makeTs(currMonthStart, Math.min(todayDay, 5), 1, 15),
        budgetCycle: currCycle,
        note: 'Hương chuyển VietinBank trả trước 80k',
      })
    );
  }

  pushSafe(
    buildDebtIssueEntry({
      direction: 'borrowed',
      amount: 120_000,
      walletAccountId: 'wallet_cash',
      counterpartyAccountId: 'pay_tuan',
      counterpartyName: 'Tuấn (Nhóm Cầu lông)',
      occurredAt: makeTs(currMonthStart, Math.min(todayDay, 2), 18, 0),
      budgetCycle: currCycle,
      note: 'Tuấn ứng trước tiền sân cầu lông tuần này',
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
    tags?: string[];
  }> = [
    { day: 1, hour: 12, amt: 45_000, w: 'wallet_agb', c: 'cat_food', b: 'discretionary', note: 'Cơm trưa văn phòng' },
    { day: 1, hour: 15, amt: 39_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Cà phê muối chiều' },
    { day: 2, hour: 8, amt: 30_000, w: 'wallet_cash', c: 'cat_food', b: 'discretionary', note: 'Bánh mì ốp la sáng' },
    { day: 2, hour: 17, amt: 85_000, w: 'wallet_agb', c: 'cat_transport', b: 'discretionary', note: 'Đổ xăng Petrolimex' },
    { day: 4, hour: 12, amt: 55_000, w: 'wallet_agb', c: 'cat_food', b: 'discretionary', note: 'Phở bò tái lăn' },
    { day: 4, hour: 14, amt: 55_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Highlands trà sen vàng' },
    { day: 4, hour: 20, amt: 240_000, w: 'wallet_postpaid', c: 'cat_shopping', b: 'irregular', note: 'Đặt vé xe & phụ kiện chuyến đi', tags: ['#dulich'] },
    { day: 5, hour: 8, amt: 35_000, w: 'wallet_momo', c: 'cat_drink', b: 'discretionary', note: 'Cà phê sữa đá sáng' },
    { day: 8, hour: 12, amt: 50_000, w: 'wallet_agb', c: 'cat_food', b: 'discretionary', note: 'Bún chả Hà Nội' },
    { day: 10, hour: 19, amt: 420_000, w: 'wallet_vtb', c: 'cat_entertainment', b: 'discretionary', note: 'Đặt cọc homestay cuối năm', tags: ['#dulich'] },
  ];

  for (const item of currExpenses) {
    if (item.day <= todayDay) {
      const safeHour =
        item.day === todayDay
          ? Math.min(item.hour, Math.max(0, now.getHours() - 1))
          : item.hour;
      pushSafe(
        buildExpenseEntry({
          amount: item.amt,
          walletAccountId: item.w,
          categoryAccountId: item.c,
          behavior: item.b,
          occurredAt: makeTs(currMonthStart, item.day, safeHour, 10),
          budgetCycle: currCycle,
          note: item.note,
          tags: item.tags,
        })
      );
    }
  }

  const demoBills: RecurringBill[] = [
    {
      id: 'bill_rent',
      name: 'Tiền thuê nhà & dịch vụ',
      amount: 3_200_000,
      categoryAccountId: 'cat_housing',
      walletAccountId: 'wallet_vtb',
      behavior: 'fixed',
      dayOfMonth: 2,
      isActive: true,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: 'bill_electric',
      name: 'Tiền điện nước & Internet',
      amount: 800_000,
      categoryAccountId: 'cat_housing',
      walletAccountId: 'wallet_agb',
      behavior: 'fixed',
      dayOfMonth: 12,
      isActive: true,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: 'bill_telecom',
      name: 'Gói 4G Viettel & iCloud',
      amount: 150_000,
      categoryAccountId: 'cat_telecom',
      walletAccountId: 'wallet_momo',
      behavior: 'fixed',
      dayOfMonth: 7,
      isActive: true,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: 'bill_gym',
      name: 'Thẻ tập Gym hằng tháng',
      amount: 500_000,
      categoryAccountId: 'cat_health',
      walletAccountId: 'wallet_agb',
      behavior: 'fixed',
      dayOfMonth: 18,
      isActive: true,
      archivedAt: null,
      deletedAt: null,
    },
  ];

  const demoEventBudgets: EventBudget[] = [
    {
      id: 'evt_dulich',
      tag: '#dulich',
      name: 'Du lịch cuối năm',
      targetBudget: 3_000_000,
      icon: '✈️',
      color: '#6366F1',
      excludeFromMonthlyAnalytics: true,
      createdAt: openTs,
      updatedAt: openTs,
      archivedAt: null,
      deletedAt: null,
    },
  ];

  const demoTemplates: QuickTemplate[] = [
    {
      id: 'tpl_comtrua',
      label: 'Cơm trưa 45k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 45_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_food',
      note: 'Cơm trưa văn phòng',
      usageCount: 22,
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
      note: 'Cà phê sữa đá sáng',
      usageCount: 19,
      pinned: true,
      lastUsedAt: now.getTime(),
    },
    {
      id: 'tpl_xang',
      label: 'Đổ xăng 85k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 85_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_transport',
      note: 'Đổ xăng RON 95',
      usageCount: 11,
      pinned: true,
      lastUsedAt: now.getTime(),
    },
    {
      id: 'tpl_guixe',
      label: 'Gửi xe 10k',
      kind: 'expense',
      behavior: 'discretionary',
      amount: 10_000,
      walletAccountId: 'wallet_cash',
      categoryAccountId: 'cat_transport',
      note: 'Gửi xe tòa nhà',
      usageCount: 9,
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
      demoDb.eventBudgets,
      demoDb.quickTemplates,
      demoDb.settings,
      demoDb.deviceConfig,
    ],
    async () => {
      await demoDb.accounts.bulkPut([
        ...baseAccounts,
        ...demoEnvelopes,
        ...demoCounterparties,
      ]);
      await demoDb.entries.bulkPut(entries);
      await demoDb.recurringBills.bulkPut(demoBills);
      await demoDb.eventBudgets.bulkPut(demoEventBudgets);
      await demoDb.quickTemplates.bulkPut(demoTemplates);
      await demoDb.settings.put({
        ...DEFAULT_USER_SETTINGS,
        monthlyBudget: 10_000_000,
        ledgerEpoch: openTs,
        onboardingCompleted: true,
        paydayTemplate: {
          primaryWalletId: 'wallet_vtb',
          incomeCategoryAccountId: 'cat_parttime',
          allocations: [
            { targetAccountId: 'env_emergency', mode: 'percent', value: 15 },
            { targetAccountId: 'env_travel', mode: 'fixed', value: 1_500_000 },
            { targetAccountId: 'wallet_agb', mode: 'fixed', value: 5_000_000 },
          ],
          defaultNote: 'Lương chính hằng tháng (VietinBank → Hũ & Agribank)',
        },
      });
      await demoDb.deviceConfig.put(createDefaultDeviceConfig());
    }
  );

  return { entryCount: entries.length };
}
