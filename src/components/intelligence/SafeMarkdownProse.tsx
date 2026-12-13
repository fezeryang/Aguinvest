import React, { useMemo } from 'react';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type InlineMarkdownToken,
  type MarkdownTableAlign,
} from '../../core/markdownBlocks';

function renderInlineTokens(tokens: InlineMarkdownToken[], keyPrefix = 't'): React.ReactNode {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-slate-900 dark:text-slate-100">
            {renderInlineTokens(token.children, key)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic text-slate-800 dark:text-slate-200">
            {renderInlineTokens(token.children, key)}
          </em>
        );
      case 'del':
        return (
          <del key={key} className="text-slate-400 line-through dark:text-slate-500">
            {renderInlineTokens(token.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {token.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-700 underline underline-offset-2 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300"
          >
            {token.label}
          </a>
        );
      case 'text':
      default:
        return <React.Fragment key={key}>{token.value}</React.Fragment>;
    }
  });
}

export const SafeInlineMarkdown: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const tokens = useMemo(() => parseInlineMarkdown(text ?? ''), [text]);
  if (!text) return null;
  if (className) {
    return <span className={className}>{renderInlineTokens(tokens)}</span>;
  }
  return <>{renderInlineTokens(tokens)}</>;
};

function alignClass(align: MarkdownTableAlign | undefined): string {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

export interface SafeMarkdownProseProps {
  content: string;
  className?: string;
}

/**
 * Institutional zero-HTML-injection GFM Markdown renderer for DeepSeek research reports.
 */
export const SafeMarkdownProse: React.FC<SafeMarkdownProseProps> = ({ content, className }) => {
  const blocks = useMemo(() => parseMarkdownBlocks(content ?? ''), [content]);

  if (blocks.length === 0) return null;

  return (
    <div
      className={`space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200 ${className ?? ''}`}
    >
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const headingSize =
              block.level <= 2
                ? 'pt-2.5 text-[13px] font-semibold text-slate-900 dark:text-slate-100'
                : block.level === 3
                  ? 'pt-2 text-xs font-semibold text-slate-900 dark:text-slate-100'
                  : 'pt-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200';
            return (
              <h4 key={idx} className={headingSize}>
                <SafeInlineMarkdown text={block.text} />
              </h4>
            );
          }

          case 'hr':
            return <hr key={idx} className="my-2 border-slate-200 dark:border-slate-800" />;

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="rounded-r-md border-l-2 border-slate-300 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={lIdx} className={lIdx > 0 ? 'mt-1' : undefined}>
                    <SafeInlineMarkdown text={line} />
                  </p>
                ))}
              </blockquote>
            );

          case 'code':
            return (
              <pre
                key={idx}
                className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <code>{block.code}</code>
              </pre>
            );

          case 'table':
            return (
              <div
                key={idx}
                className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800"
              >
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className={`whitespace-nowrap px-3 py-2 font-semibold text-slate-700 dark:text-slate-300 ${alignClass(
                            block.alignments[hIdx],
                          )}`}
                        >
                          <SafeInlineMarkdown text={header} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`px-3 py-2 align-top font-mono tabular-nums text-slate-700 dark:text-slate-300 ${alignClass(
                              block.alignments[cIdx],
                            )}`}
                          >
                            <SafeInlineMarkdown text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'ul':
            return (
              <ul key={idx} className="space-y-1">
                {block.items.map((item, itemIdx) => (
                  <li
                    key={itemIdx}
                    className="flex items-start gap-2"
                    style={item.indent > 0 ? { paddingLeft: `${item.indent * 14}px` } : undefined}
                  >
                    <span className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true">
                      {item.indent > 0 ? '◦' : '·'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <SafeInlineMarkdown text={item.text} />
                    </span>
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol key={idx} className="space-y-1.5">
                {block.items.map((item, itemIdx) => (
                  <li
                    key={itemIdx}
                    className="flex items-start gap-2"
                    style={item.indent > 0 ? { paddingLeft: `${item.indent * 14}px` } : undefined}
                  >
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                      {item.indexLabel}
                    </span>
                    <span className="min-w-0 flex-1">
                      <SafeInlineMarkdown text={item.text} />
                    </span>
                  </li>
                ))}
              </ol>
            );

          case 'paragraph':
          default:
            return (
              <p key={idx} className="leading-relaxed">
                {block.lines.map((line, lIdx) => (
                  <React.Fragment key={lIdx}>
                    {lIdx > 0 && <br />}
                    <SafeInlineMarkdown text={line} />
                  </React.Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
};
