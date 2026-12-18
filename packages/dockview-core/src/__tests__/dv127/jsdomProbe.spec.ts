import { addStyles } from '../../dom';

/** DV-127 probe: what jsdom and addStyles actually do today. */
describe('DV-127 jsdom/addStyles probe', () => {
    afterEach(() => {
        document.head.innerHTML = '';
    });

    test('env', () => {
        const out: Record<string, unknown> = {
            MutationObserver: typeof MutationObserver,
            CSSStyleSheetCtor: (() => {
                try {
                    const s = new CSSStyleSheet();
                    return typeof (s as any).replaceSync;
                } catch (e) {
                    return 'throws ' + String(e);
                }
            })(),
            adoptedStyleSheets: 'adoptedStyleSheets' in document,
        };
        console.log(JSON.stringify(out));
    });

    test('style media attribute is dropped by addStyles (rules then apply unconditionally)', () => {
        const style = document.createElement('style');
        style.media = 'print';
        style.textContent = '.p { color: red; }';
        document.head.appendChild(style);
        const target = document.implementation.createHTMLDocument('t');
        addStyles(target, document.styleSheets);
        const copies = Array.from(target.head.querySelectorAll('style'));
        expect(copies).toHaveLength(1);
        expect(copies[0].getAttribute('media')).toBeNull();
        // jsdom has no CSSStyleSheet.media; the source <style media> is the evidence
    });

    test('disabled sheet is copied enabled', () => {
        const style = document.createElement('style');
        style.textContent = '.d { color: red; }';
        document.head.appendChild(style);
        style.sheet!.disabled = true;
        expect(document.styleSheets.length).toBe(1);
        const target = document.implementation.createHTMLDocument('t');
        addStyles(target, document.styleSheets);
        expect(target.head.querySelectorAll('style')).toHaveLength(1);
    });

    test('one <style> per rule; insertRule state is captured at copy time', () => {
        const style = document.createElement('style');
        style.textContent = '.a { color: red; } .b { color: blue; }';
        document.head.appendChild(style);
        style.sheet!.insertRule('.c { color: green; }', 2);
        expect(style.textContent).not.toContain('.c'); // CSSOM-only rule
        const target = document.implementation.createHTMLDocument('t');
        addStyles(target, document.styleSheets);
        const texts = Array.from(target.head.querySelectorAll('style')).map(
            (s) => s.textContent
        );
        expect(texts).toHaveLength(3);
        expect(texts[2]).toContain('.c');
    });

    test('textContent edit replaces the sheet (new CSSStyleSheet object)', () => {
        const style = document.createElement('style');
        style.textContent = '.a { color: red; }';
        document.head.appendChild(style);
        const before = style.sheet;
        style.textContent = '.a { color: blue; }';
        expect(style.sheet).not.toBe(before);
    });

    test('MutationObserver sees style add, text edit, removal; not insertRule', async () => {
        const records: string[] = [];
        const mo = new MutationObserver((list) => {
            for (const r of list) records.push(r.type);
        });
        mo.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['media', 'disabled', 'href', 'rel'],
        });
        const style = document.createElement('style');
        style.textContent = '.a{}';
        document.head.appendChild(style);
        await Promise.resolve();
        expect(records).toEqual(['childList']);
        records.length = 0;
        style.sheet!.insertRule('.b{}', 0);
        await Promise.resolve();
        expect(records).toEqual([]);
        (style.firstChild as Text).data = '.z{}';
        await Promise.resolve();
        expect(records).toEqual(['characterData']);
        records.length = 0;
        style.remove();
        await Promise.resolve();
        expect(records).toEqual(['childList']);
        mo.disconnect();
    });

    test('a <link> not yet loaded: in styleSheets?', () => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'http://localhost/never.css';
        document.head.appendChild(link);
        console.log(
            'link.sheet',
            link.sheet === null ? 'null' : typeof link.sheet,
            'styleSheets.length',
            document.styleSheets.length
        );
    });

    test('@import in inline sheet is copied as its own <style>', () => {
        const style = document.createElement('style');
        style.textContent = '@import url("x.css"); .a { color: red; }';
        document.head.appendChild(style);
        const target = document.implementation.createHTMLDocument('t');
        addStyles(target, document.styleSheets);
        const texts = Array.from(target.head.querySelectorAll('style')).map(
            (s) => s.textContent
        );
        console.log('import copy', JSON.stringify(texts));
    });
});
