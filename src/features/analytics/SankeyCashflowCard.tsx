import { useMemo } from 'react';
import { sankey, sankeyLinkHorizontal } from 'd3-sankey';
import { Card } from '@/components/ui/card';
import type { SankeyGraphData } from '@/lib/finance/analyticsEngine';
import { formatVND } from '@/lib/finance/formatVND';

interface SankeyCashflowCardProps {
  graph: SankeyGraphData | null;
  privacyMode: boolean;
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

/**
 * Biểu đồ Dòng Chảy Tiền Tệ (Sankey Cashflow Diagram) dùng d3-sankey:
 * Nguồn thu (Gia đình, Gia sư, Học bổng) -> Tổng quỹ -> Các nhánh chi tiêu & Tiết kiệm.
 */
export function SankeyCashflowCard({
  graph,
  privacyMode,
}: SankeyCashflowCardProps) {
  const layout = useMemo(() => {
    if (!graph || graph.nodes.length < 2 || graph.links.length === 0) {
      return null;
    }

    const width = 342;
    const height = 235;

    const generator = sankey<SNode, SLink>()
      .nodeWidth(10)
      .nodePadding(14)
      .extent([
        [4, 10],
        [width - 4, height - 10],
      ]);

    const clonedNodes = graph.nodes.map((n) => ({ ...n }));
    const clonedLinks = graph.links.map((l) => ({ ...l }));

    return {
      width,
      height,
      ...generator({ nodes: clonedNodes, links: clonedLinks }),
    };
  }, [graph]);

  if (!layout) return null;

  const linkPath = sankeyLinkHorizontal();

  return (
    <Card className="p-4 space-y-3">
      <div>
        <h2 className="text-sm font-bold text-text-main">
          Dòng chảy tiền tệ (Sankey Cashflow)
        </h2>
        <p className="text-[11px] text-text-dim">
          Hành trình tiền đi từ nguồn thu tới từng nhóm chi &amp; tích lũy
        </p>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full h-auto overflow-visible"
        >
          {/* Các dải lụa nối dòng tiền */}
          <g fill="none">
            {layout.links.map((link, idx) => {
              const d = linkPath(link as never);
              if (!d) return null;
              return (
                <path
                  key={idx}
                  d={d}
                  stroke={link.color}
                  strokeOpacity={0.35}
                  strokeWidth={Math.max(2, (link.width ?? 2))}
                  className="transition-opacity hover:stroke-opacity-65"
                />
              );
            })}
          </g>

          {/* Các cột Node + Nhãn thông minh */}
          <g>
            {layout.nodes.map((node) => {
              const x0 = node.x0 ?? 0;
              const x1 = node.x1 ?? 0;
              const y0 = node.y0 ?? 0;
              const y1 = node.y1 ?? 0;
              const nodeHeight = Math.max(6, y1 - y0);
              const isLeft = x0 < layout.width * 0.35;
              const isRight = x0 > layout.width * 0.65;

              const labelX = isLeft ? x1 + 6 : isRight ? x0 - 6 : (x0 + x1) / 2;
              const anchor = isLeft ? 'start' : isRight ? 'end' : 'middle';
              const labelY = (y0 + y1) / 2;

              return (
                <g key={node.id}>
                  <rect
                    x={x0}
                    y={y0}
                    width={Math.max(8, x1 - x0)}
                    height={nodeHeight}
                    rx={4}
                    fill={node.color}
                  />
                  <text
                    x={labelX}
                    y={isLeft || isRight ? labelY - 4 : y0 - 6}
                    textAnchor={anchor}
                    className="fill-current text-text-main text-[9.5px] font-bold"
                  >
                    {node.name}
                  </text>
                  {(isLeft || isRight) && (
                    <text
                      x={labelX}
                      y={labelY + 8}
                      textAnchor={anchor}
                      className="fill-current text-text-dim text-[8.5px] font-semibold tabular-money"
                    >
                      {privacyMode
                        ? '•••'
                        : formatVND(node.amount, { compact: true })}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </Card>
  );
}
