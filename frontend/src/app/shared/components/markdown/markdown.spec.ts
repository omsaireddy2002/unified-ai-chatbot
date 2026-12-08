import { TestBed } from '@angular/core/testing';
import { Markdown, renderMarkdown } from './markdown';

const UNSAFE = [
  '<script>alert(1)</script>',
  '<img src=x onerror="alert(1)">',
  '<svg onload="alert(1)"></svg>',
  '<a href="#" onclick="alert(1)">raw click</a>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '[js](javascript:alert(1))',
  '[mixed](JaVaScRiPt:alert(1))',
  '[encoded](&#106;avascript:alert(1))',
  '[vb](vbscript:msgbox(1))',
  '[data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '![img](javascript:alert(1))',
].join('\n\n');

/** No executable element, no on* handler, no script/data URL on any element (an <img> with its unsafe src stripped is inert). */
function expectInert(root: ParentNode): void {
  expect(root.querySelector('script, iframe, svg, object, embed')).toBeNull();
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name).not.toMatch(/^on/i);
      expect(attr.value).not.toMatch(/^\s*(javascript|vbscript|data):/i);
    }
  });
}

describe('renderMarkdown', () => {
  it('renders supported Markdown', () => {
    const html = renderMarkdown(
      [
        '# H1',
        '## H2',
        '### H3',
        '**bold** and *italic* and `inline`',
        '',
        '* one',
        '* two',
        '',
        '1. first',
        '2. second',
        '',
        '> quote',
        '',
        '---',
        '',
        '[docs](https://angular.dev)',
        '',
        '| A | B |',
        '|---|---|',
        '| 1 | 2 |',
        '',
        '```ts',
        'const x = 1;',
        '```',
      ].join('\n'),
    );

    for (const tag of [
      '<h1>', '<h2>', '<h3>', '<strong>bold</strong>', '<em>italic</em>',
      '<code>inline</code>', '<ul>', '<ol>', '<blockquote>', '<hr>', '<table>',
      'class="language-ts"',
    ]) {
      expect(html).toContain(tag);
    }
    expect(html).toContain('href="https://angular.dev"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('never renders raw HTML, event handlers or unsafe URLs', () => {
    const html = renderMarkdown(UNSAFE);
    expectInert(new DOMParser().parseFromString(html, 'text/html'));
    // Raw HTML is shown as text instead of being rendered.
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('Markdown component', () => {
  it('stays inert after DOMPurify and Angular [innerHTML] sanitization', async () => {
    const fixture = TestBed.createComponent(Markdown);
    fixture.componentRef.setInput('content', UNSAFE);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expectInert(el);
    expect(el.textContent).toContain('<script>alert(1)</script>');
  });

  it('adds a language label and working copy button to code blocks', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const fixture = TestBed.createComponent(Markdown);
    fixture.componentRef.setInput('content', '```ts\nconst x = 1;\n```');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.code-header span')?.textContent).toBe('ts');

    const button = el.querySelector<HTMLButtonElement>('.copy-button')!;
    button.click();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith('const x = 1;\n');
    expect(button.textContent).toBe('Copied!');
  });
});
