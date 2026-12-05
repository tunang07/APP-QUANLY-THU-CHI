import {
  ClipboardText,
  Copy,
  DeviceMobileCamera,
  Warning,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SHORTCUT_CLIPBOARD_PREFIX } from '@/domain/nlp/bankSmsParser';
import { useUIStore } from '@/stores/useUIStore';

/**
 * Hướng dẫn iOS Back Tap đã SỬA CHÍNH XÁC LỖI P0-1 (tách đôi IndexedDB giữa Safari & PWA):
 * - KHÔNG dùng tác vụ "Mở URL" của Shortcuts (vì iOS luôn mở trong Safari có kho IndexedDB khác với PWA!).
 * - Dùng luồng Offline Signed Clipboard `[VIBEVÍ]` -> mở icon PWA -> bấm nút "Dán" 1 chạm!
 */
export function IosShortcutGuideSheet() {
  const { shortcutGuideOpen, setShortcutGuideOpen } = useUIStore();
  const portalContainer = usePortalContainer();

  const sampleSignedText = `${SHORTCUT_CLIPBOARD_PREFIX} ăn trưa 45k agri`;

  const copySample = async () => {
    try {
      await navigator.clipboard.writeText(sampleSignedText);
      toast.success('Đã chép mẫu lệnh [VIBEVÍ] — bấm (+) → "Dán" để thử ngay!');
    } catch {
      toast.info(sampleSignedText);
    }
  };

  return (
    <Drawer.Root
      open={shortcutGuideOpen}
      onOpenChange={setShortcutGuideOpen}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <DeviceMobileCamera
                size={19}
                weight="duotone"
                className="text-tone-emerald"
              />
              Phím tắt iPhone
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Hướng dẫn cài phím tắt đọc giọng nói và dán nhanh tin nhắn ngân hàng trên iPhone
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setShortcutGuideOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(var(--safe-bottom)+16px)]">
            <Card className="p-3 border-amber-500/35 bg-amber-500/10 flex items-start gap-2 text-xs">
              <Warning
                size={17}
                weight="fill"
                className="text-tone-amber shrink-0 mt-0.5"
              />
              <p className="text-text-main leading-relaxed">
                <strong>Lưu ý trên iOS:</strong> Nên sao chép vào bảng nhớ tạm rồi mở icon <strong>VibeVí</strong> ngoài Màn hình chính thay vì dùng hành động <em>&ldquo;Mở URL&rdquo;</em> trong Shortcuts (tránh mở sang Safari riêng).
              </p>
            </Card>

            <Card className="p-3.5 bg-elevated-bg space-y-2.5 text-xs">
              <p className="font-extrabold text-tone-emerald flex items-center gap-1.5">
                <ClipboardText size={15} weight="duotone" />
                Ghi âm bằng Chạm mặt lưng
              </p>

              <div className="flex gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  1
                </span>
                <p className="text-text-main leading-relaxed">
                  Mở ứng dụng <strong>Phím tắt (Shortcuts)</strong> → tạo phím tắt mới tên <em>&ldquo;Đọc thu chi&rdquo;</em>.
                </p>
              </div>

              <div className="flex gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  2
                </span>
                <p className="text-text-main leading-relaxed">
                  Thêm 3 bước: <strong>Đọc chính tả (Tiếng Việt)</strong> → <strong>Văn bản:</strong>{' '}
                  <code className="text-tone-emerald font-bold">[VIBEVÍ] [Văn bản đọc được]</code> → <strong>Sao chép vào Bảng nhớ tạm</strong>.
                </p>
              </div>

              <div className="flex gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  3
                </span>
                <p className="text-text-main leading-relaxed">
                  Gán phím tắt vào <strong>Chạm mặt lưng (Back Tap)</strong>. Mở <strong>VibeVí</strong> ngoài Màn hình chính rồi bấm <strong>(+) → Dán</strong> để tự động điền số tiền, ví và danh mục.
                </p>
              </div>
            </Card>

            <Card className="p-3 bg-indigo-500/8 border-indigo-500/25 text-xs space-y-1">
              <p className="font-bold text-tone-indigo">
                Dán tin nhắn ngân hàng
              </p>
              <p className="text-text-sub leading-relaxed">
                Sao chép thông báo giao dịch từ <strong>VietinBank, Agribank, VCB, MB Bank, Techcombank, BIDV, TPBank, MoMo</strong> rồi bấm <strong>Dán</strong> trong màn hình Thêm giao dịch.
              </p>
            </Card>

            <Button className="w-full" onClick={() => void copySample()}>
              <Copy size={16} weight="bold" />
              Chép mẫu thử
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
