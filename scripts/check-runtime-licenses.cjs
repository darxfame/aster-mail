const { packages } = require('../package-lock.json');
const accepted = new Set(['MIT', '(MPL-2.0 OR Apache-2.0)']);
const review = Object.entries(packages)
  .filter(([name, dependency]) => name && !dependency.dev && !accepted.has(dependency.license));
for (const [name, dependency] of review) console.error(`${name}: ${dependency.license || 'missing license'}`);
if (review.length) process.exitCode = 1;
