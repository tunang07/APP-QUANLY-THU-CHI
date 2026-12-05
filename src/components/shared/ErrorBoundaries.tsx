import { Component, type ErrorInfo, type ReactNode } from 'react';
import { rawEmergencyIndexedDbDump } from '@/db/v2/database';
import { readCrashLogs, recordCrashLog } from '@/lib/logging/crashLogger';

interface RootBoundaryState {
  hasError: boolean;
  errorMessage: string;
  dumpStatus: string;
  preparedJson: string | null;
}

/**
 * RootErrorBoundary siêu tối giản (KHÔNG dùng bất kỳ hook dữ liệu nào):
 * - Chuẩn bị sẵn Raw IndexedDB Dump ngay trong `componentDidCatch` để khi bấm nút cứu hộ
 *   trên iOS Safari, `navigator.share()` được gọi đồng bộ ngay tick-1 (giữ User Gesture Token!).
 * - Tự động fallback tải file `<a download>` và hỗ trợ nút Sao chép JSON vào Clipboard.
 */
export class RootErrorBoundary extends Component<
  { children: ReactNode },
  RootBoundaryState
> {
  state: RootBoundaryState = {
    hasError: false,
    errorMessage: '',
    dumpStatus: '',
    preparedJson: null,
  };

  static getDerivedStateFromError(error: Error): Partial<RootBoundaryState> {
    return {
      hasError: true,
      errorMessage: error.message || 'Lỗi không xác định',
      dumpStatus: '',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordCrashLog(
      `RootErrorBoundary:${info.componentStack?.slice(0, 80) ?? ''}`,
      error
    );
    void rawEmergencyIndexedDbDump('vibevidb_prod')
      .then((json) => {
        this.setState({ preparedJson: json });
      })
      .catch(() => {
        // Sẽ thử dump lại khi người dùng bấm nút
      });
  }

  private triggerDownload = (file: File) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  handleEmergencyDump = () => {
    const filename = `VibeVi-Emergency-Dump-${Date.now()}.json`;

    // Nhánh tối ưu iOS Safari: nếu đã pre-dump trong componentDidCatch -> gọi share() đồng bộ tick-1!
    if (this.state.preparedJson) {
      const file = new File([this.state.preparedJson], filename, {
        type: 'application/json',
      });
      if (navigator.canShare?.({ files: [file] })) {
        void navigator
          .share({ title: 'VibeVí Raw Backup', files: [file] })
          .then(() =>
            this.setState({ dumpStatus: 'Đã chia sẻ dữ liệu khẩn cấp thành công!' })
          )
          .catch((err: unknown) => {
            if (err instanceof Error && err.name === 'AbortError') return;
            this.triggerDownload(file);
            this.setState({ dumpStatus: 'Đã tải file sao lưu khẩn cấp (.json)!' });
          });
        return;
      }
      this.triggerDownload(file);
      this.setState({ dumpStatus: 'Đã xuất file dữ liệu khẩn cấp (.json)!' });
      return;
    }

    // Fallback nếu bấm rất nhanh trước khi pre-dump hoàn tất
    void rawEmergencyIndexedDbDump('vibevidb_prod')
      .then((json) => {
        this.setState({ preparedJson: json });
        const file = new File([json], filename, { type: 'application/json' });
        this.triggerDownload(file);
        this.setState({ dumpStatus: 'Đã xuất dữ liệu khẩn cấp thành công!' });
      })
      .catch((err: unknown) => {
        this.setState({
          dumpStatus: `Lỗi xuất khẩn cấp: ${err instanceof Error ? err.message : String(err)}`,
        });
      });
  };

  handleCopyEmergencyJson = async () => {
    try {
      const json =
        this.state.preparedJson ??
        (await rawEmergencyIndexedDbDump('vibevidb_prod'));
      await navigator.clipboard.writeText(json);
      this.setState({
        preparedJson: json,
        dumpStatus: 'Đã sao chép toàn bộ JSON khẩn cấp vào bộ nhớ tạm!',
      });
    } catch (err) {
      this.setState({
        dumpStatus: `Không thể sao chép: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const recentLogs = readCrashLogs().slice(0, 5);

    return (
      <div className="min-h-dvh w-full bg-black text-zinc-100 p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-[360px] rounded-[24px] bg-zinc-900 border border-rose-500/40 p-5 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-extrabold uppercase tracking-wider text-rose-400">
              Chế độ Cứu Hộ Khẩn Cấp (Bulkhead)
            </p>
            <h1 className="text-lg font-extrabold">
              Ứng dụng gặp sự cố hiển thị
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Dữ liệu sổ cái trong bộ nhớ thiết bị vẫn còn nguyên vẹn. Hãy xuất sao lưu khẩn cấp hoặc tải lại trang.
            </p>
          </div>

          <div className="rounded-xl bg-black/60 border border-white/10 p-3 text-[11px] font-mono text-rose-300 break-words">
            {this.state.errorMessage}
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={this.handleEmergencyDump}
              className="w-full min-h-[44px] rounded-2xl bg-emerald-500 text-zinc-950 font-extrabold text-sm cursor-pointer"
            >
              Xuất JSON khẩn cấp (Raw Dump)
            </button>
            <button
              type="button"
              onClick={() => void this.handleCopyEmergencyJson()}
              className="w-full min-h-[44px] rounded-2xl bg-zinc-800/90 text-emerald-300 font-bold text-xs border border-emerald-500/30 cursor-pointer"
            >
              Sao chép JSON vào Clipboard
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-2xl bg-zinc-800 text-white font-bold text-sm border border-white/10 cursor-pointer"
            >
              Tải lại ứng dụng
            </button>
          </div>

          {this.state.dumpStatus && (
            <p className="text-xs text-emerald-400 font-semibold">
              {this.state.dumpStatus}
            </p>
          )}

          {recentLogs.length > 0 && (
            <details className="text-[11px] text-zinc-400">
              <summary className="cursor-pointer font-semibold text-zinc-300">
                Nhật ký lỗi gần nhất ({recentLogs.length})
              </summary>
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto font-mono">
                {recentLogs.map((log, i) => (
                  <div
                    key={i}
                    className="p-2 rounded bg-black/50 border border-white/5"
                  >
                    <div className="text-amber-400">{log.source}</div>
                    <div className="text-zinc-300">{log.message}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      </div>
    );
  }
}

interface WidgetBoundaryProps {
  name: string;
  fallbackSummary?: string;
  children: ReactNode;
}

interface WidgetBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * WidgetErrorBoundary cách ly từng Tab & từng Biểu đồ:
 * Nếu 1 biểu đồ gặp dữ liệu bất thường, các tab và biểu đồ khác vẫn chạy mượt bình thường.
 */
export class WidgetErrorBoundary extends Component<
  WidgetBoundaryProps,
  WidgetBoundaryState
> {
  state: WidgetBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): WidgetBoundaryState {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error) {
    recordCrashLog(`Widget:${this.props.name}`, error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="rounded-[22px] bg-card-bg border border-rose-500/30 p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold text-rose-500">
            Tạm ẩn khối &ldquo;{this.props.name}&rdquo; do lỗi hiển thị
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="text-xs font-bold text-emerald-500 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
        {this.props.fallbackSummary && (
          <p className="text-xs text-text-main font-semibold">
            {this.props.fallbackSummary}
          </p>
        )}
        <p className="text-[11px] text-text-sub font-mono break-all">
          {this.state.message}
        </p>
      </div>
    );
  }
}
