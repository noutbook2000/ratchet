// The site writes its calls by hand. The built contract says itself what it takes: every function the
// site calls has to be there, with the same number and kinds of arguments, and every answer has to have
// the fields the site reads. Needs `stellar contract build`.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { contract } from '@stellar/stellar-sdk';

const built = (name: string) => `../target/wasm32v1-none/release/${name}.wasm`;
const skip = existsSync(built('ratchet')) ? false : 'run `stellar contract build` first';

/** Function name to argument kinds, read from the site's own code. */
function calls(source: string) {
  const kinds: Record<string, string> = {
    who: 'address',
    amount: 'i128',
    long: 'u64',
    short: 'u32',
    addr: 'address',
    i128: 'i128',
    u64: 'u64',
    u32: 'u32',
  };
  const found: [where: string, fn: string, args: string[]][] = [];
  const list = (s: string) => [...s.matchAll(/(?:sv\.)?(\w+)\([^()]*(?:\([^()]*\))?[^()]*\)/g)].map((m) => kinds[m[1]]);
  for (const m of source.matchAll(/send\(\s*signer,\s*(ratchet\(\)|landing\(\)|vault),\s*'(\w+)',\s*\[([\s\S]*?)\],?\s*(?:\[|\)|,)/g))
    found.push([m[1], m[2], list(m[3])]);
  for (const m of source.matchAll(/read<[^']*>\((?:(vault|token|landing\(\)), )?'(\w+)'(?:, \[(.*?)\])?\)/g))
    found.push([m[1] ?? 'ratchet()', m[2], list(m[3] ?? '')]);
  return found;
}

test('every call the site makes is one the contract takes', { skip }, () => {
  const specs = {
    'ratchet()': contract.Spec.fromWasm(readFileSync(built('ratchet'))),
    'landing()': contract.Spec.fromWasm(readFileSync(built('landing'))),
    vault: contract.Spec.fromWasm(readFileSync(built('demo_vault'))),
  };
  const found = calls(readFileSync('src/lib/ratchet.ts', 'utf8'));
  assert.ok(found.length >= 23, `only ${found.length} calls found`);
  assert.equal(found.filter(([where]) => where === 'landing()').length, 3);
  for (const [where, fn, args] of found) {
    const spec = where in specs ? specs[where as keyof typeof specs] : specs.vault;
    const takes = spec
      .getFunc(fn)
      .inputs.map((i) => String((i.type as unknown as { type?: string; switch?: unknown }).type ?? JSON.stringify(i.type)));
    assert.equal(takes.length, args.length, `${fn} takes ${takes.length} arguments, the site gives ${args.length}`);
    takes.forEach((t, i) => assert.ok(t.toLowerCase().includes(args[i]), `${fn}: argument ${i + 1} is ${t}, the site gives ${args[i]}`));
  }
});

test('every field the site reads is one the contract keeps', { skip }, () => {
  const spec = contract.Spec.fromWasm(readFileSync(built('ratchet')));
  const source = readFileSync('src/lib/ratchet.ts', 'utf8');
  for (const name of ['Offer', 'Cover', 'Watch']) {
    const reads = [...source.match(new RegExp(`export type ${name} = \\{([^}]*)\\}`))![1].matchAll(/(\w+):/g)].map((m) => m[1]);
    const kept = Object.keys((spec.jsonSchema(name) as { definitions: Record<string, { properties: object }> }).definitions[name].properties);
    assert.deepEqual(reads.sort(), kept.filter((k) => k !== 'additionalProperties').sort(), name);
  }
});

test('the site uses nothing that only Node has', () => {
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))) {
    const found = readFileSync(`src/${file}`, 'utf8').match(/\bBuffer\b|\bprocess\.|from 'node:/);
    assert.equal(found, null, `${file} uses ${found?.[0]}`);
  }
});
