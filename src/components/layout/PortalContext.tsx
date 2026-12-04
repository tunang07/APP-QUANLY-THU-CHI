import { createContext, useContext } from 'react';

/**
 * Cung cấp container DOM thực tế của khung màn hình iPhone 13 cho mọi Vaul Drawer & Modal
 * để các Bottom Sheet luôn nằm gọn BÊN TRONG khung mô phỏng thay vì tràn ra ngoài body! (trị P1-19)
 */
export const PortalContainerContext = createContext<HTMLElement | null>(null);

export function usePortalContainer(): HTMLElement | undefined {
  return useContext(PortalContainerContext) ?? undefined;
}
