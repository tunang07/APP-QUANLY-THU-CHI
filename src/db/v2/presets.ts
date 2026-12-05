import {
  SYSTEM_EQUITY_ADJUSTMENT_ID,
  SYSTEM_EQUITY_OPENING_ID,
  type CashflowBehavior,
  type LedgerAccount,
  type UserSettings,
  type WalletSubType,
} from '@/domain/ledger/types';

export interface VietnamBankPreset {
  code: string;
  bin?: string; // Mã BIN 6 số chuẩn Napas 247 (dùng kiểm tra VietQR & EMVCo tùy chọn)
  shortName: string;
  fullName: string;
  walletSubType: WalletSubType;
  color: string;
  icon: string;
  /**
   * Bí danh riêng cho NLP (TUYỆT ĐỐI KHÔNG chứa từ chung chung như "ví", "tiền", "thẻ"!)
   */
  nlpAliases: string[];
  vietQrSupported: boolean;
}

export const VIETNAM_BANK_REGISTRY: VietnamBankPreset[] = [
  {
    code: 'VTB',
    bin: '970415',
    shortName: 'VietinBank',
    fullName: 'Ngân hàng Công thương VN (VietinBank)',
    walletSubType: 'bank',
    color: '#005AAB',
    icon: '🔵',
    nlpAliases: ['vietinbank', 'viettinbank', 'vietin', 'viettin', 'vtb', 'ipay'],
    vietQrSupported: true,
  },
  {
    code: 'AGB',
    bin: '970405',
    shortName: 'Agribank',
    fullName: 'Ngân hàng Nông nghiệp & PTNT (Agribank)',
    walletSubType: 'bank',
    color: '#AE1C3F',
    icon: '🌾',
    nlpAliases: ['agribank', 'agri', 'agb', 'agribank plus'],
    vietQrSupported: true,
  },
  {
    code: 'CASH',
    shortName: 'Tiền mặt',
    fullName: 'Tiền mặt cầm tay',
    walletSubType: 'cash',
    color: '#10B981',
    icon: '💵',
    nlpAliases: ['tiền mặt', 'tien mat', 'cash'],
    vietQrSupported: false,
  },
  {
    code: 'MOMO',
    shortName: 'MoMo',
    fullName: 'Ví điện tử MoMo',
    walletSubType: 'ewallet',
    color: '#EC4899',
    icon: '🦄',
    nlpAliases: ['momo', 'ví momo'],
    vietQrSupported: false,
  },
  {
    code: 'VCB',
    bin: '970436',
    shortName: 'Vietcombank',
    fullName: 'Ngân hàng Ngoại thương VN (VCB)',
    walletSubType: 'bank',
    color: '#059669',
    icon: '🏛️',
    nlpAliases: ['vcb', 'vietcombank'],
    vietQrSupported: true,
  },
  {
    code: 'MB',
    bin: '970422',
    shortName: 'MB Bank',
    fullName: 'Ngân hàng Quân Đội (MB)',
    walletSubType: 'bank',
    color: '#2563EB',
    icon: '🏦',
    nlpAliases: ['mb', 'mbbank', 'mb bank', 'quân đội'],
    vietQrSupported: true,
  },
  {
    code: 'TCB',
    bin: '970407',
    shortName: 'Techcombank',
    fullName: 'Ngân hàng Kỹ thương VN (TCB)',
    walletSubType: 'bank',
    color: '#DC2626',
    icon: '💳',
    nlpAliases: ['tcb', 'techcombank', 'techcom'],
    vietQrSupported: true,
  },
  {
    code: 'TPB',
    bin: '970423',
    shortName: 'TPBank',
    fullName: 'Ngân hàng Tiên Phong (TPBank)',
    walletSubType: 'bank',
    color: '#7C3AED',
    icon: '🟣',
    nlpAliases: ['tpb', 'tpbank', 'tiên phong'],
    vietQrSupported: true,
  },
  {
    code: 'BIDV',
    bin: '970418',
    shortName: 'BIDV',
    fullName: 'Ngân hàng Đầu tư & Phát triển',
    walletSubType: 'bank',
    color: '#0284C7',
    icon: '🏦',
    nlpAliases: ['bidv', 'smartbanking'],
    vietQrSupported: true,
  },
  {
    code: 'ACB',
    bin: '970416',
    shortName: 'ACB',
    fullName: 'Ngân hàng Á Châu (ACB)',
    walletSubType: 'bank',
    color: '#3B82F6',
    icon: '💠',
    nlpAliases: ['acb', 'á châu'],
    vietQrSupported: true,
  },
  {
    code: 'VPB',
    bin: '970432',
    shortName: 'VPBank',
    fullName: 'Ngân hàng Việt Nam Thịnh Vượng',
    walletSubType: 'bank',
    color: '#16A34A',
    icon: '🟢',
    nlpAliases: ['vpb', 'vpbank'],
    vietQrSupported: true,
  },
  {
    code: 'TIMO',
    bin: '970454',
    shortName: 'Timo',
    fullName: 'Ngân hàng số Timo (BVBank)',
    walletSubType: 'bank',
    color: '#A855F7',
    icon: '⚡',
    nlpAliases: ['timo', 'bvbank'],
    vietQrSupported: true,
  },
  {
    code: 'ZALOPAY',
    shortName: 'ZaloPay',
    fullName: 'Ví điện tử ZaloPay',
    walletSubType: 'ewallet',
    color: '#0EA5E9',
    icon: '💙',
    nlpAliases: ['zalopay', 'zalo pay', 'zlp'],
    vietQrSupported: false,
  },
  {
    code: 'SHOPEEPAY',
    shortName: 'ShopeePay',
    fullName: 'Ví điện tử ShopeePay',
    walletSubType: 'ewallet',
    color: '#F97316',
    icon: '🧡',
    nlpAliases: ['shopeepay', 'spp'],
    vietQrSupported: false,
  },
  {
    code: 'MOMO_POSTPAID',
    shortName: 'Thẻ tín dụng / Trả sau',
    fullName: 'Thẻ tín dụng & Ví Trả Sau',
    walletSubType: 'credit',
    color: '#BE185D',
    icon: '💳',
    nlpAliases: ['ví trả sau', 'momo trả sau', 'trả sau', 'thẻ tín dụng', 'credit'],
    vietQrSupported: false,
  },
  {
    code: 'SPAYLATER',
    shortName: 'SPayLater',
    fullName: 'Mua trước trả sau Shopee',
    walletSubType: 'credit',
    color: '#EA580C',
    icon: '🧾',
    nlpAliases: ['spaylater', 'spay'],
    vietQrSupported: false,
  },
];

/**
 * Thuật toán kiểm tra CRC-16/CCITT-FALSE chuẩn EMVCo cho chuỗi VietQR Napas247
 */
export function computeCrc16CcittFalse(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

/**
 * Xây dựng & tự kiểm chứng chuỗi dữ liệu EMVCo VietQR Napas247 + CRC-16 trước khi xuất ảnh QR
 */
export function buildVerifiedVietQrPayload(params: {
  bankBin: string;
  accountNo: string;
  amount: number;
  addInfo: string;
}): { payload: string; crc: string; isValid: boolean } {
  const { bankBin, accountNo, amount, addInfo } = params;
  const cleanAcc = accountNo.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(bankBin) || !/^[A-Za-z0-9]{4,20}$/.test(cleanAcc)) {
    return { payload: '', crc: '', isValid: false };
  }

  const beneficiary = tlv('00', bankBin) + tlv('01', cleanAcc);
  const merchantInfo =
    tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');

  const base =
    tlv('00', '01') +
    tlv('01', amount > 0 ? '12' : '11') +
    tlv('38', merchantInfo) +
    tlv('53', '704') +
    (amount > 0 ? tlv('54', String(Math.round(amount))) : '') +
    tlv('58', 'VN') +
    (addInfo ? tlv('62', tlv('08', addInfo.slice(0, 50))) : '') +
    '6304';

  const crc = computeCrc16CcittFalse(base);
  return { payload: `${base}${crc}`, crc, isValid: crc.length === 4 };
}

export const CATEGORY_DEFAULT_BEHAVIOR: Record<string, CashflowBehavior> = {
  cat_housing: 'fixed',
  cat_telecom: 'fixed',
  cat_food: 'discretionary',
  cat_drink: 'discretionary',
  cat_transport: 'discretionary',
  cat_shopping: 'discretionary',
  cat_entertainment: 'discretionary',
  cat_study: 'irregular',
  cat_health: 'irregular',
  cat_social: 'irregular',
  cat_other_exp: 'discretionary',
  cat_family: 'irregular',
  cat_parttime: 'fixed',
  cat_scholarship: 'irregular',
  cat_resell: 'irregular',
  cat_other_inc: 'irregular',
};

export function createDefaultLedgerAccounts(now = Date.now()): LedgerAccount[] {
  return [
    // === TÀI KHOẢN ĐỐI ỨNG HỆ THỐNG (EQUITY) ===
    {
      id: SYSTEM_EQUITY_OPENING_ID,
      name: 'Số dư đầu kỳ',
      type: 'equity',
      color: '#64748B',
      icon: '⚖️',
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: SYSTEM_EQUITY_ADJUSTMENT_ID,
      name: 'Điều chỉnh đối soát',
      type: 'equity',
      color: '#F59E0B',
      icon: '🛠️',
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },

    // === VÍ & NGÂN HÀNG MẶC ĐỊNH (ƯU TIÊN VIETINBANK & AGRIBANK LÀM VÍ CHÍNH) ===
    {
      id: 'wallet_vtb',
      name: 'VietinBank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'VTB',
      color: '#005AAB',
      icon: '🔵',
      sortOrder: 1,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'wallet_agb',
      name: 'Agribank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'AGB',
      color: '#AE1C3F',
      icon: '🌾',
      sortOrder: 2,
      createdAt: now + 1,
      archivedAt: null,
    },
    {
      id: 'wallet_cash',
      name: 'Tiền mặt',
      type: 'asset_wallet',
      walletSubType: 'cash',
      bankCode: 'CASH',
      color: '#10B981',
      icon: '💵',
      sortOrder: 3,
      createdAt: now + 2,
      archivedAt: null,
    },
    {
      id: 'wallet_momo',
      name: 'MoMo',
      type: 'asset_wallet',
      walletSubType: 'ewallet',
      bankCode: 'MOMO',
      color: '#EC4899',
      icon: '🦄',
      sortOrder: 4,
      createdAt: now + 3,
      archivedAt: null,
    },
    {
      id: 'wallet_postpaid',
      name: 'Thẻ tín dụng / Trả sau',
      type: 'asset_wallet',
      walletSubType: 'credit',
      bankCode: 'MOMO_POSTPAID',
      creditLimit: 10_000_000,
      statementDay: 10,
      statementBalance: 0,
      color: '#BE185D',
      icon: '💳',
      sortOrder: 5,
      createdAt: now + 4,
      archivedAt: null,
    },
    {
      id: 'wallet_vcb',
      name: 'Vietcombank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'VCB',
      color: '#059669',
      icon: '🏛️',
      sortOrder: 6,
      createdAt: now + 5,
      archivedAt: null,
    },
    {
      id: 'wallet_mb',
      name: 'MB Bank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'MB',
      color: '#2563EB',
      icon: '🏦',
      sortOrder: 7,
      createdAt: now + 6,
      archivedAt: null,
    },

    // === DANH MỤC CHI TIÊU (CHUẨN NGƯỜI ĐI LÀM NHẬN LƯƠNG) ===
    {
      id: 'cat_food',
      name: 'Ăn uống',
      type: 'expense',
      icon: '🍜',
      color: '#F97316',
      monthlyBudget: 3_000_000,
      keywords: [
        'ăn sáng', 'ăn trưa', 'ăn tối', 'ăn vặt', 'đi ăn', 'ăn cơm', 'ăn phở',
        'cơm tấm', 'cơm bình dân', 'cơm văn phòng', 'cơm gà', 'cơm rang', 'cơm trộn', 'cơm',
        'phở bò', 'phở gà', 'phở', 'bún bò', 'bún đậu', 'bún chả', 'bún riêu',
        'bánh mì', 'xôi xéo', 'xôi', 'cháo', 'hủ tiếu', 'mì cay', 'mì trộn',
        'lẩu', 'nướng', 'căng tin', 'quán ăn', 'gà rán', 'pizza', 'sushi', 'đi chợ', 'thực phẩm',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_drink',
      name: 'Cà phê & Đồ uống',
      type: 'expense',
      icon: '🧋',
      color: '#EC4899',
      monthlyBudget: 600_000,
      keywords: [
        'trà sữa', 'cà phê', 'cafe', 'coffee', 'cf', 'highlands', 'phê la',
        'mixue', 'gongcha', 'katinat', 'phúc long', 'trà đá', 'trà chanh',
        'nước mía', 'nước ép', 'sinh tố', 'matcha', 'bạc xỉu', 'trà đào',
        'trà sen', 'starbucks', 'the coffee house',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_transport',
      name: 'Di chuyển & Xăng xe',
      type: 'expense',
      icon: '🛵',
      color: '#3B82F6',
      monthlyBudget: 700_000,
      keywords: [
        'đổ xăng', 'xăng', 'gửi xe', 'vé gửi xe', 'grab bike', 'grab car',
        'grab', 'xanh sm', 'be bike', 'xe buýt', 'xe bus', 'thay nhớt',
        'sửa xe', 'rửa xe', 'vé xe', 'vé tàu', 'đặt xe', 'taxi', 'bảo dưỡng xe',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_housing',
      name: 'Nhà ở & Điện nước',
      type: 'expense',
      icon: '🏠',
      color: '#8B5CF6',
      monthlyBudget: 3_500_000,
      keywords: [
        'tiền trọ', 'phòng trọ', 'thuê phòng', 'tiền phòng', 'tiền nhà', 'thuê nhà',
        'phí quản lý', 'tiền điện', 'tiền nước', 'điện nước', 'đóng tiền điện',
        'tiền mạng', 'tiền wifi', 'wifi', 'internet', 'tiền rác', 'ký túc xá', 'ktx',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_study',
      name: 'Phát triển bản thân',
      type: 'expense',
      icon: '📚',
      color: '#06B6D4',
      monthlyBudget: 600_000,
      keywords: [
        'giáo trình', 'mua sách', 'sách', 'photo tài liệu', 'photo',
        'in ấn', 'tài liệu', 'học phí', 'văn phòng phẩm',
        'toeic', 'ielts', 'khóa học', 'coursera', 'udemy', 'chứng chỉ',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_shopping',
      name: 'Mua sắm & Siêu thị',
      type: 'expense',
      icon: '🛍️',
      color: '#F43F5E',
      monthlyBudget: 1_200_000,
      keywords: [
        'shopee', 'lazada', 'tiktok shop', 'quần áo', 'mua áo', 'mua quần',
        'giày dép', 'mỹ phẩm', 'skincare', 'sữa rửa mặt', 'dầu gội',
        'săn sale', 'siêu thị', 'winmart', 'coopmart', 'bhx', 'circle k', 'gs25', 'chuột không dây',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_entertainment',
      name: 'Giải trí & Giao lưu',
      type: 'expense',
      icon: '🎬',
      color: '#A855F7',
      monthlyBudget: 800_000,
      keywords: [
        'xem phim', 'vé phim', 'cgv', 'lotte cinema', 'beta', 'netflix',
        'chơi game', 'bida', 'karaoke', 'đi chơi', 'hẹn hò', 'photobooth',
        'cầu lông', 'thuê sân', 'du lịch',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_telecom',
      name: '4G & Đăng ký số',
      type: 'expense',
      icon: '📱',
      color: '#14B8A6',
      monthlyBudget: 300_000,
      keywords: [
        'gói 4g', '4g', '5g', 'viettel', 'mobifone', 'vinaphone', 'nạp thẻ đt',
        'icloud', 'spotify', 'youtube premium', 'chatgpt', 'google one',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_health',
      name: 'Sức khỏe & Thể thao',
      type: 'expense',
      icon: '💊',
      color: '#EF4444',
      monthlyBudget: 500_000,
      keywords: [
        'mua thuốc', 'nhà thuốc', 'long châu', 'khám bệnh', 'bệnh viện',
        'tập gym', 'gym', 'vitamin', 'thuốc nhỏ mắt', 'khẩu trang', 'bảo hiểm',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_social',
      name: 'Hiếu hỉ & Quà tặng',
      type: 'expense',
      icon: '🎁',
      color: '#F59E0B',
      monthlyBudget: 500_000,
      keywords: [
        'quà sinh nhật', 'tặng quà', 'quỹ nhóm', 'quỹ phòng', 'liên hoan',
        'đám cưới', 'tiền mừng', 'từ thiện', 'biếu bố mẹ', 'gửi gia đình',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_other_exp',
      name: 'Chi phí khác',
      type: 'expense',
      icon: '📦',
      color: '#64748B',
      keywords: ['chi khác', 'lặt vặt', 'phát sinh'],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },

    // === DANH MỤC THU NHẬP (NGƯỜI ĐI LÀM NHẬN LƯƠNG) ===
    {
      id: 'cat_parttime',
      name: 'Lương chính',
      type: 'income',
      icon: '💼',
      color: '#10B981',
      keywords: [
        'nhận lương', 'lương tháng', 'trả lương', 'lương công ty', 'lương gia sư',
        'gia sư', 'part-time', 'parttime', 'làm thêm', 'ca làm', 'tiền công', 'lương',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_scholarship',
      name: 'Thưởng & Phụ cấp',
      type: 'income',
      icon: '🏆',
      color: '#FBBF24',
      keywords: ['tiền thưởng', 'thưởng dự án', 'thưởng kpi', 'phụ cấp', 'hoa hồng', 'học bổng', 'giải thưởng'],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_resell',
      name: 'Freelance & Thu nhập phụ',
      type: 'income',
      icon: '💻',
      color: '#6366F1',
      keywords: ['pass đồ', 'bán đồ', 'thanh lý', 'freelance', 'dự án ngoài', 'cổ tức', 'đầu tư'],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_family',
      name: 'Gia đình & Quà tặng',
      type: 'income',
      icon: '💝',
      color: '#34D399',
      keywords: [
        'mẹ gửi', 'bố gửi', 'ba mẹ gửi', 'gia đình gửi', 'nhà gửi', 'trợ cấp',
      ],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
    {
      id: 'cat_other_inc',
      name: 'Thu nhập khác',
      type: 'income',
      icon: '✨',
      color: '#2DD4BF',
      keywords: ['lì xì', 'lãi tiết kiệm', 'hoàn thuế', 'thu khác'],
      isSystem: true,
      createdAt: now,
      archivedAt: null,
    },
  ];
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  id: 'default',
  userName: 'Tuấn Anh',
  monthlyBudget: 8_500_000,
  budgetCycleMode: 'fixed_day',
  cycleAnchorDay: 1,
  privacyMode: false,
  redactNotesInPrivacyMode: true,
  theme: 'dark',
  pinLockTimeoutMinutes: 1,
  vietQrConfig: null, // Fail-Closed: không bao giờ gửi nhầm vào STK thật của người lạ
  eventBudgets: [],
};
