import { useEffect, useMemo, useState } from 'react';
import {
  ArrowsLeftRight,
  Backspace,
  CalendarBlank,
  Check,
  ClipboardText,
  Lightning,
  MagicWand,
  Plus,
  Scissors,
  Sparkle,
  Trash,
  X,
} from '@phosphor-icons/react';
import { format, subDays } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { CATEGORY_DEFAULT_BEHAVIOR } from '@/db/v2/presets';
import {
  resolveCycleKeyForDate,
  shiftCycleKey,
} from '@/domain/finance/budgetCycle';
import {
  buildExpenseEntry,
  buildIncomeEntry,
  buildMultiCategoryExpenseEntry,
  buildRefundEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import type {
  CashflowBehavior,
  EntryKind,
  QuickAddEntryKind,
  QuickTemplate,
} from '@/domain/ledger/types';
import {
  extractSignedShortcutText,
  parseVietnameseBankNotification,
} from '@/domain/nlp/bankSmsParser';
import {
  parseVietnameseLedgerInput,
  type ProvenanceField,
} from '@/domain/nlp/vietnameseNlp';
import { useHaptics } from '@/hooks/useHaptics';
import { useMoney } from '@/hooks/useMoney';
import { evaluateVndExpression } from '@/lib/finance/calculator';
import { getTenantStorageKey, useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

type FormEntryKind = QuickAddEntryKind;

interface SplitCategoryRow {
  id: string;
  categoryAccountId: string;
  amountStr: string;
}

const QUICK_AMOUNT_PRESETS = [35_000, 45_000, 75_000, 100_000, 200_000, 500_000];

const NLP_SAMPLES = [
  'ăn trưa 45k agri',
  'đóng tiền điện 800k agribank',
  'nhận lương 15tr vietinbank',
  'chuyển 3tr từ vietin sang agri',
];

export function QuickAddSheet() {
  const portalContainer = usePortalContainer();
  const {
    quickAddOpen,
    quickAddPrefill,
    editingEntry,
    selectedCycle,
    closeQuickAdd,
  } = useUIStore();

  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const nlpMemory = useLedgerStore((s) => s.nlpMemory);
  const quickTemplates = useLedgerStore((s) => s.quickTemplates);
  const settings = useLedgerStore((s) => s.settings);
  const addEntry = useLedgerStore((s) => s.addEntry);
  const updateEntry = useLedgerStore((s) => s.updateEntry);
  const saveQuickTemplate = useLedgerStore((s) => s.saveQuickTemplate);

  const draftStorageKey = getTenantStorageKey(tenant, 'quick_add_draft');

  const { triggerLight, triggerSuccess } = useHaptics();
  const { formatMoney } = useMoney();

  const activeWallets = useMemo(
    () =>
      accounts.filter((a) => a.type === 'asset_wallet' && a.archivedAt === null),
    [accounts]
  );
  const activeCategories = useMemo(
    () =>
      accounts.filter(
        (a) =>
          (a.type === 'expense' || a.type === 'income') && a.archivedAt === null
      ),
    [accounts]
  );

  // Tầng 5 — Field Provenance Lock (source: 'user' không bao giờ bị NLP ghi đè — trị P1-15!)
  const [nlpText, setNlpText] = useState('');
  const [kindField, setKindField] = useState<ProvenanceField<FormEntryKind>>({
    value: 'expense',
    source: 'default',
  });
  const [behaviorField, setBehaviorField] = useState<
    ProvenanceField<CashflowBehavior>
  >({
    value: 'discretionary',
    source: 'default',
  });
  const [exprField, setExprField] = useState<ProvenanceField<string>>({
    value: '',
    source: 'default',
  });
  // Cờ isPristineLoadedValue: khi mở màn Sửa giao dịch 500đ KHÔNG tự nhân x1000 (trị P1-5!)
  const [isPristineLoaded, setIsPristineLoaded] = useState(false);

  const [categoryField, setCategoryField] = useState<ProvenanceField<string>>({
    value: 'cat_food',
    source: 'default',
  });
  const [walletField, setWalletField] = useState<ProvenanceField<string>>({
    value: 'wallet_vtb',
    source: 'default',
  });
  const [toWalletField, setToWalletField] = useState<ProvenanceField<string>>({
    value: 'wallet_agb',
    source: 'default',
  });
  const [noteField, setNoteField] = useState<ProvenanceField<string>>({
    value: '',
    source: 'default',
  });
  const [tagsText, setTagsText] = useState('');
  const [occurredAt, setOccurredAt] = useState<number>(() => Date.now());
  const [budgetCycle, setBudgetCycle] = useState<string>(selectedCycle);
  const [showNumpad, setShowNumpad] = useState(true);
  const [splitMode, setSplitMode] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitCategoryRow[]>([
    { id: 'sp-1', categoryAccountId: 'cat_food', amountStr: '' },
    { id: 'sp-2', categoryAccountId: 'cat_shopping', amountStr: '' },
  ]);

  const calcResult = useMemo(
    () => evaluateVndExpression(exprField.value, !isPristineLoaded),
    [exprField.value, isPristineLoaded]
  );

  const nlpPreview = useMemo(() => {
    if (!nlpText.trim()) return null;
    // Ưu tiên kiểm tra xem người dùng có dán thông báo biến động số dư ngân hàng không (0ms Regex!)
    const bankSms = parseVietnameseBankNotification(nlpText, accounts);
    if (bankSms) {
      return {
        kind: bankSms.kind,
        behavior:
          (bankSms.categoryAccountId
            ? CATEGORY_DEFAULT_BEHAVIOR[bankSms.categoryAccountId]
            : undefined) ?? ('discretionary' as CashflowBehavior),
        amount: bankSms.amount,
        categoryAccountId: bankSms.categoryAccountId,
        walletAccountId: bankSms.walletAccountId,
        toWalletAccountId: undefined,
        note: bankSms.note,
        tags: [] as string[],
        occurredAt: Date.now(),
        matchedByMemory: false,
        bankSmsLabel: bankSms.bankLabel,
      };
    }

    return {
      ...parseVietnameseLedgerInput({
        rawInput: nlpText,
        accounts,
        memory: nlpMemory,
      }),
      bankSmsLabel: undefined as string | undefined,
    };
  }, [nlpText, accounts, nlpMemory]);

  // Nạp trạng thái khi mở Sheet (Edit / Prefill / Draft phục hồi)
  useEffect(() => {
    if (!quickAddOpen) return;

    if (editingEntry) {
      // Lớp phòng thủ 1: editingEntry đã được ép kiểu QuickAddLedgerEntry tại Compile-time!
      const mappedKind: FormEntryKind = editingEntry.kind;

      const wPostings = editingEntry.postings.filter((p) => {
        const t = accounts.find((a) => a.id === p.accountId)?.type;
        return t === 'asset_wallet' || t === 'asset_envelope';
      });
      const catPostings = editingEntry.postings.filter((p) => {
        const t = accounts.find((a) => a.id === p.accountId)?.type;
        return t === 'expense' || t === 'income';
      });
      const maxAmt = Math.max(
        ...editingEntry.postings.map((p) => Math.abs(p.amount))
      );

      setNlpText('');
      setKindField({ value: mappedKind, source: 'user' });
      setBehaviorField({
        value: editingEntry.behavior ?? 'discretionary',
        source: 'user',
      });
      setExprField({ value: String(maxAmt), source: 'user' });
      setIsPristineLoaded(true); // Khóa tự nhân x1000 khi sửa giao dịch cũ!
      if (mappedKind === 'expense' && catPostings.length >= 2) {
        setSplitMode(true);
        setSplitRows(
          catPostings.map((cp, idx) => ({
            id: `sp-edit-${idx}`,
            categoryAccountId: cp.accountId,
            amountStr: String(Math.abs(cp.amount)),
          }))
        );
        setCategoryField({ value: catPostings[0].accountId, source: 'user' });
      } else {
        setSplitMode(false);
        if (catPostings[0]) {
          setCategoryField({ value: catPostings[0].accountId, source: 'user' });
        }
      }
      const fromP = wPostings.find((p) => p.amount < 0) ?? wPostings[0];
      const toP = wPostings.find((p) => p.amount > 0);
      if (fromP) setWalletField({ value: fromP.accountId, source: 'user' });
      if (toP && toP.accountId !== fromP?.accountId) {
        setToWalletField({ value: toP.accountId, source: 'user' });
      }
      setNoteField({ value: editingEntry.note, source: 'user' });
      setTagsText((editingEntry.tags ?? []).join(' '));
      setOccurredAt(editingEntry.occurredAt);
      setBudgetCycle(editingEntry.budgetCycle);
      setShowNumpad(true);
      return;
    }

    setIsPristineLoaded(false);
    setSplitMode(false);
    setSplitRows([
      { id: 'sp-1', categoryAccountId: 'cat_food', amountStr: '' },
      { id: 'sp-2', categoryAccountId: 'cat_shopping', amountStr: '' },
    ]);
    const nowTs = Date.now();
    setOccurredAt(nowTs);
    setBudgetCycle(resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay));
    setShowNumpad(true);

    if (quickAddPrefill) {
      setNlpText(quickAddPrefill.text ?? '');
      const k: FormEntryKind =
        quickAddPrefill.kind === 'income' ||
        quickAddPrefill.kind === 'refund' ||
        quickAddPrefill.kind === 'transfer'
          ? quickAddPrefill.kind
          : 'expense';
      setKindField({ value: k, source: quickAddPrefill.kind ? 'user' : 'default' });
      setBehaviorField({ value: 'discretionary', source: 'default' });
      setExprField({
        value: quickAddPrefill.amount ? String(quickAddPrefill.amount) : '',
        source: quickAddPrefill.amount ? 'user' : 'default',
      });
      if (quickAddPrefill.categoryAccountId) {
        setCategoryField({
          value: quickAddPrefill.categoryAccountId,
          source: 'user',
        });
      }
      if (quickAddPrefill.walletAccountId) {
        setWalletField({ value: quickAddPrefill.walletAccountId, source: 'user' });
      }
      if (quickAddPrefill.toWalletAccountId) {
        setToWalletField({
          value: quickAddPrefill.toWalletAccountId,
          source: 'user',
        });
      }
      setNoteField({
        value: quickAddPrefill.note ?? '',
        source: quickAddPrefill.note ? 'user' : 'default',
      });
      setTagsText('');
      return;
    }

    // Phục hồi bản nháp form nếu lỡ tải lại trang (debounce 300ms)
    try {
      const savedDraft = sessionStorage.getItem(draftStorageKey);
      if (savedDraft) {
        const d = JSON.parse(savedDraft) as {
          nlpText?: string;
          expr?: string;
          note?: string;
        };
        setNlpText(d.nlpText ?? '');
        setExprField({ value: d.expr ?? '', source: d.expr ? 'user' : 'default' });
        setNoteField({ value: d.note ?? '', source: d.note ? 'user' : 'default' });
        setKindField({ value: 'expense', source: 'default' });
        setBehaviorField({ value: 'discretionary', source: 'default' });
        setTagsText('');
        return;
      }
    } catch {
      // Ignore storage errors
    }

    setNlpText('');
    setKindField({ value: 'expense', source: 'default' });
    setBehaviorField({ value: 'discretionary', source: 'default' });
    setExprField({ value: '', source: 'default' });
    setNoteField({ value: '', source: 'default' });
    setTagsText('');
  }, [quickAddOpen, editingEntry, quickAddPrefill, accounts, settings.cycleAnchorDay, draftStorageKey]);

  // Lưu bản nháp tự động vào sessionStorage cô lập theo từng tenant (vibevidb_prod vs vibevidb_demo)
  useEffect(() => {
    if (!quickAddOpen || editingEntry) return;
    const t = window.setTimeout(() => {
      try {
        if (nlpText || exprField.value || noteField.value) {
          sessionStorage.setItem(
            draftStorageKey,
            JSON.stringify({
              nlpText,
              expr: exprField.value,
              note: noteField.value,
            })
          );
        } else {
          sessionStorage.removeItem(draftStorageKey);
        }
      } catch {
        // Ignore
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [quickAddOpen, editingEntry, nlpText, exprField.value, noteField.value, draftStorageKey]);

  // TẦNG 5: NLP chỉ cập nhật các trường có `source !== 'user'` (chấm dứt giành giật form!)
  useEffect(() => {
    if (!nlpPreview || editingEntry) return;

    const mappedKind: FormEntryKind =
      nlpPreview.kind === 'income' ||
      nlpPreview.kind === 'refund' ||
      nlpPreview.kind === 'transfer'
        ? nlpPreview.kind
        : 'expense';

    setKindField((f) => (f.source === 'user' ? f : { value: mappedKind, source: 'nlp' }));
    setBehaviorField((f) =>
      f.source === 'user' ? f : { value: nlpPreview.behavior, source: 'nlp' }
    );
    if (nlpPreview.amount !== null && nlpPreview.amount > 0) {
      setExprField((f) =>
        f.source === 'user'
          ? f
          : { value: String(nlpPreview.amount), source: 'nlp' }
      );
    }
    if (nlpPreview.categoryAccountId) {
      setCategoryField((f) =>
        f.source === 'user'
          ? f
          : {
              value: nlpPreview.categoryAccountId!,
              source: nlpPreview.matchedByMemory ? 'history' : 'nlp',
            }
      );
    }
    if (nlpPreview.walletAccountId) {
      setWalletField((f) =>
        f.source === 'user'
          ? f
          : { value: nlpPreview.walletAccountId!, source: 'nlp' }
      );
    }
    if (nlpPreview.toWalletAccountId) {
      setToWalletField((f) =>
        f.source === 'user'
          ? f
          : { value: nlpPreview.toWalletAccountId!, source: 'nlp' }
      );
    }
    if (nlpPreview.note) {
      setNoteField((f) =>
        f.source === 'user' ? f : { value: nlpPreview.note, source: 'nlp' }
      );
    }
    if (nlpPreview.tags.length > 0) {
      setTagsText(nlpPreview.tags.join(' '));
    }
    setOccurredAt(nlpPreview.occurredAt);
  }, [nlpPreview, editingEntry]);

  const visibleCategories = useMemo(() => {
    const targetType = kindField.value === 'income' ? 'income' : 'expense';
    return activeCategories.filter((c) => c.type === targetType);
  }, [activeCategories, kindField.value]);

  useEffect(() => {
    if (
      kindField.value !== 'transfer' &&
      visibleCategories.length > 0 &&
      !visibleCategories.some((c) => c.id === categoryField.value)
    ) {
      setCategoryField({ value: visibleCategories[0].id, source: 'default' });
    }
  }, [kindField.value, visibleCategories, categoryField.value]);

  useEffect(() => {
    if (
      activeWallets.length > 0 &&
      !activeWallets.some((w) => w.id === walletField.value)
    ) {
      setWalletField({ value: activeWallets[0].id, source: 'default' });
    }
    if (activeWallets.length > 1 && walletField.value === toWalletField.value) {
      const other = activeWallets.find((w) => w.id !== walletField.value);
      if (other) setToWalletField({ value: other.id, source: 'default' });
    }
  }, [activeWallets, walletField.value, toWalletField.value]);

  const handlePasteClipboardSmart = async () => {
    triggerLight();
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        toast.info('Bộ nhớ tạm (Clipboard) hiện đang trống');
        return;
      }
      const signed = extractSignedShortcutText(clip);
      const bankParsed = parseVietnameseBankNotification(clip, accounts);

      if (signed) {
        setNlpText(signed);
        toast.success('Đã nhận lệnh có chữ ký [VIBEVÍ] từ iOS Shortcut!');
      } else if (bankParsed) {
        setNlpText(clip);
        toast.success(`Đã bóc tách biến động số dư ${bankParsed.bankLabel}!`);
      } else {
        setNlpText(clip);
        toast.info('Đã dán văn bản vào bộ phân tích tiếng Việt');
      }
    } catch {
      toast.error(
        'Trình duyệt chặn đọc Clipboard — hãy dán trực tiếp vào ô gõ nhanh ở trên'
      );
    }
  };

  const handleQuickTemplateTap = async (tpl: QuickTemplate) => {
    triggerSuccess();
    const nowTs = Date.now();
    const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
    const entry =
      tpl.kind === 'income'
        ? buildIncomeEntry({
            amount: tpl.amount,
            walletAccountId: tpl.walletAccountId,
            categoryAccountId: tpl.categoryAccountId,
            behavior: tpl.behavior,
            occurredAt: nowTs,
            budgetCycle: cycle,
            note: tpl.note,
          })
        : buildExpenseEntry({
            amount: tpl.amount,
            walletAccountId: tpl.walletAccountId,
            categoryAccountId: tpl.categoryAccountId,
            behavior: tpl.behavior,
            occurredAt: nowTs,
            budgetCycle: cycle,
            note: tpl.note,
          });

    await addEntry(entry, `Hoàn tác ghi nhanh "${tpl.label}"`);
    await saveQuickTemplate({
      ...tpl,
      usageCount: tpl.usageCount + 1,
      lastUsedAt: nowTs,
    });
    toast.success(`⚡ Đã ghi 1 chạm: ${tpl.label} (${formatMoney(tpl.amount)})`);
    closeQuickAdd();
  };

  const handleNumpadPress = (key: string) => {
    triggerLight();
    setIsPristineLoaded(false); // Đã bắt đầu gõ tay -> kích hoạt tính toán bình thường
    setExprField((prevField) => {
      const prev = prevField.value;
      let next = prev;
      if (key === 'C') next = '';
      else if (key === 'BACK') next = prev.slice(0, -1);
      else if (key === '=') {
        const evaluated = evaluateVndExpression(prev, true);
        next = evaluated.vndAmount > 0 ? String(evaluated.vndAmount) : '';
      } else if (['+', '-', '×', '÷'].includes(key)) {
        if (!prev) next = '';
        else if (/[+\-×÷]$/.test(prev)) next = prev.slice(0, -1) + key;
        else next = prev + key;
      } else if (key === 'k' || key === 'tr') {
        if (!prev || /[ktr+\-×÷]$/i.test(prev)) next = prev;
        else next = prev + key;
      } else {
        next = prev + key;
      }
      return { value: next, source: 'user' };
    });
  };

  const handleSave = async () => {
    const finalAmount = calcResult.vndAmount;
    if (!calcResult.isValid || finalAmount <= 0) {
      toast.error('Nhập số tiền hợp lệ lớn hơn 0đ (VD: 35+5 hoặc 45k)');
      return;
    }

    const kind = kindField.value;
    if (kind === 'transfer' && walletField.value === toWalletField.value) {
      toast.error('Ví nguồn và ví đích phải khác nhau');
      return;
    }

    const chosenCat = activeCategories.find((c) => c.id === categoryField.value);
    const parsedTags = tagsText
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t.toLowerCase() : `#${t.toLowerCase()}`));

    const finalNote =
      noteField.value.trim() ||
      (kind === 'transfer'
        ? 'Chuyển tiền nội bộ'
        : chosenCat?.name ?? 'Giao dịch');

    const entryId = editingEntry?.id;
    let entry;
    if (kind === 'expense' && splitMode) {
      const validSplits = splitRows
        .map((r) => ({
          categoryAccountId: r.categoryAccountId,
          amount: Math.max(0, Math.round(Number(r.amountStr) || 0)),
        }))
        .filter((r) => r.amount > 0);
      const splitTotal = validSplits.reduce((s, r) => s + r.amount, 0);
      if (validSplits.length < 2) {
        toast.error('Cần ít nhất 2 dòng danh mục > 0đ khi tách hóa đơn');
        return;
      }
      if (splitTotal !== finalAmount) {
        toast.error(
          `Tổng các dòng tách (${formatMoney(splitTotal)}) chưa khớp tổng hóa đơn (${formatMoney(finalAmount)})`
        );
        return;
      }
      entry = buildMultiCategoryExpenseEntry({
        id: entryId,
        walletAccountId: walletField.value,
        splits: validSplits,
        behavior: behaviorField.value,
        occurredAt,
        budgetCycle,
        note: finalNote,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
      });
    } else {
      entry =
        kind === 'income'
          ? buildIncomeEntry({
              id: entryId,
              amount: finalAmount,
              walletAccountId: walletField.value,
              categoryAccountId: categoryField.value,
              behavior: behaviorField.value,
              occurredAt,
              budgetCycle,
              note: finalNote,
              tags: parsedTags.length > 0 ? parsedTags : undefined,
            })
          : kind === 'refund'
            ? buildRefundEntry({
                id: entryId,
                amount: finalAmount,
                walletAccountId: walletField.value,
                categoryAccountId: categoryField.value,
                behavior: behaviorField.value,
                occurredAt,
                budgetCycle,
                note: finalNote,
                tags: parsedTags.length > 0 ? parsedTags : undefined,
              })
            : kind === 'transfer'
              ? buildTransferEntry({
                  id: entryId,
                  amount: finalAmount,
                  fromAccountId: walletField.value,
                  toAccountId: toWalletField.value,
                  occurredAt,
                  budgetCycle,
                  note: finalNote,
                  tags: parsedTags.length > 0 ? parsedTags : undefined,
                })
              : buildExpenseEntry({
                  id: entryId,
                  amount: finalAmount,
                  walletAccountId: walletField.value,
                  categoryAccountId: categoryField.value,
                  behavior: behaviorField.value,
                  occurredAt,
                  budgetCycle,
                  note: finalNote,
                  tags: parsedTags.length > 0 ? parsedTags : undefined,
                });
    }

    if (editingEntry) {
      await updateEntry({ ...entry, createdAt: editingEntry.createdAt });
      triggerSuccess();
      toast.success('Đã cập nhật bút toán Sổ cái Kép');
    } else {
      await addEntry(entry);
      try {
        sessionStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore
      }
      triggerSuccess();
      const labelMap: Record<EntryKind, string> = {
        expense: 'chi',
        income: 'thu',
        refund: 'hoàn tiền',
        transfer: 'chuyển ví',
        debt_issue: 'sổ nợ',
        debt_settle: 'tất toán nợ',
        adjustment: 'đối soát',
      };
      toast.success(`Đã ghi ${labelMap[kind]} ${formatMoney(finalAmount)}`);
    }

    closeQuickAdd();
  };

  const todayStart = new Date().setHours(0, 0, 0, 0);
  const yesterdayStart = subDays(new Date(), 1).setHours(0, 0, 0, 0);
  const selectedDayStart = new Date(occurredAt).setHours(0, 0, 0, 0);
  const currentCycleDefault = resolveCycleKeyForDate(
    Date.now(),
    settings.cycleAnchorDay
  );
  const prevCycleOption = shiftCycleKey(currentCycleDefault, -1);

  return (
    <Drawer.Root
      open={quickAddOpen}
      onOpenChange={(open) => {
        if (!open) closeQuickAdd();
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-1.5 h-1.5 w-11 shrink-0 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-2 flex items-center justify-between shrink-0">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-1.5">
              <Lightning size={18} weight="fill" className="text-emerald-500" />
              {editingEntry ? 'Sửa bút toán Sổ cái' : 'Ghi siêu tốc < 2 giây'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Ghi nhận thu chi, hoàn tiền hoặc chuyển ví bằng bàn phím máy tính, mẫu 1 chạm hoặc bộ hiểu tiếng Việt 5 tầng
            </Drawer.Description>
            <button
              type="button"
              onClick={closeQuickAdd}
              aria-label="Đóng"
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-[calc(var(--safe-bottom)+14px)] space-y-3">
            {/* 0. TEMPLATE 1 CHẠM (GHI MÓN HAY MUA TRONG 0.5 GIÂY!) */}
            {!editingEntry && quickTemplates.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {quickTemplates.slice(0, 5).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => void handleQuickTemplateTap(tpl)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-bold text-tone-emerald shrink-0 active:scale-95 transition cursor-pointer"
                  >
                    ⚡ {tpl.label}
                  </button>
                ))}
              </div>
            )}

            {/* 1. SPOTLIGHT NLP 5 TẦNG + NÚT DÁN SMS NGÂN HÀNG / [VIBEVÍ] CLIPBOARD */}
            {!editingEntry && (
              <div className="space-y-1.5">
                <div className="flex gap-1.5 items-center">
                  <div className="relative flex-1 flex items-center">
                    <MagicWand
                      size={16}
                      weight="duotone"
                      className="absolute left-3 text-tone-emerald pointer-events-none"
                    />
                    <input
                      type="text"
                      value={nlpText}
                      onFocus={() => setShowNumpad(false)}
                      onChange={(e) => setNlpText(e.target.value)}
                      placeholder="Gõ nhanh: phở 45k momo..."
                      className="w-full min-h-[44px] pl-9 pr-8 rounded-2xl bg-elevated-bg border border-emerald-500/30 focus:border-emerald-500 text-text-main placeholder:text-text-dim focus:outline-none"
                    />
                    {nlpText && (
                      <button
                        type="button"
                        onClick={() => setNlpText('')}
                        className="absolute right-2.5 p-1 text-text-dim cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePasteClipboardSmart()}
                    title="Dán biến động số dư VCB/MB/TCB/MoMo hoặc lệnh [VIBEVÍ] từ Shortcut"
                    className="min-h-[44px] px-3 rounded-2xl bg-elevated-bg border border-subtle-border text-text-main flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer"
                  >
                    <ClipboardText size={16} weight="duotone" className="text-tone-indigo" />
                    Dán
                  </button>
                </div>

                {nlpPreview && nlpText.trim() ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-bold text-tone-emerald">
                      <Sparkle size={11} weight="fill" />
                      {nlpPreview.bankSmsLabel
                        ? `SMS ${nlpPreview.bankSmsLabel}`
                        : nlpPreview.matchedByMemory
                          ? 'Nhớ thói quen'
                          : 'NLP 5 tầng'}
                    </span>
                    {nlpPreview.amount && (
                      <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[11px] font-bold tabular-money text-text-main">
                        {formatMoney(nlpPreview.amount)}
                      </span>
                    )}
                    {nlpPreview.categoryAccountId && (
                      <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[11px] font-semibold text-text-main">
                        {activeCategories.find((c) => c.id === nlpPreview.categoryAccountId)?.icon}{' '}
                        {activeCategories.find((c) => c.id === nlpPreview.categoryAccountId)?.name.split(' & ')[0]}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                    {NLP_SAMPLES.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          triggerLight();
                          setNlpText(sample);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] text-text-sub shrink-0 cursor-pointer"
                      >
                        &ldquo;{sample}&rdquo;
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. 4 LOẠI BÚT TOÁN (BỔ SUNG HOÀN TIỀN REFUND!) */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-elevated-bg">
              {(
                [
                  { id: 'expense', label: 'Chi tiêu', cls: 'bg-rose-500 text-white' },
                  { id: 'income', label: 'Thu nhập', cls: 'bg-emerald-500 text-zinc-950' },
                  { id: 'refund', label: 'Hoàn tiền', cls: 'bg-teal-500 text-zinc-950' },
                  { id: 'transfer', label: 'Chuyển ví', cls: 'bg-indigo-500 text-white' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerLight();
                    setKindField({ value: tab.id, source: 'user' });
                  }}
                  className={cn(
                    'min-h-[36px] rounded-xl text-[11px] font-extrabold transition cursor-pointer',
                    kindField.value === tab.id ? `${tab.cls} shadow-sm` : 'text-text-sub'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 3. MÀN HÌNH SỐ TIỀN + PHÉP TÍNH */}
            <div
              onClick={() => setShowNumpad(true)}
              className="rounded-2xl bg-elevated-bg border border-subtle-border px-4 py-2.5 flex items-center justify-between cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-text-dim truncate">
                  {exprField.value ? `Biểu thức: ${exprField.value}` : 'Chạm phím số bên dưới'}
                </p>
                {calcResult.isAutoThousand && (
                  <p className="text-[11px] text-tone-emerald font-semibold">
                    Tự nhân .000đ chuẩn tiền Việt
                  </p>
                )}
                {isPristineLoaded && (
                  <p className="text-[11px] text-tone-indigo font-semibold">
                    Đang sửa giá trị gốc (không tự nhân)
                  </p>
                )}
              </div>

              <span
                className={cn(
                  'text-2xl font-extrabold tabular-money tracking-tight shrink-0',
                  kindField.value === 'expense' && 'text-tone-rose',
                  (kindField.value === 'income' || kindField.value === 'refund') &&
                    'text-tone-emerald',
                  kindField.value === 'transfer' && 'text-tone-indigo'
                )}
              >
                {formatMoney(calcResult.vndAmount)}
              </span>
            </div>

            {/* Mệnh giá nhanh */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {QUICK_AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    triggerLight();
                    setIsPristineLoaded(false);
                    setExprField({ value: String(preset), source: 'user' });
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-xl text-xs font-bold tabular-money shrink-0 border transition cursor-pointer',
                    calcResult.vndAmount === preset
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  {formatMoney(preset, { compact: true })}
                </button>
              ))}
            </div>

            {/* 4. CHỌN DANH MỤC HOẶC CHUYỂN VÍ */}
            {kindField.value === 'transfer' ? (
              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2">
                <p className="text-xs font-bold text-text-sub">
                  Chuyển tiền nội bộ (Tổng tài sản ròng đổi = 0đ)
                </p>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
                  <select
                    value={walletField.value}
                    onChange={(e) =>
                      setWalletField({ value: e.target.value, source: 'user' })
                    }
                    className="w-full min-w-0 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-bold text-text-main truncate"
                  >
                    {activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      triggerLight();
                      const a = walletField.value;
                      setWalletField({ value: toWalletField.value, source: 'user' });
                      setToWalletField({ value: a, source: 'user' });
                    }}
                    className="w-8 h-8 rounded-full bg-indigo-500/15 text-tone-indigo flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Đảo chiều ví"
                  >
                    <ArrowsLeftRight size={15} weight="bold" />
                  </button>

                  <select
                    value={toWalletField.value}
                    onChange={(e) =>
                      setToWalletField({ value: e.target.value, source: 'user' })
                    }
                    className="w-full min-w-0 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-bold text-text-main truncate"
                  >
                    {activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <>
                {/* Bật/Tắt chế độ Tách Nhiều Danh Mục cho hóa đơn siêu thị / tổng hợp */}
                {kindField.value === 'expense' && (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSplitMode((v) => !v);
                        setShowNumpad(false);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-bold border cursor-pointer',
                        splitMode
                          ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                          : 'bg-elevated-bg border-subtle-border text-text-sub'
                      )}
                    >
                      <Scissors size={13} weight="bold" />
                      {splitMode
                        ? 'Đang tách nhiều danh mục'
                        : 'Tách nhiều danh mục (Siêu thị...)'}
                    </button>

                    {splitMode && (
                      <button
                        type="button"
                        onClick={() =>
                          setSplitRows((prev) => [
                            ...prev,
                            {
                              id: `sp-${Date.now()}`,
                              categoryAccountId:
                                visibleCategories[prev.length % visibleCategories.length]?.id ??
                                'cat_other_exp',
                              amountStr: '',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-tone-indigo cursor-pointer"
                      >
                        <Plus size={12} weight="bold" />
                        Thêm dòng
                      </button>
                    )}
                  </div>
                )}

                {kindField.value === 'expense' && splitMode ? (
                  <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-2.5 space-y-2">
                    {splitRows.map((row, idx) => {
                      const otherSum = splitRows.reduce(
                        (s, r, i) =>
                          i === idx ? s : s + Math.max(0, Math.round(Number(r.amountStr) || 0)),
                        0
                      );
                      const remaining = Math.max(0, calcResult.vndAmount - otherSum);
                      return (
                        <div key={row.id} className="flex items-center gap-1.5">
                          <select
                            value={row.categoryAccountId}
                            onChange={(e) =>
                              setSplitRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, categoryAccountId: e.target.value }
                                    : r
                                )
                              )
                            }
                            className="flex-1 min-w-0 min-h-[36px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-bold text-text-main"
                          >
                            {visibleCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.icon} {c.name.split(' & ')[0]}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={row.amountStr}
                            onChange={(e) =>
                              setSplitRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, amountStr: e.target.value }
                                    : r
                                )
                              )
                            }
                            placeholder="VND"
                            className="w-24 min-h-[36px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-extrabold tabular-money text-text-main"
                          />
                          {remaining > 0 && (
                            <button
                              type="button"
                              title="Điền phần còn lại"
                              onClick={() =>
                                setSplitRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, amountStr: String(remaining) }
                                      : r
                                  )
                                )
                              }
                              className="px-2 py-1.5 rounded-lg bg-emerald-500/15 text-[10px] font-bold text-tone-emerald shrink-0 cursor-pointer"
                            >
                              Còn lại
                            </button>
                          )}
                          {splitRows.length > 2 && (
                            <button
                              type="button"
                              aria-label="Xóa dòng tách"
                              onClick={() =>
                                setSplitRows((prev) =>
                                  prev.filter((r) => r.id !== row.id)
                                )
                              }
                              className="p-1 text-tone-rose cursor-pointer"
                            >
                              <Trash size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <div className="flex justify-between text-[11px] text-text-sub pt-1 border-t border-subtle-border">
                      <span>
                        Tổng tách:{' '}
                        <strong className="text-text-main tabular-money">
                          {formatMoney(
                            splitRows.reduce(
                              (s, r) => s + Math.max(0, Math.round(Number(r.amountStr) || 0)),
                              0
                            )
                          )}
                        </strong>
                      </span>
                      <span>
                        Hóa đơn:{' '}
                        <strong className="text-tone-emerald tabular-money">
                          {formatMoney(calcResult.vndAmount)}
                        </strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    {visibleCategories.map((cat) => {
                      const selected = cat.id === categoryField.value;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            triggerLight();
                            setCategoryField({ value: cat.id, source: 'user' });
                            if (behaviorField.source !== 'user') {
                              setBehaviorField({
                                value:
                                  CATEGORY_DEFAULT_BEHAVIOR[cat.id] ?? 'discretionary',
                                source: 'default',
                              });
                            }
                          }}
                          className={cn(
                            'px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 shrink-0 text-xs font-semibold transition cursor-pointer',
                            selected
                              ? 'border-emerald-500 bg-emerald-500/15 text-text-main'
                              : 'border-subtle-border bg-elevated-bg text-text-sub'
                          )}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.name.split(' & ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Trục Hành vi dòng tiền (fixed / discretionary / irregular) */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-text-sub">
                    Hành vi:
                  </span>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: 'discretionary', label: 'Linh hoạt' },
                        { id: 'fixed', label: 'Cố định' },
                        { id: 'irregular', label: 'Đột xuất' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          setBehaviorField({ value: b.id, source: 'user' })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                          behaviorField.value === b.id
                            ? 'bg-indigo-500/15 border-indigo-500 text-tone-indigo'
                            : 'bg-elevated-bg border-subtle-border text-text-sub'
                        )}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* 5. VÍ NGUỒN & GHI CHÚ */}
            <div className="grid grid-cols-2 gap-2">
              {kindField.value !== 'transfer' && (
                <select
                  value={walletField.value}
                  onChange={(e) =>
                    setWalletField({ value: e.target.value, source: 'user' })
                  }
                  className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-sm font-semibold text-text-main focus:outline-none"
                >
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.icon} {w.name}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={noteField.value}
                onFocus={() => setShowNumpad(false)}
                onChange={(e) =>
                  setNoteField({ value: e.target.value, source: 'user' })
                }
                placeholder="Ghi chú..."
                className={cn(
                  'min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-text-main placeholder:text-text-dim focus:outline-none',
                  kindField.value === 'transfer' && 'col-span-2'
                )}
              />
            </div>

            {/* 6. NGÀY CHI TIỀN (CASH BASIS) & KỲ NGÂN SÁCH (ACCRUAL BASIS — TRỊ P1-8!) */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOccurredAt(Date.now())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === todayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => setOccurredAt(subDays(new Date(), 1).getTime())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === yesterdayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm qua
                </button>
                <label className="relative inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] font-semibold text-text-sub cursor-pointer">
                  <CalendarBlank size={13} />
                  <span>{format(new Date(occurredAt), 'dd/MM')}</span>
                  <input
                    type="date"
                    value={format(new Date(occurredAt), 'yyyy-MM-dd')}
                    onChange={(e) => {
                      if (e.target.value) {
                        const d = new Date(`${e.target.value}T12:00:00`);
                        setOccurredAt(d.getTime());
                      }
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>

              <select
                value={budgetCycle}
                onChange={(e) => setBudgetCycle(e.target.value)}
                title="Kỳ ngân sách hạch toán (Accrual basis)"
                className="min-h-[32px] rounded-lg bg-elevated-bg border border-subtle-border px-2 text-xs font-bold text-text-sub"
              >
                <option value={currentCycleDefault}>
                  Tính vào kỳ {currentCycleDefault}
                </option>
                <option value={prevCycleOption}>
                  Hạch toán kỳ trước ({prevCycleOption})
                </option>
              </select>
            </div>

            {/* 7. BÀN PHÍM MÁY TÍNH TÍCH HỢP */}
            {showNumpad ? (
              <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                {[
                  { label: 'C', key: 'C', tone: 'op' },
                  { label: '.000', key: '000', tone: 'unit' },
                  { label: 'tr', key: 'tr', tone: 'unit' },
                  { label: '÷', key: '÷', tone: 'math' },
                  { label: '7', key: '7', tone: 'num' },
                  { label: '8', key: '8', tone: 'num' },
                  { label: '9', key: '9', tone: 'num' },
                  { label: '×', key: '×', tone: 'math' },
                  { label: '4', key: '4', tone: 'num' },
                  { label: '5', key: '5', tone: 'num' },
                  { label: '6', key: '6', tone: 'num' },
                  { label: '-', key: '-', tone: 'math' },
                  { label: '1', key: '1', tone: 'num' },
                  { label: '2', key: '2', tone: 'num' },
                  { label: '3', key: '3', tone: 'num' },
                  { label: '+', key: '+', tone: 'math' },
                  { label: '0', key: '0', tone: 'num' },
                  { label: '.', key: '.', tone: 'num' },
                  { label: 'BACK', key: 'BACK', tone: 'op' },
                  { label: '=', key: '=', tone: 'eq' },
                ].map((btn) => (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => handleNumpadPress(btn.key)}
                    className={cn(
                      'min-h-[44px] rounded-2xl font-bold text-base tabular-money flex items-center justify-center active:scale-95 transition cursor-pointer',
                      btn.tone === 'num' &&
                        'bg-elevated-bg border border-subtle-border text-text-main',
                      btn.tone === 'unit' &&
                        'bg-emerald-500/12 border border-emerald-500/25 text-tone-emerald text-xs',
                      btn.tone === 'math' &&
                        'bg-indigo-500/12 border border-indigo-500/25 text-tone-indigo text-lg',
                      btn.tone === 'op' &&
                        'bg-rose-500/10 border border-rose-500/20 text-tone-rose text-xs',
                      btn.tone === 'eq' &&
                        'bg-amber-500/15 border border-amber-500/30 text-tone-amber text-lg'
                    )}
                  >
                    {btn.key === 'BACK' ? (
                      <Backspace size={20} weight="duotone" />
                    ) : (
                      btn.label
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowNumpad(true)}
                className="w-full py-2 rounded-xl bg-elevated-bg border border-subtle-border text-xs font-bold text-tone-emerald cursor-pointer"
              >
                Hiện bàn phím máy tính (+ - × ÷)
              </button>
            )}

            <Button size="lg" className="w-full" onClick={() => void handleSave()}>
              <Check size={18} weight="bold" />
              {editingEntry ? 'Lưu bút toán' : 'Ghi vào Sổ cái'} (
              {formatMoney(calcResult.vndAmount, { compact: true })})
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
