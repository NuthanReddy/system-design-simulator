import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { Engine } from './engine';
import { PRESETS } from './presets';

// Captured before offered-profile integration: complete serialized snapshots,
// not newly computed expectations, guard all curated legacy generators.
// Rebased only for presets migrated to owned host controls, managed sharding,
// write-back caches, delivery-retry queues and VM-backed encode workers.
const before: Record<string, string> = {
  'single-server': '29c97550c21b35cbdcb3214a67c60ce5745ecafac99bfaa3c522b6b55e5101c1',
  'load-balanced': '133da3e09ea42743e4d99a36729ff494ac8b592eb54000ad2abea0fc887ced77',
  'cache-aside': '7d900e1ff547296896b9b426b76bca97dc97ff230fa1f587461cc6ca859ddc8e',
  'cache-policies': '05a85e84e415c71f7f92e96f80dff5e38882a8de5c318984772e9c97920b1b2f',
  'network-geography':
    '8b9ed0cfffba7354a2d61c0f6b7b7c11486ce721768421ba30b47ea493029d2d',
  'chaos-resilience':
    'a7fbe89cfe780603fc820383a6b1573be91a47c0378fab97421adcc23917f9b7',
  'async-workers': '6250eba1015e655b1fddba12388895e32fd72b5b41e47be255477838d38bc994',
  'retry-storm': '165c5b6557ec08a09757aee431aaea27f628a54bcc4299fbea08128282aea167',
  'cdn-origin': '89c3f7ffc640275258a5b75a6050a600f23d4f9bf911b91f93ea7da249e41a56',
  'rate-limited-api':
    '77336ce07a7ef4c4f9e1764d2b06d028ff504adb1aaab2e3991110973b86f982',
  'circuit-breaker': 'e1f54dcc83c289ed33e93af63eedaa8e978b417f2ba543e0a67f69df802d3522',
  'read-replicas': '7171f79643bdba1b012c0c08dd56458c573ba5c002013030b40e6edeef575958',
  'sharded-database':
    '0ccfe9e4fc398ce0527f66b38495d1fb2b1779df88269ad16b12ffed41084a36',
  'autoscaling-service':
    '1fcce8d6f39bef087a96ba32614d8a673104bf872299b109f309486c034203cd',
  'multi-region': '85b748e6947fadde714251403a61850d6cd4d76948dbcb5a16e7ed32bab72954',
  'full-stack': 'dce37d8406195352a5a756bc5f51fa78b2b6843292ef95ef524da97bfeac948d',
  'specialised-stores':
    '55824366e756071f54c8bbc8d75d2557573afa9bad642b3dd42582aa396f6169',
  'event-driven': '6177ff74dd7243c2bc822ae82f0f5a3491d36581a5224f724a1962e76a707ead',
  'resilient-delivery':
    'ec0f8956f2370b4693ce9430be05e26f0d2c149e2824586f69b38a2b4ab45b4c',
  checkout: '78ce1e4f73c018f94fe8ce121f02fc22aa53c20d8ddf0f3a80d434707ae36721',
  discord: 'efff2a294414c687fbf575021942adb33138d098c670554e0faf3cf1e2f2b9a8',
  uber: '6344df30ea4725bab7bb21133646eb776aa97a06bd5b9616cc080f7cb96679a8',
  netflix: '92e7ba594847250b18c4c89808c9680f8b8cd9b924403b6129c184e9ce7fc441',
  spotify: 'ae73d4ad00a74fb3e49961b2740d6b9707c6dd5656002c0f3cc8940c08459b90',
  twitter: '7cca7f29397db37f75976ec1374e7c188f07caef6c457e890f53aa47219c1d23',
  stripe: '02263164123feb10ff57785f2f165b95fffe1d7f2072759ee8c82803cacc2978',
  whatsapp: '223eb4173691a6c13f0be2c1832aa9f82e941d957584e19b9783b55861c82622',
};

it.each(PRESETS)(
  'keeps the complete $id legacy snapshot byte-identical when profile is OFF',
  (preset) => {
    const engine = new Engine(structuredClone(preset.topology), 42);
    for (let i = 0; i < 100; i++) engine.advance(20);
    const digest = createHash('sha256')
      .update(JSON.stringify(engine.snapshot()))
      .digest('hex');
    expect(digest).toBe(before[preset.id]);
  },
);
