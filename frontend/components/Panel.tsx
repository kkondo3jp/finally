import type { ReactNode } from 'react';

interface PanelProps {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function Panel({ title, meta, children, className = '', bodyClassName = '' }: PanelProps) {
  return (
    <section className={`flex h-full min-h-0 min-w-0 flex-col bg-panel ${className}`}>
      <header className="flex h-8 shrink-0 items-center justify-between gap-3 border-b border-rule px-3">
        <h2 className="eyebrow truncate">{title}</h2>
        {meta ? (
          <div className="flex shrink-0 items-center gap-3 whitespace-nowrap text-[10px] text-faint">
            {meta}
          </div>
        ) : null}
      </header>
      <div className={`min-h-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}
