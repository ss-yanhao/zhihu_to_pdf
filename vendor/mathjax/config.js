'use strict';

window.MathJax = {
  startup: {
    typeset: false,
    ready() {
      MathJax.startup.defaultReady();

      // The full MathJax bundle enables Assistive MathML on its startup document
      // after the top-level config is merged. Disable it on the actual document
      // used by tex2svgPromise(), otherwise a second MathML copy is appended.
      MathJax.startup.document.options.enableAssistiveMml = false;
    }
  },
  svg: {
    fontCache: 'local'
  },
  options: {
    enableMenu: false,
    enableAssistiveMml: false
  }
};
