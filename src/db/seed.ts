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
import { DEFAULT_CATEGORIES, DEFAULT_USER_SETTINGS } from './defaults';
import { db, syncAllWalletBalances } from './index';
import type {
  DebtRecord,
  RecurringBill,
  SavingsGoal,
  Transaction,
  Wallet,
} from './schema';

function makeTimestamp(
  baseMonthStart: Date,
  dayOfMonth: number,
  hour: number,
  minute: number
): number {
  const maxDay = getDaysInMonth(baseMonthStart);
  const clampedDay = Math.min(Math.max(1, dayOfMonth), maxDay);
  return setMinutes(setHours(setDate(baseMonthStart, clampedDay), hour), minute).getTime();
}

/**
 * Bộ sinh dữ liệu mẫu 2 tháng siêu thực tế cho Sinh viên Năm 2 Việt Nam.
 * Bao gồm:
 * - Lương gia sư, trợ cấp gia đình, học bổng khuyến khích
 * - Tiền phòng trọ, 4G, cơm tấm, bún bò, trà sữa Mixue/Highlands, đổ xăng, gửi xe
 * - Xen kẽ các "Ngày 0đ" để kiểm thử Huy hiệu Ngày Không Tiêu Tiền & Heatmap
 * - Chuyển tiền nội bộ VCB -> MoMo / Tiền mặt
 * - Sổ nợ bạn bè, Hũ tiết kiệm iPad & Hóa đơn định kỳ
 */
export async function seedStudentDemoData(): Promise<{
  transactionCount: number;
  walletCount: number;
}> {
  const now = new Date();
  const currentMonthStart = startOfMonth(now);
  const prevMonthStart = startOfMonth(subMonths(now, 1));
  const todayDay = now.getDate();
  const currentMonthKey = format(now, 'yyyy-MM');
  const prevMonthKey = format(prevMonthStart, 'yyyy-MM');

  const demoWallets: Wallet[] = [
    {
      id: 'wallet_vcb',
      name: 'Vietcombank',
      type: 'bank',
      bankCode: 'VCB',
      balance: 0,
      initialBalance: 1_250_000,
      color: '#059669',
      icon: '🏛️',
      sortOrder: 1,
      createdAt: now.getTime() - 86_400_000 * 60,
    },
    {
      id: 'wallet_mb',
      name: 'MB Bank',
      type: 'bank',
      bankCode: 'MB',
      balance: 0,
      initialBalance: 850_000,
      color: '#2563EB',
      icon: '🏦',
      sortOrder: 2,
      createdAt: now.getTime() - 86_400_000 * 59,
    },
    {
      id: 'wallet_momo',
      name: 'MoMo',
      type: 'ewallet',
      bankCode: 'MOMO',
      balance: 0,
      initialBalance: 320_000,
      color: '#EC4899',
      icon: '🦄',
      sortOrder: 3,
      createdAt: now.getTime() - 86_400_000 * 58,
    },
    {
      id: 'wallet_cash',
      name: 'Tiền mặt',
      type: 'cash',
      bankCode: 'CASH',
      balance: 0,
      initialBalance: 280_000,
      color: '#10B981',
      icon: '💵',
      sortOrder: 4,
      createdAt: now.getTime() - 86_400_000 * 57,
    },
    {
      id: 'wallet_postpaid',
      name: 'Ví Trả Sau MoMo',
      type: 'credit',
      bankCode: 'MOMO_POSTPAID',
      balance: 0,
      initialBalance: 0,
      creditLimit: 3_000_000,
      statementDay: 10,
      color: '#BE185D',
      icon: '⏳',
      sortOrder: 5,
      createdAt: now.getTime() - 86_400_000 * 56,
    },
  ];

  const transactions: Transaction[] = [];
  let seq = 1;

  const pushTx = (
    monthBase: Date,
    day: number,
    hour: number,
    minute: number,
    partial: Omit<Transaction, 'id' | 'date' | 'createdAt' | 'updatedAt'>
  ) => {
    const ts = makeTimestamp(monthBase, day, hour, minute);
    if (ts > now.getTime()) return; // Không sinh giao dịch tương lai vượt quá giờ hiện tại
    transactions.push({
      ...partial,
      id: `demo_tx_${seq++}`,
      date: ts,
      createdAt: ts,
      updatedAt: ts,
    });
  };

  // =========================================================================
  // 1. THÁNG TRƯỚC (Đầy đủ cả tháng để so sánh Burn Rate & 6-Month Cashflow)
  // =========================================================================
  pushTx(prevMonthStart, 1, 8, 30, {
    type: 'income',
    amount: 4_500_000,
    walletId: 'wallet_vcb',
    categoryId: 'cat_family',
    note: 'Mẹ gửi tiền sinh hoạt tháng',
    tags: ['#giadinh'],
  });
  pushTx(prevMonthStart, 2, 9, 15, {
    type: 'transfer',
    amount: 1_200_000,
    walletId: 'wallet_vcb',
    toWalletId: 'wallet_momo',
    note: 'Nạp tiền từ VCB vào ví MoMo',
  });
  pushTx(prevMonthStart, 2, 10, 0, {
    type: 'transfer',
    amount: 600_000,
    walletId: 'wallet_vcb',
    toWalletId: 'wallet_cash',
    note: 'Rút tiền mặt cây ATM cổng trường',
  });
  pushTx(prevMonthStart, 3, 19, 30, {
    type: 'expense',
    amount: 2_200_000,
    walletId: 'wallet_vcb',
    categoryId: 'cat_housing',
    note: 'Đóng tiền phòng trọ + điện nước',
    isFixedExpense: true,
    tags: ['#codinh'],
  });
  pushTx(prevMonthStart, 5, 20, 45, {
    type: 'income',
    amount: 1_800_000,
    walletId: 'wallet_mb',
    categoryId: 'cat_parttime',
    note: 'Lương gia sư Toán lớp 9 (8 buổi)',
    tags: ['#giasu'],
  });
  pushTx(prevMonthStart, 18, 15, 10, {
    type: 'income',
    amount: 450_000,
    walletId: 'wallet_mb',
    categoryId: 'cat_resell',
    note: 'Pass lại máy tính Casio FX-580VNX cũ',
  });

  // Lịch chi tiêu sinh viên tháng trước (chừa các ngày 6, 11, 17, 23 làm "Ngày 0đ")
  const prevDailyPatterns: Array<{
    day: number;
    hour: number;
    amount: number;
    walletId: string;
    categoryId: string;
    note: string;
    tags?: string[];
  }> = [
    { day: 1, hour: 12, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Cơm tấm sườn trứng cổng sau' },
    { day: 2, hour: 14, amount: 25_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Trà sữa kem tuyết Mixue', tags: ['#trasua'] },
    { day: 4, hour: 7, amount: 20_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Bánh mì chả cá + sữa đậu nành' },
    { day: 4, hour: 17, amount: 70_000, walletId: 'wallet_momo', categoryId: 'cat_transport', note: 'Đổ xăng RON 95-III đầy bình' },
    { day: 5, hour: 12, amount: 40_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Bún bò Huế căn tin B1' },
    { day: 7, hour: 9, amount: 90_000, walletId: 'wallet_momo', categoryId: 'cat_telecom', note: 'Gia hạn gói 4G Viettel ST90N', tags: ['#codinh'] },
    { day: 8, hour: 15, amount: 49_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Highlands PhinDi Hạnh Nhân học nhóm', tags: ['#hocnhom'] },
    { day: 9, hour: 11, amount: 65_000, walletId: 'wallet_mb', categoryId: 'cat_study', note: 'Photo giáo trình Cấu trúc dữ liệu & Giải thuật' },
    { day: 10, hour: 20, amount: 165_000, walletId: 'wallet_mb', categoryId: 'cat_entertainment', note: 'Xem phim CGV vé U22 + bắp nước', tags: ['#cuoituan'] },
    { day: 12, hour: 12, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Cơm gà xối mỡ ký túc xá' },
    { day: 13, hour: 16, amount: 38_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Trà ô long sữa Phê La (áp mã giảm)' },
    { day: 14, hour: 18, amount: 189_000, walletId: 'wallet_postpaid', categoryId: 'cat_shopping', note: 'Săn sale Shopee áo thun local brand', tags: ['#sansale'] },
    { day: 15, hour: 12, amount: 45_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Bún đậu mắm tôm mẹt đầy đủ' },
    { day: 16, hour: 8, amount: 5_000, walletId: 'wallet_cash', categoryId: 'cat_transport', note: 'Gửi xe nhà xe giảng đường' },
    { day: 16, hour: 19, amount: 65_000, walletId: 'wallet_momo', categoryId: 'cat_food', note: 'Mì cay cấp độ 2 đi ăn cùng bàn' },
    { day: 19, hour: 12, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Cơm bình dân sườn xào chua ngọt' },
    { day: 20, hour: 17, amount: 75_000, walletId: 'wallet_momo', categoryId: 'cat_transport', note: 'Đổ xăng + bơm lốp xe máy' },
    { day: 21, hour: 21, amount: 120_000, walletId: 'wallet_mb', categoryId: 'cat_social', note: 'Góp quà sinh nhật lớp trưởng K68' },
    { day: 22, hour: 13, amount: 30_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Cà phê muối chú Long tỉnh ngủ ôn thi' },
    { day: 24, hour: 12, amount: 40_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Phở bò tái nạm đầu ngõ' },
    { day: 25, hour: 19, amount: 210_000, walletId: 'wallet_mb', categoryId: 'cat_food', note: 'Lẩu Tokbokki Dookki liên hoan nhóm đồ án', tags: ['#dichoi'] },
    { day: 26, hour: 10, amount: 55_000, walletId: 'wallet_momo', categoryId: 'cat_health', note: 'Vitamin C sủi & thuốc nhỏ mắt V.Rohto' },
    { day: 27, hour: 12, amount: 30_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Mì trộn Indomie trứng lòng đào' },
    { day: 28, hour: 15, amount: 25_000, walletId: 'wallet_momo', categoryId: 'cat_telecom', note: 'YouTube Premium gói sinh viên share nhóm' },
  ];

  for (const item of prevDailyPatterns) {
    pushTx(prevMonthStart, item.day, item.hour, 20, {
      type: 'expense',
      amount: item.amount,
      walletId: item.walletId,
      categoryId: item.categoryId,
      note: item.note,
      tags: item.tags,
    });
  }

  // Trả nợ Ví trả sau cuối tháng trước
  pushTx(prevMonthStart, 28, 20, 0, {
    type: 'transfer',
    amount: 189_000,
    walletId: 'wallet_mb',
    toWalletId: 'wallet_postpaid',
    note: 'Tất toán dư nợ Ví Trả Sau MoMo đúng hạn',
  });

  // =========================================================================
  // 2. THÁNG NÀY (Sinh linh hoạt tới đúng ngày hôm nay `todayDay`)
  // =========================================================================
  pushTx(currentMonthStart, 1, 8, 15, {
    type: 'income',
    amount: 4_500_000,
    walletId: 'wallet_vcb',
    categoryId: 'cat_family',
    note: 'Mẹ chuyển khoản tiền sinh hoạt đầu tháng',
    tags: ['#giadinh'],
  });

  pushTx(currentMonthStart, 1, 9, 0, {
    type: 'transfer',
    amount: 1_000_000,
    walletId: 'wallet_vcb',
    toWalletId: 'wallet_momo',
    note: 'Nạp ví MoMo chi tiêu ăn uống hằng ngày',
  });

  if (todayDay >= 2) {
    pushTx(currentMonthStart, 2, 19, 0, {
      type: 'expense',
      amount: 2_200_000,
      walletId: 'wallet_vcb',
      categoryId: 'cat_housing',
      note: 'Tiền phòng trọ tháng này',
      isFixedExpense: true,
      tags: ['#codinh'],
    });
  }

  if (todayDay >= 3) {
    pushTx(currentMonthStart, 3, 21, 10, {
      type: 'income',
      amount: 1_800_000,
      walletId: 'wallet_mb',
      categoryId: 'cat_parttime',
      note: 'Lương gia sư Toán + Tiếng Anh',
      tags: ['#giasu'],
    });
  }

  const currentMonthCatalog: Array<{
    day: number;
    hour: number;
    minute: number;
    amount: number;
    walletId: string;
    categoryId: string;
    note: string;
    tags?: string[];
  }> = [
    { day: 1, hour: 12, minute: 15, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Cơm tấm sườn bì chả căn tin' },
    { day: 1, hour: 15, minute: 40, amount: 25_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Hồng trà kem cheese Mixue', tags: ['#trasua'] },
    { day: 2, hour: 7, minute: 45, amount: 20_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Xôi xéo ruốc hành buổi sáng' },
    { day: 2, hour: 17, minute: 30, amount: 70_000, walletId: 'wallet_momo', categoryId: 'cat_transport', note: 'Đổ xăng RON 95 cây Petrolimex' },
    // Ngày 3 chỉ thu lương gia sư, 0đ chi tiêu -> tạo "Ngày 0đ"!
    { day: 4, hour: 12, minute: 10, amount: 45_000, walletId: 'wallet_momo', categoryId: 'cat_food', note: 'Phở bò tái lăn quán quen' },
    { day: 4, hour: 14, minute: 20, amount: 49_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Trà sen vàng Highlands chạy deadline', tags: ['#deadline'] },
    { day: 4, hour: 20, minute: 5, amount: 145_000, walletId: 'wallet_postpaid', categoryId: 'cat_shopping', note: 'Mua chuột không dây Logitech học code', tags: ['#vibecode'] },
    { day: 5, hour: 8, minute: 5, amount: 5_000, walletId: 'wallet_cash', categoryId: 'cat_transport', note: 'Vé gửi xe máy giảng đường A2' },
    { day: 5, hour: 11, minute: 50, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Bún chả Hà Nội suất sinh viên' },
    { day: 6, hour: 16, minute: 0, amount: 55_000, walletId: 'wallet_mb', categoryId: 'cat_study', note: 'In slide ôn tập Hệ điều hành' },
    // Ngày 7: Ngày 0đ
    { day: 8, hour: 12, minute: 30, amount: 40_000, walletId: 'wallet_momo', categoryId: 'cat_food', note: 'Cơm trộn Hàn Quốc cổng trường' },
    { day: 9, hour: 20, minute: 15, amount: 150_000, walletId: 'wallet_mb', categoryId: 'cat_entertainment', note: 'Đánh cầu lông thuê sân + nước uống CLB' },
    { day: 10, hour: 13, minute: 45, amount: 35_000, walletId: 'wallet_momo', categoryId: 'cat_drink', note: 'Matcha Latte đá xay' },
    // Ngày 11: Ngày 0đ
    { day: 12, hour: 12, minute: 0, amount: 35_000, walletId: 'wallet_cash', categoryId: 'cat_food', note: 'Cơm rang dưa bò' },
    { day: 13, hour: 18, minute: 30, amount: 70_000, walletId: 'wallet_momo', categoryId: 'cat_transport', note: 'Đổ xăng xe máy tuần mới' },
    { day: 14, hour: 19, minute: 45, amount: 185_000, walletId: 'wallet_mb', categoryId: 'cat_food', note: 'Ăn nướng vỉa hè cùng hội cùng phòng' },
    { day: 15, hour: 9, minute: 20, amount: 1_200_000, walletId: 'wallet_vcb', categoryId: 'cat_scholarship', note: 'Thưởng hỗ trợ nghiên cứu sinh viên CLB IT' },
  ];

  for (const item of currentMonthCatalog) {
    if (item.day <= todayDay) {
      const isIncome = item.categoryId === 'cat_scholarship';
      pushTx(currentMonthStart, item.day, item.hour, item.minute, {
        type: isIncome ? 'income' : 'expense',
        amount: item.amount,
        walletId: item.walletId,
        categoryId: item.categoryId,
        note: item.note,
        tags: item.tags,
      });
    }
  }

  // Đảm bảo luôn có giao dịch mang nhãn "Hôm nay" (ngay cả khi mở lúc 0h55 sáng như hiện tại!)
  const safeHour = Math.max(0, now.getHours() - 1);
  const safeMin = now.getHours() === 0 ? Math.max(1, now.getMinutes() - 10) : 15;
  pushTx(currentMonthStart, todayDay, safeHour, safeMin, {
    type: 'expense',
    amount: 32_000,
    walletId: 'wallet_momo',
    categoryId: 'cat_drink',
    note: 'Cà phê sữa đá thức khuya vibecode dự án iOS PWA',
    tags: ['#vibecode', '#demkhuya'],
  });

  // =========================================================================
  // 3. SỔ NỢ CHIA TIỀN NHÓM, HŨ TIẾT KIỆM & HÓA ĐƠN ĐỊNH KỲ
  // =========================================================================
  const demoDebts: DebtRecord[] = [
    {
      id: 'debt_1',
      personName: 'Minh K68 (Cùng nhóm Đồ án)',
      type: 'lent',
      amount: 65_000,
      paidAmount: 0,
      note: 'Ứng trước tiền bún đậu mắm tôm trưa thứ 4',
      walletId: 'wallet_mb',
      dueDate: addDays(now, 3).getTime(),
      status: 'unpaid',
      createdAt: now.getTime() - 86_400_000 * 2,
    },
    {
      id: 'debt_2',
      personName: 'Hương CLB Truyền thông',
      type: 'lent',
      amount: 150_000,
      paidAmount: 50_000,
      note: 'Chia tiền lẩu Dookki liên hoan CLB',
      walletId: 'wallet_mb',
      dueDate: addDays(now, 5).getTime(),
      status: 'partial',
      createdAt: now.getTime() - 86_400_000 * 6,
    },
    {
      id: 'debt_3',
      personName: 'Tuấn (Bạn cùng phòng trọ)',
      type: 'borrowed',
      amount: 95_000,
      paidAmount: 0,
      note: 'Chia tiền hóa đơn Wi-Fi FPT + nước uống bình 20L',
      walletId: 'wallet_vcb',
      dueDate: addDays(now, 2).getTime(),
      status: 'unpaid',
      createdAt: now.getTime() - 86_400_000,
    },
  ];

  const demoGoals: SavingsGoal[] = [
    {
      id: 'goal_ipad',
      name: 'Mua iPad Air học tập & ghi bài',
      targetAmount: 12_500_000,
      currentAmount: 7_850_000,
      deadline: addDays(now, 95).getTime(),
      icon: '📱',
      color: '#6366F1',
      createdAt: now.getTime() - 86_400_000 * 90,
    },
    {
      id: 'goal_dalat',
      name: 'Quỹ đi Đà Lạt cuối học kỳ',
      targetAmount: 3_000_000,
      currentAmount: 1_950_000,
      deadline: addDays(now, 45).getTime(),
      icon: '🌲',
      color: '#10B981',
      createdAt: now.getTime() - 86_400_000 * 45,
    },
    {
      id: 'goal_emergency',
      name: 'Quỹ dự phòng sửa xe & ốm đau',
      targetAmount: 2_000_000,
      currentAmount: 1_400_000,
      icon: '🛡️',
      color: '#F59E0B',
      createdAt: now.getTime() - 86_400_000 * 60,
    },
  ];

  const demoBills: RecurringBill[] = [
    {
      id: 'bill_rent',
      name: 'Tiền phòng trọ & rác',
      amount: 2_200_000,
      categoryId: 'cat_housing',
      walletId: 'wallet_vcb',
      dayOfMonth: 2,
      lastPaidMonth: todayDay >= 2 ? currentMonthKey : prevMonthKey,
      isActive: true,
    },
    {
      id: 'bill_4g',
      name: 'Gói 4G Viettel ST90N',
      amount: 90_000,
      categoryId: 'cat_telecom',
      walletId: 'wallet_momo',
      dayOfMonth: 7,
      lastPaidMonth: prevMonthKey,
      isActive: true,
    },
    {
      id: 'bill_electric',
      name: 'Tiền điện nước chia phòng',
      amount: 320_000,
      categoryId: 'cat_housing',
      walletId: 'wallet_vcb',
      dayOfMonth: 12,
      lastPaidMonth: prevMonthKey,
      isActive: true,
    },
    {
      id: 'bill_yt',
      name: 'YouTube Premium & iCloud 50GB',
      amount: 44_000,
      categoryId: 'cat_telecom',
      walletId: 'wallet_momo',
      dayOfMonth: 25,
      lastPaidMonth: prevMonthKey,
      isActive: true,
    },
  ];

  await db.transaction(
    'rw',
    [
      db.wallets,
      db.categories,
      db.transactions,
      db.debts,
      db.savingsGoals,
      db.recurringBills,
      db.settings,
    ],
    async () => {
      await Promise.all([
        db.transactions.clear(),
        db.debts.clear(),
        db.savingsGoals.clear(),
        db.recurringBills.clear(),
        db.wallets.clear(),
      ]);

      await db.categories.bulkPut(DEFAULT_CATEGORIES);
      await db.wallets.bulkPut(demoWallets);
      await db.transactions.bulkPut(transactions);
      await db.debts.bulkPut(demoDebts);
      await db.savingsGoals.bulkPut(demoGoals);
      await db.recurringBills.bulkPut(demoBills);

      const currentSettings =
        (await db.settings.get('default')) ?? DEFAULT_USER_SETTINGS;
      await db.settings.put({
        ...currentSettings,
        monthlyBudget: 5_500_000,
        isDemoDataLoaded: true,
      });

      await syncAllWalletBalances();
    }
  );

  return {
    transactionCount: transactions.length,
    walletCount: demoWallets.length,
  };
}

/**
 * Xóa toàn bộ dữ liệu mẫu để người dùng bắt đầu ghi chép thật từ con số 0
 */
export async function clearAllTransactionsAndReset(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.wallets,
      db.transactions,
      db.debts,
      db.savingsGoals,
      db.recurringBills,
      db.settings,
    ],
    async () => {
      await Promise.all([
        db.transactions.clear(),
        db.debts.clear(),
        db.savingsGoals.clear(),
        db.recurringBills.clear(),
      ]);

      const wallets = await db.wallets.toArray();
      await Promise.all(
        wallets.map((w) =>
          db.wallets.update(w.id, { initialBalance: 0, balance: 0 })
        )
      );

      const settings =
        (await db.settings.get('default')) ?? DEFAULT_USER_SETTINGS;
      await db.settings.put({
        ...settings,
        isDemoDataLoaded: false,
      });
    }
  );
}
