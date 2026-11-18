import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadChartTheme, saveChartTheme, chartThemeOptions, volumeColor, themeToggleMarkup } from '../src/chart-theme.js';

test('chart theme is remembered, defaults to dark and maps to chart options',()=>{
  const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  assert.equal(loadChartTheme(storage),'dark');
  saveChartTheme('light',storage);assert.equal(loadChartTheme(storage),'light');
  saveChartTheme('weird',storage);assert.equal(loadChartTheme(storage),'dark');
  assert.equal(chartThemeOptions('light').layout.background.color,'#ffffff');
  assert.equal(chartThemeOptions('dark').layout.background.color,'#101419');
  assert.notEqual(volumeColor('light',true),volumeColor('dark',true));
  assert.match(themeToggleMarkup('dark').label,/světlý/);assert.match(themeToggleMarkup('light').label,/tmavý/);
});
