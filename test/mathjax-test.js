'use strict';

(async () => {
  try {
    await MathJax.startup.promise;
    const rendered = await MathJax.tex2svgPromise(String.raw`\frac{a_1+a_2}{\sqrt{x^2+y^2}}`, { display: true });
    document.querySelector('#output').appendChild(rendered);
    const pass = Boolean(
      rendered.querySelector('svg') &&
      rendered.querySelector('path, use') &&
      MathJax.startup.document.options.enableAssistiveMml === false &&
      !rendered.querySelector('mjx-assistive-mml')
    );
    document.body.setAttribute('data-test-result', pass ? 'PASS' : 'FAIL');
  } catch (error) {
    document.body.setAttribute('data-test-result', 'FAIL');
    document.querySelector('#output').textContent = String(error?.stack || error);
  }
})();
