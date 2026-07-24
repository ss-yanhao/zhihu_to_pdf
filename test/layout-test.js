'use strict';

requestAnimationFrame(() => {
  const before = document.querySelector('#before').getBoundingClientRect();
  const direct = document.querySelector('#direct').getBoundingClientRect();
  const after = document.querySelector('#after').getBoundingClientRect();
  const sameLine = Math.abs(before.top - direct.top) < 6 && Math.abs(after.top - direct.top) < 6;
  const iconIsInline = getComputedStyle(document.querySelector('#direct svg')).display === 'inline-block';
  document.body.setAttribute('data-test-result', sameLine && iconIsInline ? 'PASS' : 'FAIL');
});
