import { useMoney } from '@/hooks/useMoney';

interface SafeNoteTextProps {
  text: string | null | undefined;
  fallback?: string;
  className?: string;
}

/**
 * Component chuẩn để hiển thị mọi ghi chú giao dịch (Privacy Allowlist):
 * Tự động ẩn các con số tiền nhạy cảm ("500.000đ", "22 củ", "3.500.000", "45k")
 * khi Privacy Mode + redactNotesInPrivacyMode đang bật.
 */
export function SafeNoteText({
  text,
  fallback = '',
  className,
}: SafeNoteTextProps) {
  const { maskNote } = useMoney();
  const display = maskNote(text || fallback);
  return <span className={className}>{display}</span>;
}
