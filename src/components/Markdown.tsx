import { useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@/utils';
import { useT } from '@/hooks/useT';

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  pwsh: 'powershell',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  yml: 'yaml',
  md: 'markdown',
  cs: 'csharp',
  cpp: 'cpp',
  'c++': 'cpp',
  html: 'xml',
  svg: 'xml',
  vue: 'xml',
  jsonc: 'json',
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const lang = LANG_ALIASES[language.toLowerCase()] || language.toLowerCase();
  const html = useMemo(() => {
    try {
      if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      if (code.length < 16000) return hljs.highlightAuto(code).value;
    } catch {
      /* fall through */
    }
    return escapeHtml(code);
  }, [code, lang]);

  const onCopy = async () => {
    const ok = await copyText(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{lang || 'text'}</span>
        <button type="button" className="code-copy" onClick={() => void onCopy()}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? t('common.copied') : t('common.copy')}</span>
        </button>
      </div>
      <pre className="code-pre">
        <code className={`hljs language-${lang || 'text'}`} dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}

function extractCodeChild(children: ReactNode): { code: string; className: string } {
  const child = Array.isArray(children) ? children[0] : children;
  if (child && typeof child === 'object' && 'props' in child) {
    const props = (child as { props?: { children?: ReactNode; className?: string } }).props || {};
    const raw = props.children;
    const code = Array.isArray(raw) ? raw.map(String).join('') : String(raw ?? '').replace(/\n$/, '');
    return { code, className: props.className || '' };
  }
  return { code: String(children ?? '').replace(/\n$/, ''), className: '' };
}

export function Markdown({ content }: { content: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            const { code, className } = extractCodeChild(children);
            const match = /language-([\w+#-]+)/.exec(className);
            return <CodeBlock code={code} language={match?.[1] || 'text'} />;
          },
          code({ className, children }) {
            if (className && /language-/.test(className)) {
              return <code className={className}>{children}</code>;
            }
            return <code className="inline-code">{children}</code>;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                onClick={(e) => {
                  e.preventDefault();
                  if (href && /^https?:\/\//i.test(href)) void window.somo.app.openExternal(href);
                }}
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="table-wrap">
                <table>{children}</table>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
