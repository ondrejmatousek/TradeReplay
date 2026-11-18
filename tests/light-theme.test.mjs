import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLightTheme, lightColor } from '../scripts/build-light-theme.mjs';

test('generated light theme matches style.css', () => {
  const source = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const generated = readFileSync(new URL('../src/theme-light.css', import.meta.url), 'utf8');
  assert.equal(generated, buildLightTheme(source), 'run: node scripts/build-light-theme.mjs');
});

test('light colours: dark surfaces turn light, light text turns dark, shadows stay dark', () => {
  const lum = hex => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
  assert.ok(lum(lightColor('#101317')) > 700);
  assert.ok(lum(lightColor('#e8ebef')) < 120);
  assert.equal(lightColor('#0007', { shadow: true }).slice(0, 7), '#000000');
  assert.ok(lum(lightColor('#51bfaa', { text: true })) < lum('#51bfaa'));
});

test('chart-light rules are kept, rules without colours are skipped', () => {
  const css = buildLightTheme('.a{color:#fff;margin:0}.b{margin:1px}.chart-light .c{color:#123456}@media(max-width:1px){.d{background:#000}}');
  assert.match(css, /html\.theme-light \.a \{color:#0[0-9a-f]{5}\s*\}/);
  assert.doesNotMatch(css, /\.b|margin/);
  assert.match(css, /html\.theme-light \.chart-light \.c \{color:#123456/);
  assert.match(css, /@media ?\(max-width:1px\) ?\{\s*html\.theme-light \.d/);
});
