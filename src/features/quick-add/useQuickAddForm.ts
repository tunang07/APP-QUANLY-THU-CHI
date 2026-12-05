import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  clearEphemeralDraft,
  loadEphemeralDraft,
  saveEphemeralDraft,
} from '@/db/v2/database';
import { CATEGORY_DEFAULT_BEHAVIOR } from '@/db/v2/presets';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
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
import { uuidv7 } from '@/domain/ledger/uuidv7';
import {
  extractSignedShortcutText,
  looksLikeBankSmsNotification,
  parseVietnameseBankNotification,
} from '@/domain/nlp/bankSmsParser';
import {
  parseVietnameseLedgerInput,
  type ProvenanceField,
} from '@/domain/nlp/vietnameseNlp';
import { useHaptics } from '@/hooks/useHaptics';
import { useMoney } from '@/hooks/useMoney';
import { evaluateVndExpression } from '@/lib/finance/calculator';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

export type FormEntryKind = QuickAddEntryKind;

export interface SplitCategoryRow {
  id: string;
  categoryAccountId: string;
  amountStr: string;
}

const DRAFT_KEY = 'quick_add';

export function useQuickAddForm() {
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

  // Field Provenance Lock (source: 'user' không bao giờ bị NLP ghi đè)
  const [nlpText, setNlpText] = useState('');
  const [fromPaste, setFromPaste] = useState(false);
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
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Chống Double-Tap iOS: khóa Submit ref + clientRequestId ổn định theo từng phiên mở
  const submittingRef = useRef(false);
  const clientRequestIdRef = useRef<string>(uuidv7());

  const calcResult = useMemo(
    () => evaluateVndExpression(exprField.value, !isPristineLoaded),
    [exprField.value, isPristineLoaded]
  );

  // Stage 0 Routing: chỉ gọi Bank SMS Parser khi thực sự giống biến động số dư (hoặc từ Dán SMS),
  // KHÔNG BAO GIỜ cướp câu gõ tay "chuyển 3.000.000đ từ vietinbank sang agribank"!
  const nlpPreview = useMemo(() => {
    if (!nlpText.trim()) return null;

    if (fromPaste || looksLikeBankSmsNotification(nlpText)) {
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
          suggestedSplits: undefined,
          bankSmsLabel: bankSms.bankLabel,
        };
      }
    }

    const parsed = parseVietnameseLedgerInput({
      rawInput: nlpText,
      accounts,
      memory: nlpMemory,
    });
    return {
      ...parsed,
      matchedByMemory: Boolean(parsed.matchedByMemory),
      bankSmsLabel: undefined as string | undefined,
    };
  }, [nlpText, fromPaste, accounts, nlpMemory]);

  // Nạp trạng thái khi mở Sheet (Edit / Prefill / Phục hồi Draft từ IndexedDB)
  useEffect(() => {
    if (!quickAddOpen) return;
    let cancelled = false;
    clientRequestIdRef.current = uuidv7();
    submittingRef.current = false;
    setIsSubmitting(false);
    setFromPaste(false);

    if (editingEntry) {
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
      setIsPristineLoaded(true);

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
      setKindField({
        value: k,
        source: quickAddPrefill.kind ? 'user' : 'default',
      });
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

    // Khởi tạo trống trước rồi phục hồi bản nháp bền vững từ IndexedDB `ephemeralDrafts`
    setNlpText('');
    setKindField({ value: 'expense', source: 'default' });
    setBehaviorField({ value: 'discretionary', source: 'default' });
    setExprField({ value: '', source: 'default' });
    setNoteField({ value: '', source: 'default' });
    setTagsText('');

    void loadEphemeralDraft<{ nlpText?: string; expr?: string; note?: string }>(
      tenant,
      DRAFT_KEY
    ).then((draft) => {
      if (cancelled || !draft) return;
      if (draft.nlpText) setNlpText(draft.nlpText);
      if (draft.expr) setExprField({ value: draft.expr, source: 'user' });
      if (draft.note) setNoteField({ value: draft.note, source: 'user' });
    });

    return () => {
      cancelled = true;
    };
  }, [
    quickAddOpen,
    editingEntry,
    quickAddPrefill,
    accounts,
    settings.cycleAnchorDay,
    tenant,
  ]);

  // Lưu bản nháp tự động vào IndexedDB `ephemeralDrafts` (debounce 250ms, sống sót qua iOS WebKit kill!)
  useEffect(() => {
    if (!quickAddOpen || editingEntry) return;
    const t = window.setTimeout(() => {
      if (nlpText || exprField.value || noteField.value) {
        void saveEphemeralDraft(tenant, DRAFT_KEY, {
          nlpText,
          expr: exprField.value,
          note: noteField.value,
        });
      } else {
        void clearEphemeralDraft(tenant, DRAFT_KEY);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [
    quickAddOpen,
    editingEntry,
    nlpText,
    exprField.value,
    noteField.value,
    tenant,
  ]);

  // NLP chỉ cập nhật các trường `source !== 'user'`
  useEffect(() => {
    if (!nlpPreview || editingEntry) return;

    const mappedKind: FormEntryKind =
      nlpPreview.kind === 'income' ||
      nlpPreview.kind === 'refund' ||
      nlpPreview.kind === 'transfer'
        ? nlpPreview.kind
        : 'expense';

    setKindField((f) =>
      f.source === 'user' ? f : { value: mappedKind, source: 'nlp' }
    );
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
    if (editingEntry) return;
    if (
      kindField.value !== 'transfer' &&
      visibleCategories.length > 0 &&
      !visibleCategories.some((c) => c.id === categoryField.value)
    ) {
      setCategoryField({ value: visibleCategories[0].id, source: 'default' });
    }
  }, [editingEntry, kindField.value, visibleCategories, categoryField.value]);

  // TUYỆT ĐỐI không tự ghi đè ví khi đang mở màn Sửa bút toán cũ!
  useEffect(() => {
    if (editingEntry) return;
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
  }, [editingEntry, activeWallets, walletField.value, toWalletField.value]);

  const handleApplySuggestedSplits = () => {
    const splits = nlpPreview?.suggestedSplits;
    if (!splits || splits.length < 2) return;
    triggerLight();
    const total = splits.reduce((s, r) => s + r.amount, 0);
    setKindField({ value: 'expense', source: 'user' });
    setExprField({ value: String(total), source: 'user' });
    setIsPristineLoaded(true);
    setSplitMode(true);
    setShowNumpad(false);
    setSplitRows(
      splits.map((sp, i) => ({
        id: `sp-nlp-${i}`,
        categoryAccountId: sp.categoryAccountId ?? 'cat_food',
        amountStr: String(sp.amount),
      }))
    );
    setNoteField({
      value: splits.map((sp) => sp.note).join(', '),
      source: 'user',
    });
    toast.success(`Đã tự động tách thành ${splits.length} dòng danh mục!`);
  };

  const handlePasteClipboardSmart = async () => {
    triggerLight();
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        toast.info('Bộ nhớ tạm (Clipboard) hiện đang trống');
        return;
      }
      const signed = extractSignedShortcutText(clip);
      if (signed) {
        setFromPaste(false);
        setNlpText(signed);
        toast.success('Đã nhận lệnh có chữ ký [VIBEVÍ] từ iOS Shortcut!');
        return;
      }
      const bankParsed = parseVietnameseBankNotification(clip, accounts);
      setFromPaste(true);
      setNlpText(clip);
      if (bankParsed) {
        toast.success(`Đã bóc tách biến động số dư ${bankParsed.bankLabel}!`);
      } else {
        toast.info('Đã dán văn bản vào bộ phân tích tiếng Việt');
      }
    } catch {
      toast.error(
        'Trình duyệt chặn đọc Clipboard — hãy dán trực tiếp vào ô gõ nhanh ở trên'
      );
    }
  };

  const handleQuickTemplateTap = async (tpl: QuickTemplate) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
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
              clientRequestId: uuidv7(),
            })
          : buildExpenseEntry({
              amount: tpl.amount,
              walletAccountId: tpl.walletAccountId,
              categoryAccountId: tpl.categoryAccountId,
              behavior: tpl.behavior,
              occurredAt: nowTs,
              budgetCycle: cycle,
              note: tpl.note,
              clientRequestId: uuidv7(),
            });

      await addEntry(entry, `Hoàn tác ghi nhanh "${tpl.label}"`);
      await saveQuickTemplate({
        ...tpl,
        usageCount: tpl.usageCount + 1,
        lastUsedAt: nowTs,
      });
      toast.success(`⚡ Đã ghi 1 chạm: ${tpl.label} (${formatMoney(tpl.amount)})`);
      closeQuickAdd();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleNumpadPress = (key: string) => {
    triggerLight();
    setIsPristineLoaded(false);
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
    if (submittingRef.current) return;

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
    const preservedRecurringBillId = editingEntry?.metadata?.recurringBillId;
    const reqId = editingEntry
      ? editingEntry.metadata?.clientRequestId
      : clientRequestIdRef.current;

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
        clientRequestId: reqId,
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
              clientRequestId: reqId,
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
                clientRequestId: reqId,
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
                  clientRequestId: reqId,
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
                  recurringBillId: preservedRecurringBillId,
                  clientRequestId: reqId,
                });
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      if (editingEntry) {
        await updateEntry({
          ...entry,
          createdAt: editingEntry.createdAt,
          metadata: {
            ...editingEntry.metadata,
            ...entry.metadata,
            recurringBillId: preservedRecurringBillId,
          },
        });
        triggerSuccess();
        toast.success('Đã cập nhật bút toán Sổ cái Kép');
      } else {
        await addEntry(entry);
        await clearEphemeralDraft(tenant, DRAFT_KEY);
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
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể lưu bút toán Sổ cái'
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return {
    quickAddOpen,
    editingEntry,
    closeQuickAdd,
    settings,
    activeWallets,
    activeCategories,
    visibleCategories,
    quickTemplates,
    nlpText,
    setNlpText: (val: string, pasted = false) => {
      setFromPaste(pasted);
      setNlpText(val);
    },
    nlpPreview,
    kindField,
    setKindField,
    behaviorField,
    setBehaviorField,
    exprField,
    setExprField,
    isPristineLoaded,
    setIsPristineLoaded,
    categoryField,
    setCategoryField,
    walletField,
    setWalletField,
    toWalletField,
    setToWalletField,
    noteField,
    setNoteField,
    tagsText,
    setTagsText,
    occurredAt,
    setOccurredAt,
    budgetCycle,
    setBudgetCycle,
    showNumpad,
    setShowNumpad,
    splitMode,
    setSplitMode,
    splitRows,
    setSplitRows,
    calcResult,
    isSubmitting,
    triggerLight,
    formatMoney,
    handleApplySuggestedSplits,
    handlePasteClipboardSmart,
    handleQuickTemplateTap,
    handleNumpadPress,
    handleSave,
  };
}
