import {
  Component,
  ElementRef,
  ViewEncapsulation,
  afterRenderEffect,
  computed,
  inject,
  input,
} from '@angular/core';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Raw HTML written by the model is shown as text, never rendered.
const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
  },
});

// Links open in a new tab without access to this window.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer nofollow');
  }
});

export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false });
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

/**
 * Renders untrusted Markdown. Output is sanitized by DOMPurify and then
 * again by Angular's built-in [innerHTML] sanitizer.
 */
@Component({
  selector: 'app-markdown',
  standalone: true,
  template: `<div class="markdown-body" [innerHTML]="html()"></div>`,
  styleUrl: './markdown.scss',
  // Generated HTML carries no _ngcontent attributes; styles are scoped under .markdown-body.
  encapsulation: ViewEncapsulation.None,
})
export class Markdown {
  readonly content = input.required<string>();

  protected readonly html = computed(() => renderMarkdown(this.content()));

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterRenderEffect(() => {
      this.html();
      this.decorateCodeBlocks();
    });
  }

  private decorateCodeBlocks(): void {
    const blocks = this.host.nativeElement.querySelectorAll<HTMLPreElement>(
      'pre:not(.code-block)',
    );

    blocks.forEach((pre) => {
      const code = pre.querySelector('code');
      const language =
        code?.className.match(/language-([\w+#-]+)/)?.[1] ?? 'code';

      const header = document.createElement('div');
      header.className = 'code-header';

      const label = document.createElement('span');
      label.textContent = language;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'copy-button';
      button.textContent = 'Copy';
      button.setAttribute('aria-label', `Copy ${language} code`);
      button.addEventListener('click', () =>
        this.copy(code?.textContent ?? '', button),
      );

      header.append(label, button);
      pre.classList.add('code-block');
      pre.before(header);
    });
  }

  private async copy(text: string, button: HTMLButtonElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied!';
    } catch {
      button.textContent = 'Copy failed';
    }
    setTimeout(() => (button.textContent = 'Copy'), 2000);
  }
}
