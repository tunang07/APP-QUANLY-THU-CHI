import { useMemo, useState } from 'react';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { sankey, sankeyLinkHorizontal } from 'd3-sankey';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Card } from '@/components/ui/card';
import type { SankeyGraphData } from '@/domain/finance/cycleAnalytics';
import { useMoney } from '@/hooks/useMoney';

interface SankeyCashflowCardProps {
  graph: SankeyGraphData | null;
}

interface SNode {
  id: string;
  name: string;
  color: string;
  amount: number;
}

interface SLink {
  source: number;
  target: number;
  value: number;
  color: string;
}

function truncateLabel(name: string, maxChars = 15): string {
  const chars = Array.from(name);
  if (chars.length <= maxChars) return name;
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

/**
 * Thuật toán đẩy nhãn 1D (Label Relaxation):
 * Bảo đảm mọi cặp nhãn 2 dòng trong cùng cột cách nhau tối thiểu `minGap = 26px`
 * và nằm gọn trong [topBound, bottomBound] -> 0 cặp nhãn Sankey đè nhau!
 */
function relaxLabelPositions(
  items: Array<{ id: string; rawY: number }>,
  minGap: number,
  topBound: number,
  bottomBound: number
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY);
  const ys = sorted.map((it) => Math.max(topBound, Math.min(bottomBound, it.rawY)));

  for (let pass = 0; pass < 6; pass++) {
    // Quét từ trên xuống dưới
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] - ys[i - 1] < minGap) {
        ys[i] = ys[i - 1] + minGap;
      }
    }
    // Kẹp đáy và quét ngược từ dưới lên trên
    if (ys.length > 0 && ys[ys.length - 1] > bottomBound) {
      ys[ys.length - 1] = bottomBound;
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i + 1] - ys[i] < minGap) {
          ys[i] = ys[i + 1] - minGap;
        }
      }
    }
    // Kẹp đỉnh lần cuối
    if (ys.length > 0 && ys[0] < topBound) {
      ys[0] = topBound;
      for (let i = 1; i < ys.length; i++) {
        if (ys[i] - ys[i - 1] < minGap) {
          ys[i] = ys[i - 1] + minGap;
        }
      }
    }
  }

  const out = new Map<string, number>();
  sorted.forEach((it, idx) => out.set(it.id, ys[idx]));
  return out;
}

export function SankeyCashflowCard({ graph }: SankeyCashflowCardProps) {
  const { formatMoney } = useMoney();
  const [restExpanded, setRestExpanded] = useState(false);

  const layout = useMemo(() => {
    if (!graph || graph.nodes.length < 2 || graph.links.length === 0) {
      return null;
    }

    const leftCount = graph.nodes.filter((n) => n.id.startsWith('in_')).length;
    const rightCount = graph.nodes.filter((n) => n.id.startsWith('out_')).length;
    const maxColCount = Math.max(leftCount, rightCount, 3);

    const width = 342;
    const height = Math.max(264, maxColCount * 38 + 40);

    const generator = sankey<SNode, SLink>()
      .nodeWidth(10)
      .nodePadding(16)
      .extent([
        [4, 22],
        [width - 4, height - 18],
      ]);

    const clonedNodes = graph.nodes.map((n) => ({ ...n }));
    const clonedLinks = graph.links.map((l) => ({ ...l }));
    const computed = generator({ nodes: clonedNodes, links: clonedLinks });

    const leftItems: Array<{ id: string; rawY: number }> = [];
    const rightItems: Array<{ id: string; rawY: number }> = [];

    for (const node of computed.nodes) {
      const x0 = node.x0 ?? 0;
      const y0 = node.y0 ?? 0;
      const y1 = node.y1 ?? 0;
      const midY = (y0 + y1) / 2;
      if (x0 < width * 0.35) leftItems.push({ id: node.id, rawY: midY });
      else if (x0 > width * 0.65) rightItems.push({ id: node.id, rawY: midY });
    }

    const minGap = 26;
    const leftLabelY = relaxLabelPositions(leftItems, minGap, 18, height - 16);
    const rightLabelY = relaxLabelPositions(rightItems, minGap, 18, height - 16);

    return {
      width,
      height,
      nodes: computed.nodes,
      links: computed.links,
      leftLabelY,
      rightLabelY,
    };
  }, [graph]);

  if (!layout) return null;

  const linkPath = sankeyLinkHorizontal<SNode, SLink>();
  const groupedRest = graph?.groupedRestItems ?? [];

  return (
    <Card className="p-4 space-y-3" data-testid="sankey-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Dòng chảy tiền tệ (Sankey Cashflow)
          </h2>
          <p className="text-[11px] text-text-dim">
            Top 6 nhánh chi lớn nhất • Cân bằng 2 vế Thu → Tổng quỹ → Chi &amp; Tích lũy
          </p>
        </div>
        {groupedRest.length > 0 && (
          <button
            type="button"
            onClick={() => setRestExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-elevated-bg border border-subtle-border px-2.5 py-1 text-[11px] font-bold text-text-sub shrink-0 cursor-pointer"
          >
            Khác ({groupedRest.length})
            {restExpanded ? <CaretUp size={12} /> : <CaretDown size={12} />}
          </button>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg
          data-testid="sankey-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full h-auto overflow-visible"
        >
          <g fill="none">
            {layout.links.map((link, idx) => {
              const d = linkPath(link);
              if (!d) return null;
              return (
                <path
                  key={idx}
                  d={d}
                  stroke={link.color}
                  strokeOpacity={0.34}
                  strokeWidth={Math.max(2, link.width ?? 2)}
                />
              );
            })}
          </g>

          <g>
            {layout.nodes.map((node) => {
              const x0 = node.x0 ?? 0;
              const x1 = node.x1 ?? 0;
              const y0 = node.y0 ?? 0;
              const y1 = node.y1 ?? 0;
              const nodeHeight = Math.max(6, y1 - y0);
              const isLeft = x0 < layout.width * 0.35;
              const isRight = x0 > layout.width * 0.65;
              const isRestNode = node.id === 'out_rest' && groupedRest.length > 0;

              const labelX = isLeft ? x1 + 7 : isRight ? x0 - 7 : (x0 + x1) / 2;
              const anchor = isLeft ? 'start' : isRight ? 'end' : 'middle';
              const relaxedY = isLeft
                ? layout.leftLabelY.get(node.id) ?? (y0 + y1) / 2
                : isRight
                  ? layout.rightLabelY.get(node.id) ?? (y0 + y1) / 2
                  : y0 - 7;

              return (
                <g
                  key={node.id}
                  onClick={
                    isRestNode ? () => setRestExpanded((v) => !v) : undefined
                  }
                  className={isRestNode ? 'cursor-pointer' : undefined}
                >
                  <rect
                    x={x0}
                    y={y0}
                    width={Math.max(8, x1 - x0)}
                    height={nodeHeight}
                    rx={4}
                    fill={node.color}
                  />
                  <g
                    data-sankey-label={isLeft ? 'left' : isRight ? 'right' : 'hub'}
                    data-node-id={node.id}
                  >
                    <text
                      x={labelX}
                      y={isLeft || isRight ? relaxedY - 2 : relaxedY}
                      textAnchor={anchor}
                      style={{
                        paintOrder: 'stroke',
                        stroke: 'var(--bg-card)',
                        strokeWidth: 3,
                        strokeLinejoin: 'round',
                      }}
                      className="fill-current text-text-main text-[10px] font-bold"
                    >
                      {truncateLabel(node.name, isLeft || isRight ? 15 : 18)}
                    </text>
                    {(isLeft || isRight) && (
                      <text
                        x={labelX}
                        y={relaxedY + 9.5}
                        textAnchor={anchor}
                        style={{
                          paintOrder: 'stroke',
                          stroke: 'var(--bg-card)',
                          strokeWidth: 3,
                          strokeLinejoin: 'round',
                        }}
                        className="fill-current text-text-sub text-[9.5px] font-semibold tabular-money"
                      >
                        {formatMoney(node.amount, { compact: true })}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Chi tiết mở rộng cho nhánh "Khác (N mục)" khi chạm vào */}
      {restExpanded && groupedRest.length > 0 && (
        <div className="pt-2 border-t border-subtle-border space-y-1.5">
          <p className="text-[11px] font-bold text-text-sub">
            Chi tiết nhóm &ldquo;Khác&rdquo; ({groupedRest.length} danh mục):
          </p>
          {groupedRest.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-elevated-bg"
            >
              <span className="text-text-main font-semibold truncate">
                {item.icon} {item.name}
              </span>
              <MoneyDisplay
                amount={item.amount}
                compact
                className="font-bold text-text-main shrink-0"
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
