import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { html } from '../src/web/html.ts';

describe('template html', () => {
  test('escapa texto, inclusive em atributos', () => {
    const out = html`<a title="${`"'><b>&`}">${'<i>'}</a>`.toString();
    assert.equal(out, '<a title="&quot;&#39;&gt;&lt;b&gt;&amp;">&lt;i&gt;</a>');
  });

  test('compõe Html e listas sem escapar de novo; omite vazios', () => {
    const items = ['<x>', 2].map((value) => html`<li>${value}</li>`);
    const out = html`<ul>${items}${null}${undefined}${false}</ul>${0}`.toString();
    assert.equal(out, '<ul><li>&lt;x&gt;</li><li>2</li></ul>0');
  });
});
