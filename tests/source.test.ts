import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scanSource, sourceKind } from '../src/source.js';

describe('scanSource', () => {
  it('flags hardcoded Arabic and English UI text in TSX', () => {
    const code = [
      'export function Card() {',
      '  // تعليق عربي لا يجب التبليغ عنه',
      '  return (',
      '    <div>',
      '      <h1>أهلاً بك</h1>',
      '      <p>Order summary</p>',
      '      <input placeholder="Enter email" />',
      '    </div>',
      '  );',
      '}'
    ].join('\n');

    const hits = scanSource(code, 'src/Card.tsx', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line]),
      [
        ['source/hardcoded-arabic', 5],
        ['source/hardcoded-text', 6],
        ['source/hardcoded-text', 7]
      ]
    );
  });

  it('honors inline ignore comments and allowText', () => {
    const code = [
      'export function Nav() {',
      '  return (',
      '    <nav>',
      '      <span>Acme Corp</span>',
      '      {/* bidi-guard-ignore-next-line */}',
      '      <p>نص مستثنى</p>',
      '      <p>Allowed inline</p> // bidi-guard-ignore',
      '    </nav>',
      '  );',
      '}'
    ].join('\n');

    const hits = scanSource(code, 'src/Nav.tsx', { allowText: ['Acme Corp'] });
    assert.equal(hits.length, 0);
  });

  it('skips test files, declaration files, and script/style blocks in HTML', () => {
    assert.equal(sourceKind('src/Card.test.tsx'), undefined);
    assert.equal(sourceKind('src/types.d.ts'), undefined);
    assert.equal(sourceKind('__tests__/foo.tsx'), undefined);

    const html = [
      '<html>',
      '<style>.btn { color: red; }</style>',
      '<script>const label = "Not UI";</script>',
      '<body><p>Visible copy</p></body>',
      '</html>'
    ].join('\n');
    const hits = scanSource(html, 'views/page.html', { allowText: [] });
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.line, 4);
  });

  it('supports Laravel Blade templates and ignores Blade comments', () => {
    const blade = [
      '{{-- تعليق بليد --}}',
      '<h1>{{ __("messages.title") }}</h1>',
      '<button>اطلب الآن</button>'
    ].join('\n');
    const hits = scanSource(blade, 'resources/views/home.blade.php', { allowText: [] });
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.ruleId, 'source/hardcoded-arabic');
    assert.equal(hits[0]?.line, 3);
  });

  it('supports Twig templates and ignores comments, expressions, and block tags', () => {
    assert.deepEqual(sourceKind('templates/home.html.twig'), { script: false, markup: true, ext: 'twig' });

    const twig = [
      '{# تعليق تجريبي #}',
      '<h1>{{ "messages.title"|trans }}</h1>',
      '{% if user %}',
      '  <button>اطلب الآن</button>',
      '{% endif %}',
      '<p>Order summary</p>',
      '<input placeholder="{{ \'form.email\'|trans }}" />',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>'
    ].join('\n');
    const hits = scanSource(twig, 'templates/home.html.twig', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line]),
      [
        ['source/hardcoded-arabic', 4],
        ['source/hardcoded-text', 6]
      ]
    );

    const clean = [
      '{# تعليق بالعربية #}',
      '{% set greeting = \'مرحبا\' %}',
      '<h1>{{ \'hero.title\'|trans }}</h1>',
      '{% if user %}<p>{{ \'hero.subtitle\'|trans }}</p>{% endif %}'
    ].join('\n');
    assert.equal(scanSource(clean, 'templates/clean.twig', { allowText: [] }).length, 0);
  });

  it('supports Handlebars templates and ignores comments and expressions', () => {
    assert.deepEqual(sourceKind('views/home.hbs'), { script: false, markup: true, ext: 'hbs' });
    assert.deepEqual(sourceKind('views/partials/Card.HBS'), { script: false, markup: true, ext: 'hbs' });

    const hbs = [
      '{{!-- تعليق تجريبي {{t "x"}} --}}',
      '{{! short comment with مرحبا }}',
      '<h1>{{t "messages.title"}}</h1>',
      '{{#if user}}',
      '  <button>اطلب الآن</button>',
      '{{/if}}',
      '<p>Order summary</p>',
      '<input placeholder="{{t \'form.email\'}}" />',
      '<div>{{{body}}}</div>',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>'
    ].join('\n');
    const hits = scanSource(hbs, 'views/home.hbs', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line, h.column]),
      [
        ['source/hardcoded-arabic', 5, 11],
        ['source/hardcoded-text', 7, 4]
      ]
    );

    const clean = [
      '{{!-- تعليق بالعربية --}}',
      '{{#each items as |item|}}<li>{{t item.label}}</li>{{/each}}',
      '<h1>{{t "hero.title"}}</h1>',
      '{{#if user}}<p>{{t "hero.subtitle" name=user.name}}</p>{{else}}{{> login-form}}{{/if}}',
      '{{{t "hero.html"}}}'
    ].join('\n');
    assert.equal(scanSource(clean, 'views/clean.hbs', { allowText: [] }).length, 0);
  });

  it('supports Nunjucks templates and ignores comments, expressions, and tags', () => {
    assert.deepEqual(sourceKind('src/_includes/layout.njk'), { script: false, markup: true, ext: 'njk' });
    assert.deepEqual(sourceKind('src/index.html.NJK'), { script: false, markup: true, ext: 'njk' });

    const njk = [
      '{# تعليق تجريبي {{ "x" | t }} #}',
      '<h1>{{ "messages.title" | t }}</h1>',
      '{%- if user -%}',
      '  <button>اطلب الآن</button>',
      '{%- endif %}',
      '<p>Order summary</p>',
      '<input placeholder="{{ \'form.email\' | t }}" />',
      '{% set note = "مرحبا" %}<span>{{ note }}</span>',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>'
    ].join('\n');
    const hits = scanSource(njk, 'src/_includes/layout.njk', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line, h.column]),
      [
        ['source/hardcoded-arabic', 4, 11],
        ['source/hardcoded-text', 6, 4]
      ]
    );

    const clean = [
      '{# تعليق بالعربية #}',
      '{% for item in items %}<li>{{ item.label | t }}</li>{% endfor %}',
      '<h1>{{ \'hero.title\' | t }}</h1>',
      '{% if user %}<p>{{ "hero.subtitle" | t({ name: user.name }) }}</p>{% else %}{% include "login.njk" %}{% endif %}',
      '{%- macro icon(name) -%}<i>{{ name }}</i>{%- endmacro %}'
    ].join('\n');
    assert.equal(scanSource(clean, 'src/clean.njk', { allowText: [] }).length, 0);
  });

  it('recognizes Jinja2 suffixes and flags only visible copy with preserved positions', () => {
    const jinja = [
      '{#- تعليق {{ "example" }} -#}',
      '<h1>{{- _("عنوان") -}}</h1>',
      '{%- if user -%}',
      '  <button>اطلب الآن</button>',
      '{%- endif -%}',
      '<p>Order summary</p>',
      '<input placeholder="{{ _(\'Email address\') }}" />',
      '<script>const label = "مرحبا";</script>',
      '<style>.label::before { content: "نص"; }</style>',
      '<input title="Enter name" />',
      '{% set note = "مرحبا" %}<span>{{ note }}</span>',
      '{# multi-line comment',
      'نص داخل تعليق #}',
      '<p>Visible copy</p>'
    ].join('\n');

    for (const suffix of ['jinja', 'jinja2', 'j2', 'JINJA2']) {
      const path = `templates/home.html.${suffix}`;
      assert.deepEqual(sourceKind(path), { script: false, markup: true, ext: 'jinja2' });
      assert.deepEqual(
        scanSource(jinja, path, { allowText: [] }).map((h) => [h.ruleId, h.line, h.column]),
        [
          ['source/hardcoded-arabic', 4, 11],
          ['source/hardcoded-text', 6, 4],
          ['source/hardcoded-text', 10, 8],
          ['source/hardcoded-text', 14, 4]
        ]
      );
    }
    assert.equal(sourceKind('tests/example.j2'), undefined);
  });

  it('skips Jinja2 expressions, statements, comments and quoted delimiters', () => {
    const clean = [
      '{# <p>Hidden example</p> مرحبا #}',
      '{%- set note = "%} نص" -%}',
      '<div>{{- _("}} نص") -}}</div>',
      '<div>{{ {"label": "مرحبا"}}}</div>',
      '<p>{{- _("مرحبا\\\" ونص") -}}</p>',
      '<p>{{ _("hello {# not a comment #}") }}</p>',
      '<input title="{{ _(\'name\') }}" />',
      '{% for item in items %}<li>{{ item.label }}</li>{% endfor %}',
      '{% if user %}<p>{{ user.name }}</p>{% endif %}',
      '<script><p>Not markup</p> "نص"</script>',
      '<style>.a{content:"مرحبا"}</style>'
    ].join('\n');
    assert.deepEqual(scanSource(clean, 'templates/clean.j2', { allowText: [] }), []);
  });

  it('preserves columns after Jinja2 tags and scans ordinary markup normally', () => {
    const line = '{% if user %}<p>Visible text</p>{% endif %}';
    const hits = scanSource(line, 'templates/home.jinja', { allowText: [] });
    assert.deepEqual(hits.map((h) => [h.line, h.column]), [[1, line.indexOf('Visible') + 1]]);
    assert.equal(scanSource('<p>مرحبا</p>', 'templates/home.html', { allowText: [] }).length, 1);
  });

  it('supports EJS templates and ignores comments, tags, and script/style blocks', () => {
    assert.deepEqual(sourceKind('views/home.ejs'), { script: false, markup: true, ext: 'ejs' });
    assert.deepEqual(sourceKind('views/partials/Card.EJS'), { script: false, markup: true, ext: 'ejs' });

    const ejs = [
      '<%# تعليق تجريبي don\'t scan "مرحبا" -%>',
      '<h1><%= t("messages.title") %></h1>',
      '<%_ if (user) { _%>',
      '  <button>اطلب الآن</button>',
      '<% } -%>',
      '<p>Order summary</p>',
      '<input placeholder="<%= t(\'form.email\') %>" />',
      '<%- include("partials/footer", { note: "مرحبا %> هنا" }) -%>',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>',
      '<style>.title::after { content: "مرحبا"; }</style>'
    ].join('\n');
    const hits = scanSource(ejs, 'views/home.ejs', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line, h.column]),
      [
        ['source/hardcoded-arabic', 4, 11],
        ['source/hardcoded-text', 6, 4]
      ]
    );

    const clean = [
      '<%# تعليق بالعربية don\'t report %>',
      '<% items.forEach((item) => { %><li><%= t(item.label) %></li><% }) %>',
      '<h1><%= t("hero.title", { tag: "a%>b" }) %></h1>',
      '<% const single = \'x%>y\'; const tpl = `z%>w`; // don\'t trip on apostrophe %>',
      '<%\n  const multi = "مرحبا";\n-%>',
      '<% if (user) { %><p><%- t("hero.subtitle", { name: user.name }) %></p><% } %>',
      '<p><%%= t("literal.tag") %></p>',
      '<script>const s = "مرحبا";</script>',
      '<style>.a { content: "نص"; }</style>'
    ].join('\n');
    assert.equal(scanSource(clean, 'views/clean.ejs', { allowText: [] }).length, 0);
  });

  it('supports Liquid templates and ignores comments, tags, expressions, and script/style blocks', () => {
    assert.deepEqual(sourceKind('sections/hero.liquid'), { script: false, markup: true, ext: 'liquid' });
    assert.deepEqual(sourceKind('snippets/Card.LIQUID'), { script: false, markup: true, ext: 'liquid' });

    const liquid = [
      '{% comment %} تعليق تجريبي {{ "x" | t }} <p>Ignored</p> {% endcomment %}',
      '<h1>{{ "sections.hero.title" | t }}</h1>',
      '{%- if customer -%}',
      '  <button>اطلب الآن</button>',
      '{%- endif -%}',
      '<p>Order summary</p>',
      '<input placeholder="{{ \'form.email\' | t }}" />',
      '{%- assign label = "مرحبا %} هنا" -%}',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>',
      '<style>.title::after { content: "مرحبا"; }</style>'
    ].join('\n');
    const hits = scanSource(liquid, 'sections/hero.liquid', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line, h.column]),
      [
        ['source/hardcoded-arabic', 4, 11],
        ['source/hardcoded-text', 6, 4]
      ]
    );

    const clean = [
      '{%- comment -%}\n  تعليق متعدد الأسطر <span>Not UI</span>\n{%- endcomment -%}',
      '{% for item in collection.products %}<li>{{- item.title | t -}}</li>{% endfor %}',
      '<h1>{{ "hero.title" | t: tag: "a}}b" }}</h1>',
      '{% assign note = "x%}y" %}<p>{{ note }}</p>',
      '<script>const s = "مرحبا";</script>',
      '<style>.a { content: "نص"; }</style>'
    ].join('\n');
    assert.equal(scanSource(clean, 'sections/clean.liquid', { allowText: [] }).length, 0);
  });

  it('supports Mustache templates and ignores comments, sections, and tags', () => {
    assert.deepEqual(sourceKind('templates/home.mustache'), { script: false, markup: true, ext: 'mustache' });
    assert.deepEqual(sourceKind('templates/partials/Card.MUSTACHE'), { script: false, markup: true, ext: 'mustache' });

    const mustache = [
      '{{! تعليق تجريبي }}',
      '<h1>{{t "messages.title"}}</h1>',
      '{{#user}}',
      '  <button>اطلب الآن</button>',
      '{{/user}}',
      '<p>Order summary</p>',
      '<input placeholder="{{t \'form.email\'}}" />',
      '<div>{{{body}}}</div>',
      '<p>{{& rawHtml }}</p>',
      '<script>const label = "مرحبا من السكربت"; const box = "<p>Not markup</p>";</script>',
      '<style>.title::after { content: "مرحبا"; }</style>'
    ].join('\n');
    const hits = scanSource(mustache, 'templates/home.mustache', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line, h.column]),
      [
        ['source/hardcoded-arabic', 4, 11],
        ['source/hardcoded-text', 6, 4]
      ]
    );

    const clean = [
      '{{! تعليق بالعربية }}',
      '{{#items}}<li>{{name}}</li>{{/items}}',
      '<h1>{{t "hero.title"}}</h1>',
      '{{^user}}<p>{{t "hero.subtitle"}}</p>{{/user}}',
      '{{> login-form}}',
      '{{{t "hero.html"}}}'
    ].join('\n');
    assert.equal(scanSource(clean, 'templates/clean.mustache', { allowText: [] }).length, 0);
  });

  it('supports Astro components, skips frontmatter, and reports exact line numbers', () => {
    const astro = [
      '---',
      'const note = "مرحبا";',
      'const title = t("hero.title");',
      '---',
      '<h1>{t("hero.title")}</h1>',
      '<button>اطلب الآن</button>'
    ].join('\n');
    const hits = scanSource(astro, 'src/pages/index.astro', { allowText: [] });
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.ruleId, 'source/hardcoded-arabic');
    assert.equal(hits[0]?.line, 6);

    const clean = [
      '---',
      'const label = t("hero.title");',
      '---',
      '<section><h1>{label}</h1><p>{t("hero.subtitle")}</p></section>'
    ].join('\n');
    assert.equal(scanSource(clean, 'src/pages/clean.astro', { allowText: [] }).length, 0);
  });

  it('scans Vue SFC <template> while skipping <script>, <script setup>, and <style> with preserved line numbers', () => {
    const vue = [
      '<script setup lang="ts">',
      'const label = "مرحبا من السكربت";',
      '</script>',
      '<script>',
      'export const fallback = "نص تجريبي";',
      '</script>',
      '<template>',
      '  <div>',
      '    <h1>{{ t("hero.title") }}</h1>',
      '    <button>اطلب الآن</button>',
      '    <p>Order summary</p>',
      '  </div>',
      '</template>',
      '<style scoped>',
      '.title::after { content: "مرحبا"; }',
      '</style>'
    ].join('\n');
    const hits = scanSource(vue, 'src/components/Hero.vue', { allowText: [] });
    assert.deepEqual(
      hits.map((h) => [h.ruleId, h.line]),
      [
        ['source/hardcoded-arabic', 10],
        ['source/hardcoded-text', 11]
      ]
    );

    const noTemplate = '<script setup>\nconst label = "مرحبا";\n</script>\n<style>.a { color: red; }</style>';
    assert.equal(scanSource(noTemplate, 'src/composables/useHero.vue', { allowText: [] }).length, 0);
  });

  it('scans Svelte markup while skipping <script>, <script context="module">, and <style> with preserved line numbers', () => {
    assert.deepEqual(sourceKind('src/lib/Hero.svelte'), { script: true, markup: true, ext: 'svelte' });

    const svelte = [
      '<script context="module">',
      '  export const title = "مرحبا من الوحدة";',
      '</script>',
      '<script lang="ts" generics="T extends Record<string, unknown>">',
      '  // تعليق',
      '  const label = "مرحبا من السكربت"; const box = "<p>Not markup here</p>";',
      '</script>',
      '',
      '{#if ready}',
      '  <h1>{$t("hero.title")}</h1>',
      '  <button on:click={buy}>اطلب الآن</button>',
      '  <p>Order summary</p>',
      '{/if}',
      '',
      '<style lang="scss">',
      '  .title::after { content: "مرحبا"; }',
      '</style>'
    ].join('\n');
    assert.deepEqual(
      scanSource(svelte, 'src/lib/Hero.svelte', { allowText: [] }).map((h) => [h.ruleId, h.line]),
      [
        ['source/hardcoded-arabic', 11],
        ['source/hardcoded-text', 12]
      ]
    );

    const clean = '<script>\n  let label = "مرحبا";\n</script>\n<h1>{$t("hero.title")}</h1>\n<style>.a { content: "نص"; }</style>';
    assert.equal(scanSource(clean, 'src/routes/+page.svelte', { allowText: [] }).length, 0);
  });

  it('scans Astro markup while skipping <script> and <style> with preserved line numbers', () => {
    const astro = [
      '---',
      '// moves the text of <script> to a file',
      'const title = t("hero.title");',
      '---',
      '<h1>{title}</h1>',
      '<button>اطلب الآن</button>',
      '<script>',
      '  const label = "مرحبا من السكربت"; const box = "<p>Not markup here</p>";',
      '</script>',
      '<p>Order summary</p>',
      '<style lang="scss">',
      '  .title::after { content: "مرحبا"; }',
      '</style>',
      '<script is:inline>document.title = "عنوان";</script>'
    ].join('\n');
    assert.deepEqual(
      scanSource(astro, 'src/pages/index.astro', { allowText: [] }).map((h) => [h.ruleId, h.line]),
      [
        ['source/hardcoded-arabic', 6],
        ['source/hardcoded-text', 10]
      ]
    );
  });

  it('scans HTML markup while skipping <script> and <style> with preserved line numbers', () => {
    const html = [
      '<style>',
      '  .title::after { content: "مرحبا"; }',
      '</style>',
      '<SCRIPT type="module">',
      '  const label = "مرحبا من السكربت"; const box = "<p>Not markup here</p>";',
      '</SCRIPT>',
      '<button>اطلب الآن</button>',
      '<script>document.title = "عنوان";</script>',
      '<p>Order summary</p>'
    ].join('\n');
    for (const file of ['public/index.html', 'public/index.htm']) {
      assert.deepEqual(
        scanSource(html, file, { allowText: [] }).map((h) => [h.ruleId, h.line]),
        [
          ['source/hardcoded-arabic', 7],
          ['source/hardcoded-text', 9]
        ]
      );
    }
  });

  it('scans ERB markup while skipping <script> and <style> with preserved line numbers', () => {
    const erb = [
      '<style>',
      '  .title::after { content: "مرحبا"; }',
      '</style>',
      '<h1><%= t("hero.title") %></h1>',
      '<button>اطلب الآن</button>',
      '<script>',
      '  const label = "مرحبا من السكربت"; const box = "<p>Not markup here</p>";',
      '</script>',
      '<p>Order summary</p>',
      '<script>document.title = "عنوان";</script>',
      '<%# تعليق لا يظهر %>',
      '<%= user.name %>'
    ].join('\n');
    for (const file of ['app/views/home/index.html.erb', 'app/views/home/_card.erb']) {
      assert.deepEqual(
        scanSource(erb, file, { allowText: [] }).map((h) => [h.ruleId, h.line]),
        [
          ['source/hardcoded-arabic', 5],
          ['source/hardcoded-text', 9]
        ]
      );
    }
    const clean = '<script>\n  let label = "مرحبا";\n</script>\n<h1><%= t("hero.title") %></h1>\n<style>.a { content: "نص"; }</style>';
    assert.equal(scanSource(clean, 'app/views/home/clean.html.erb', { allowText: [] }).length, 0);
  });
});
