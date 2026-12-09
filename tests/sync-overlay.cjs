// The supplied extension has bundles only. Keep the recovery entry point's
// lazy module equivalent to the regular content entry point after overlay edits.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const begin = '  // src/content/download-overlay.ts';
const end = '  // src/content/visible-media.ts';
const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
let moduleText = content.slice(content.indexOf(begin), content.indexOf(end, content.indexOf(begin)));
const sections = [
  ['  var MIN_IMAGE_PX', '  function visibleOverlayRect'],
  ['  var GLYPHS', '  function pickAnchorElement'],
  ['  var CSS', '  function createDownloadOverlay']
];
const names = [];
const initializers = [];
for (const [first, after] of sections) {
  const from = moduleText.indexOf(first);
  const to = moduleText.indexOf(after, from);
  if (from < 0 || to < 0) throw new Error('Overlay module boundaries changed.');
  const declarations = moduleText.slice(from, to);
  initializers.push(declarations.replace(/^  var (\w+) = /gm, (_, name) => {
    names.push(name);
    return `      ${name} = `;
  }));
  moduleText = moduleText.slice(0, from) + moduleText.slice(to);
}
moduleText = moduleText.trimEnd() + `
  var ${names.join(', ')};
  var init_download_overlay = __esm({
    "src/content/download-overlay.ts"() {
      "use strict";
      init_i18n();
      init_media();
${initializers.join('')}    }
  });

`;
const recoveryPath = path.join(root, 'content-recovery.js');
const recovery = fs.readFileSync(recoveryPath, 'utf8');
const from = recovery.indexOf(begin);
const to = recovery.indexOf(end, from);
if (from < 0 || to < 0) throw new Error('Recovery module boundaries changed.');
fs.writeFileSync(recoveryPath, recovery.slice(0, from) + moduleText + recovery.slice(to));
