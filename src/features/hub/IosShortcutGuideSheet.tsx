import { Copy, DeviceMobileCamera, Lightning, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useUIStore } from '@/stores/useUIStore';

export function IosShortcutGuideSheet() {
  const { shortcutGuideOpen, setShortcutGuideOpen } = useUIStore();

  const quickUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?action=quick-add`
      : 'https://vibevi.vercel.app/?action=quick-add';

  const voiceUrl = `${quickUrl}&text=[Văn bản đọc được]`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(quickUrl);
      toast.success('Đã sao chép đường dẫn Quick-Add!');
    } catch {
      toast.info(quickUrl);
    }
  };

  return (
    <Drawer.Root open={shortcutGuideOpen} onOpenChange={setShortcutGuideOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <DeviceMobileCamera size={19} weight="duotone" className="text-emerald-500" />
              Gõ 2 lần mặt lưng iPhone 13
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Hướng dẫn cài đặt Apple Shortcuts kết hợp Back Tap trên iPhone 13 để mở nhanh màn hình nhập liệu
            </Drawer.Description>
            <button
              type="button"
              onClick={() => setShortcutGuideOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
            <p className="text-xs text-text-sub leading-relaxed">
              Biến mặt lưng <strong>iPhone 13</strong> thành nút bấm vật lý mở thẳng bàn phím ghi chép trong <strong>0.5 giây</strong> mà không cần tìm icon ứng dụng:
            </p>

            <Card className="p-3.5 bg-elevated-bg space-y-2.5 text-xs">
              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  1
                </span>
                <p className="text-text-main leading-relaxed">
                  Mở ứng dụng <strong>Phím tắt (Shortcuts)</strong> có sẵn trên iPhone → bấm dấu <strong>(+)</strong> tạo phím tắt tên <em>&ldquo;Ghi chi tiêu&rdquo;</em>.
                </p>
              </div>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  2
                </span>
                <p className="text-text-main leading-relaxed">
                  Thêm tác vụ <strong>&ldquo;Mở URL&rdquo; (Open URLs)</strong> và dán đường dẫn Deep-Link dưới đây vào:
                </p>
              </div>

              <div className="rounded-xl bg-card-bg border border-subtle-border p-2.5 font-mono text-[11px] text-emerald-400 break-all">
                {quickUrl}
              </div>

              <div className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 font-extrabold flex items-center justify-center shrink-0 text-[11px]">
                  3
                </span>
                <p className="text-text-main leading-relaxed">
                  Vào <strong>Cài đặt → Trợ năng (Accessibility) → Cảm ứng (Touch) → Chạm vào mặt sau (Back Tap) → Chạm hai lần</strong> → Chọn phím tắt <em>&ldquo;Ghi chi tiêu&rdquo;</em>!
                </p>
              </div>
            </Card>

            <Card className="p-3.5 border-indigo-500/25 bg-indigo-500/8 space-y-1.5 text-xs">
              <p className="font-bold text-indigo-400 flex items-center gap-1.5">
                <Lightning size={14} weight="fill" />
                Nâng cao: Đọc giọng nói rảnh tay khi dắt xe
              </p>
              <p className="text-text-sub leading-relaxed">
                Thêm bước <strong>&ldquo;Đọc chính tả văn bản&rdquo; (Dictate Text)</strong> trước bước Mở URL: <code className="text-indigo-300">{voiceUrl}</code> → Nói <em>&ldquo;Đổ xăng 70k momo&rdquo;</em> là tự điền toàn bộ!
              </p>
            </Card>

            <Button className="w-full" onClick={copyLink}>
              <Copy size={16} weight="bold" />
              Sao chép URL Quick-Add
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
