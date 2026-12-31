const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyStream } = require('./pos-archive.cjs');
test('remote restore validates streamed bytes and length', async () => {
  const f = {
    size: 3,
    sha: require('node:crypto').createHash('sha256').update('abc').digest('hex'),
  };
  await verifyStream(['a', 'bc'], f);
  for (const data of ['ab', 'abcd', 'acd']) await assert.rejects(verifyStream([data], f));
});
