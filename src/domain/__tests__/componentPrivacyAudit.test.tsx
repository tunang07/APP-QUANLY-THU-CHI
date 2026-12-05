import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SwipeableLedgerRow } from '@/components/shared/SwipeableLedgerRow';
import { demoDb, prodDb } from '@/db/v2/database';
import {
  buildExpenseEntry,
  buildPaydayAllocationEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import type { LedgerAccount } from '@/domain/ledger/types';
import { BehavioralPatternCard } from '@/features/analytics/BehavioralPatternCard';
import { CategoryDonutCard } from '@/features/analytics/CategoryDonutCard';
import { SpendingHeatmapCard } from '@/features/analytics/SpendingHeatmapCard';
import { AppLockGuard } from '@/features/security/AppLockGuard';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

// Mock ResizeObserver cho Recharts ResponsiveContainer trong jsdom
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverMock;

describe('Tầng 3 — Component Privacy DOM Audit, Envelope Route Guard & AppLockGuard State Preservation', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await prodDb.delete();
    await demoDb.delete();
    await useLedgerStore.getState().hydrate('prod');
    useUIStore.getState().resetEphemeralState();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('Envelope Edit Routing Guard: chạm sửa Nạp/Rút Hũ mở AuditDetailSheet (reason=envelope_transfer), Payday mở PaydayWizard', async () => {
    const ts = new Date('2026-12-05T10:00:00+07:00').getTime();
    const envAcc: LedgerAccount = {
      id: 'env_du_phong',
      name: 'Quỹ dự phòng',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vtb',
      targetAmount: 20_000_000,
      color: '#6366F1',
      icon: '🛡️',
      createdAt: ts,
      archivedAt: null,
    };
    await useLedgerStore.getState().saveAccount(envAcc);
    const accountMap = new Map(
      useLedgerStore.getState().accounts.map((a) => [a.id, a])
    );

    const envWithdraw = buildTransferEntry({
      amount: 1_500_000,
      fromAccountId: 'env_du_phong',
      toAccountId: 'wallet_vtb',
      isEnvelopeTransfer: true,
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Rút quỹ dự phòng',
    });

    // Chạm sửa Hũ -> mở Audit Detail (TUYỆT ĐỐI KHÔNG mở QuickAddSheet!)
    useUIStore.getState().openEditEntry(envWithdraw, accountMap);
    expect(useUIStore.getState().quickAddOpen).toBe(false);
    expect(useUIStore.getState().inspectingAuditEntry?.id).toBe(envWithdraw.id);
    expect(useUIStore.getState().inspectingAuditReason).toBe('envelope_transfer');

    // Chạm sửa Phân bổ lương -> mở thẳng PaydayAllocationSheet ở chế độ sửa!
    const payday = buildPaydayAllocationEntry({
      totalSalary: 20_000_000,
      incomeCategoryAccountId: 'cat_parttime',
      primaryWalletAccountId: 'wallet_vtb',
      allocations: [{ targetAccountId: 'wallet_agb', amount: 5_000_000 }],
      occurredAt: ts + 1000,
      budgetCycle: '2026-12',
      note: 'Lương T12',
    });
    useUIStore.getState().openEditEntry(payday, accountMap);
    expect(useUIStore.getState().quickAddOpen).toBe(false);
    expect(useUIStore.getState().paydayWizardOpen).toBe(true);
    expect(useUIStore.getState().editingPaydayEntry?.id).toBe(payday.id);
  });

  it('AppLockGuard (P0-03): KHÔNG unmount {children} qua visibilitychange hidden -> visible, giữ nguyên 100% giá trị ô input đang gõ dở', async () => {
    await useLedgerStore.getState().updateDeviceConfig({
      privacyMode: true,
      pinHash: 'dummy_pin_hash',
      pinLockTimeoutMinutes: 5,
    });
    useUIStore.getState().setAppUnlocked(true);

    const { getByPlaceholderText, queryByLabelText } = render(
      <AppLockGuard>
        <input placeholder="Nhập ghi chú dở" defaultValue="" />
      </AppLockGuard>
    );

    const inputEl = getByPlaceholderText('Nhập ghi chú dở') as HTMLInputElement;
    fireEvent.change(inputEl, { target: { value: 'Cơm trưa 55k agribank' } });
    expect(inputEl.value).toBe('Cơm trưa 55k agribank');

    // Mô phỏng người dùng chuyển sang app khác trên iPhone (visibilityState = 'hidden')
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // Màn chắn mờ bật lên phủ overlay, NHƯNG input vẫn nằm nguyên trong DOM với giá trị chưa mất!
    expect(queryByLabelText('Màn chắn bảo mật')).not.toBeNull();
    expect(inputEl.isConnected).toBe(true);
    expect(inputEl.value).toBe('Cơm trưa 55k agribank');

    // Quay lại ứng dụng (< 5 phút) -> tắt màn mờ, form giữ nguyên 100%!
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(queryByLabelText('Màn chắn bảo mật')).toBeNull();
    expect(inputEl.value).toBe('Cơm trưa 55k agribank');
  });

  it('Privacy DOM Scanner: khi bật privacyMode=true, toàn bộ UI Components & Notes không rò rỉ bất kỳ số tiền VND hay từ ngữ lệch persona nào', async () => {
    await useLedgerStore.getState().updateDeviceConfig({
      privacyMode: true,
      redactNotesInPrivacyMode: true,
    });

    const accounts = useLedgerStore.getState().accounts;
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const ts = new Date('2026-12-05T12:15:00+07:00').getTime();

    const sensitiveEntry = buildExpenseEntry({
      amount: 500_000,
      walletAccountId: 'wallet_vtb',
      categoryAccountId: 'cat_food',
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Chuyển khoản 500.000đ tiệc nhóm và hoàn 250.000vnđ + 22 củ thưởng',
    });

    const { container } = render(
      <div>
        <MoneyDisplay amount={18_500_000} animate={false} />
        <SwipeableLedgerRow
          entry={sensitiveEntry}
          accountMap={accountMap}
          onEdit={() => {}}
          onDelete={() => {}}
        />
        <BehavioralPatternCard
          weekdays={[
            {
              dayIndex: 1,
              label: 'T2',
              totalAmount: 450_000,
              occurrencesInCycle: 2,
              averageAmount: 225_000,
              medianAmount: 225_000,
              txCount: 2,
            },
          ]}
          peakDay={{
            dayIndex: 1,
            label: 'T2',
            totalAmount: 450_000,
            occurrencesInCycle: 2,
            averageAmount: 225_000,
            medianAmount: 225_000,
            txCount: 2,
          }}
          timeOfDay={[
            { slot: 'Trưa', rangeLabel: '11-14h', amount: 380_000, count: 4 },
          ]}
          smallTxCount={5}
          smallTxTotal={175_000}
        />
        <CategoryDonutCard
          slices={[
            {
              categoryId: 'cat_food',
              name: 'Ăn uống',
              icon: '🍜',
              color: '#10B981',
              amount: 1_250_000,
              prevAmount: 1_000_000,
              sharePct: 100,
              changePct: 25,
              txCount: 1,
              monthlyBudget: 3_000_000,
              budgetUsedPct: 42,
              isFixedDominant: false,
            },
          ]}
          totalExpense={1_250_000}
          cycleEntries={[sensitiveEntry]}
          accountMap={accountMap}
          timeProgressRatio={0.4}
        />
        <SpendingHeatmapCard
          leadingEmptyCells={0}
          cells={[
            {
              dayIndex: 1,
              dateMs: new Date('2026-12-05T00:00:00+07:00').getTime(),
              dayOfMonth: 5,
              amount: 500_000,
              txCount: 1,
              isFuture: false,
              isBeforeEpoch: false,
              isZeroSpend: false,
              intensity: 3,
            },
          ]}
          cycleEntries={[sensitiveEntry]}
          accountMap={accountMap}
          excludeFixed={false}
        />
      </div>
    );

    const domText = container.textContent ?? '';
    expect(domText).toContain('••••');
    expect(domText).not.toContain('18.500.000');
    expect(domText).not.toContain('500.000');
    expect(domText).not.toContain('250.000');
    expect(domText).not.toContain('22 củ');
    expect(domText).not.toContain('175.000');
    expect(domText).not.toContain('1.250.000');
    expect(domText).not.toContain('3.000.000');
    expect(domText).not.toMatch(/bát phở/i);
  });
});
