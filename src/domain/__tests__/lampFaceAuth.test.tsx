import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDb, prodDb } from '@/db/v2/database';
import { AppLockGuard } from '@/features/security/AppLockGuard';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

describe('Interactive Lamp & Face-First Auth Gate (VibeVí Integration)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    await prodDb.delete();
    await demoDb.delete();
    await useLedgerStore.getState().hydrate('prod');
    useUIStore.getState().resetEphemeralState();
    useUIStore.getState().setAppUnlocked(false);
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Khóa cứng sau 5 lần quét khuôn mặt thất bại: đóng overlay, khóa nút Face ID, hiện thông báo bảo mật và auto-focus ô mật khẩu', async () => {
    render(
      <AppLockGuard>
        <div data-testid="protected-content">Nội dung VibeVí</div>
      </AppLockGuard>
    );

    // Chờ timer tự kích hoạt Face-First (220ms)
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // Giữ nguyên children mounted (P0-03)
    expect(screen.getByTestId('protected-content')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Quét khuôn mặt Face ID' })).toBeTruthy();

    // Bấm "✕ Quét thất bại" 5 lần liên tiếp
    for (let i = 1; i <= 5; i++) {
      const failBtn = screen.getByRole('button', { name: /Quét thất bại/i });
      fireEvent.click(failBtn);
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
    }

    // 1. Overlay quét khuôn mặt tự động đóng
    expect(
      screen.queryByRole('region', { name: 'Quét khuôn mặt Face ID' })
    ).toBeNull();

    // 2. Nút Face ID góc trên bên phải bị vô hiệu hóa & gắn trạng thái khóa
    const faceTrigger = document.getElementById(
      'lamp-face-id-trigger'
    ) as HTMLButtonElement | null;
    expect(faceTrigger).not.toBeNull();
    expect(faceTrigger?.disabled).toBe(true);
    expect(faceTrigger?.className).toContain('is-locked');

    // 3. Hiển thị chính xác thông báo bảo mật bắt buộc
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(
      'Bạn đã quét khuôn mặt thất bại 5 lần. Vui lòng nhập mật khẩu để xác minh danh tính.'
    );

    // 4. Ô nhập mật khẩu tồn tại và nhận focus sau rAF
    await act(async () => {
      vi.advanceTimersByTime(50);
    });
    const pwdInput = document.getElementById(
      'lamp-password-input'
    ) as HTMLInputElement | null;
    expect(pwdInput).not.toBeNull();
    expect(document.activeElement).toBe(pwdInput);
  });

  it('Điền nhanh tài khoản Demo & đăng nhập bằng mật khẩu mở khóa VibeVí và đặt lại bộ đếm khóa', async () => {
    vi.useRealTimers();
    window.sessionStorage.setItem('vibevi_face_failed_attempts_v1', '5');

    render(
      <AppLockGuard>
        <div data-testid="protected-content">Nội dung VibeVí</div>
      </AppLockGuard>
    );

    // Bấm "Điền nhanh"
    const quickBtn = screen.getByRole('button', { name: /Điền nhanh/i });
    fireEvent.click(quickBtn);

    const userInput = document.getElementById(
      'lamp-username-input'
    ) as HTMLInputElement;
    const pwdInput = document.getElementById(
      'lamp-password-input'
    ) as HTMLInputElement;
    expect(userInput.value).toBe('tuananh@vibevi.vn');
    expect(pwdInput.value).toBe('VibeVi@2026');

    // Gửi biểu mẫu đăng nhập (chờ async WebCrypto SHA-256 hoàn tất)
    const submitBtn = screen.getByRole('button', { name: /Sign In/i });
    fireEvent.click(submitBtn);

    await vi.waitFor(() => {
      expect(useUIStore.getState().appUnlocked).toBe(true);
    });
    expect(
      window.sessionStorage.getItem('vibevi_face_failed_attempts_v1')
    ).toBeNull();
  });

  it('Công tắc kéo dây đèn bàn bật/tắt làm tối form mượt mà', async () => {
    render(
      <AppLockGuard>
        <div>VibeVí</div>
      </AppLockGuard>
    );

    const dialog = screen.getByRole('dialog', { name: 'Mở khóa VibeVí' });
    expect(dialog.className).toContain('is-lamp-on');

    const switchBtn = screen.getByRole('button', {
      name: /Đèn đang bật — Kéo dây để tắt/i,
    });
    fireEvent.click(switchBtn);
    await act(async () => {
      vi.advanceTimersByTime(150);
    });

    expect(dialog.className).toContain('is-lamp-off');
  });
});
