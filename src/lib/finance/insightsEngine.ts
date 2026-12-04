import type {
  RecurringBill,
  Transaction,
  Wallet,
} from '@/db/schema';
import { formatVND, toPhoBowls } from './formatVND';

export interface SmartInsight {
  id: string;
  emoji: string;
  title: string;
  description: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo';
}

/**
 * Engine phân tích dữ liệu cục bộ (100% Offline Pure Function)
 * Sinh các thẻ cảnh báo sát sườn với thói quen chi tiêu sinh viên Việt Nam.
 */
export function generateSmartLocalInsights(params: {
  monthTransactions: Transaction[];
  sixMonthTransactions: Transaction[];
  recurringBills: RecurringBill[];
  wallets: Wallet[];
  zeroSpendDays: number;
  monthKey: string;
  privacyMode: boolean;
  now?: Date;
}): SmartInsight[] {
  const {
    monthTransactions,
    sixMonthTransactions,
    recurringBills,
    wallets,
    zeroSpendDays,
    monthKey,
    privacyMode,
    now = new Date(),
  } = params;

  const insights: SmartInsight[] = [];
  const nowMs = now.getTime();
  const dayMs = 86_400_000;

  // 1. Hóa đơn định kỳ sắp đến hạn (trong vòng 5 ngày tới hoặc quá hạn)
  const todayDay = now.getDate();
  for (const bill of recurringBills) {
    if (!bill.isActive || bill.lastPaidMonth === monthKey) continue;
    const diffDays = bill.dayOfMonth - todayDay;
    if (diffDays >= -3 && diffDays <= 5) {
      const amtText = privacyMode ? '•••.•••đ' : formatVND(bill.amount);
      insights.push({
        id: `bill_${bill.id}`,
        emoji: '⏰',
        title:
          diffDays < 0
            ? `Quá hạn ${Math.abs(diffDays)} ngày: ${bill.name}`
            : diffDays === 0
              ? `Hôm nay đóng: ${bill.name}`
              : `Còn ${diffDays} ngày tới hạn ${bill.name}`,
        description: `Khoản cố định ${amtText} chưa thanh toán tháng này.`,
        tone: diffDays <= 1 ? 'rose' : 'amber',
      });
      break;
    }
  }

  // 2. Tốc độ đốt tiền 7 ngày qua so với 7 ngày liền trước
  const last7Start = nowMs - 7 * dayMs;
  const prev7Start = nowMs - 14 * dayMs;
  let last7Spend = 0;
  let prev7Spend = 0;

  for (const tx of sixMonthTransactions) {
    if (tx.type !== 'expense' || tx.isBalanceAdjustment || tx.isDebtSettlement) {
      continue;
    }
    if (tx.date >= last7Start && tx.date <= nowMs) {
      last7Spend += tx.amount;
    } else if (tx.date >= prev7Start && tx.date < last7Start) {
      prev7Spend += tx.amount;
    }
  }

  if (prev7Spend > 0 && last7Spend > 0) {
    const pctDiff = Math.round(((last7Spend - prev7Spend) / prev7Spend) * 100);
    if (pctDiff >= 15) {
      insights.push({
        id: 'velocity_up',
        emoji: '🔥',
        title: `Tốc độ tiêu nhanh hơn ${pctDiff}%`,
        description: `7 ngày qua bạn chi nhiều hơn tuần trước. Hãm phanh nhẹ cuối tuần nhé!`,
        tone: 'rose',
      });
    } else if (pctDiff <= -12) {
      insights.push({
        id: 'velocity_down',
        emoji: '🛡️',
        title: `Tiết kiệm hơn ${Math.abs(pctDiff)}% tuần trước`,
        description: `Nhịp chi tiêu 7 ngày gần nhất đang rất kỷ luật và an toàn.`,
        tone: 'emerald',
      });
    }
  }

  // 3. Quy đổi Trà sữa & Cà phê sang số bát phở
  const drinkTotal = monthTransactions
    .filter((tx) => tx.type === 'expense' && tx.categoryId === 'cat_drink')
    .reduce((acc, tx) => acc + tx.amount, 0);

  if (drinkTotal >= 70_000) {
    const bowls = toPhoBowls(drinkTotal, 35_000);
    const amtText = privacyMode ? '•••.•••đ' : formatVND(drinkTotal);
    insights.push({
      id: 'boba_pho',
      emoji: '🧋',
      title: `Trà sữa & Cafe: ${amtText}`,
      description: `Tương đương khoảng ${bowls} bát phở sinh viên trong tháng này.`,
      tone: drinkTotal > 350_000 ? 'amber' : 'indigo',
    });
  }

  // 4. Kỷ lục "Ngày 0 đồng"
  if (zeroSpendDays >= 2) {
    insights.push({
      id: 'zero_days',
      emoji: '✨',
      title: `Đã đạt ${zeroSpendDays} ngày "0 đồng"`,
      description: `Mỗi ngày không tiêu vặt giúp hạn mức những ngày còn lại dư dả hơn hẳn!`,
      tone: 'emerald',
    });
  }

  // 5. Nhắc dư nợ Ví trả sau / Thẻ tín dụng
  const indebtedCredit = wallets.find(
    (w) => w.type === 'credit' && w.balance < 0
  );
  if (indebtedCredit) {
    const debtVal = privacyMode
      ? '•••.•••đ'
      : formatVND(Math.abs(indebtedCredit.balance));
    insights.push({
      id: `credit_${indebtedCredit.id}`,
      emoji: '💳',
      title: `Dư nợ ${indebtedCredit.name}: ${debtVal}`,
      description: `Nhớ tất toán trước ngày ${indebtedCredit.statementDay ?? 10} hằng tháng để 0đ phí phạt.`,
      tone: 'amber',
    });
  }

  return insights;
}
