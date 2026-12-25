// One line of help under the drawing: the most useful next thought, never the answer.
import type { Site } from '../engine/systems/common.ts'; import type { Part } from '../engine/free.ts'; import { isColumn, spanOf } from '../engine/free.ts'; import { inWater } from '../engine/sheet.ts'; import type { Check } from '../engine/model.ts';
export interface Tip { text: string; tone: 'do' | 'bad' | 'ok' }
export function advice(site: Site, parts: Part[], res: { checks: Check[]; pass: boolean; cost: number; maxU: number } | null, issue: string | null, par?: number, busy = false, worst = ''): Tip {
  const br = site.fam === 'bridge', real = parts.filter(q => q.k !== 'base'), has = (k: Part['k']) => real.some(q => q.k === k);
  if (!real.length) return { tone: 'do', text: br ? 'A road from A to B, and nothing to hold it. Draw a beam, an arch, or whatever you have in mind.' : 'An empty floor. Start with two columns, then span between them.' };
  if (issue) return { tone: 'bad', text: issue + '.' };
  if (!res && busy) return { tone: 'do', text: 'Working it out.' };
  if (!res) return { tone: 'bad', text: 'It can still move freely. Add a line that makes a triangle, or fix a support against turning.' };
  const bad = res.checks.filter(c => !c.info && c.r > 1.0005).sort((a, b) => b.r - a.r), id = bad[0]?.id ?? '';
  if (bad.length) { const f = (r: RegExp) => bad.some(c => r.test(c.id)), T = (text: string): Tip => ({ tone: 'bad', text });
    if (f(/^cover/)) return T('Part of the plan has no roof yet. Carry it from wall to wall.'); if (f(/^clear/)) return T('Something hangs or stands in the room that has to stay free.'); if (f(/^open/)) return T(site.fam === 'bridge' && inWater(site, parts) ? 'The support or the structure closes the passage. Move it aside, or lift the structure above the road.' : 'The structure hangs into the passage. Lift it above the road or make it shallower.');
    if (f(/^lane/)) return T('What stands in the middle takes a strip of the road. Widen the road, or move it to the edges in the cross-section.'); if (f(/^flow/)) return T('Your building site would dam the river. Turn the water aside, or use fewer supports.'); if (f(/^flut/)) return T('The wind would make this road dance. A closed box under the road is stiff in twisting.');
    if (/^stab/.test(id)) return T('It folds before it breaks. Shorten what is squeezed, or brace it.'); if (/^defl0|^side/.test(id)) return T('It leans too much in the wind. Fix the feet against turning, or use stiffer columns.');
    if (/^(defl|freq|fat|lat)/.test(id)) return T(br && real.every(q => q.k === 'beam') ? 'It gives too much. Depth is the cure: a deeper beam, a grid, an arch above, or a support to shorten the span.' : 'It gives too much. More depth or rise helps far more than more steel.');
    return T(`${worst || 'The red part'} ${/s$/.test(worst) && !/ss$/.test(worst) ? 'are' : 'is'} overloaded. Make ${/s$/.test(worst) && !/ss$/.test(worst) ? 'them' : 'it'} bigger or shorter, or give the load another way down.`); }
  const long = real.filter(q => !isColumn(q)).sort((a, b) => spanOf(b) - spanOf(a))[0], k = par ? res.cost / par : 1;
  if (k > 1.6) return { tone: 'ok', text: `It stands, but at ${k.toFixed(1)} times the reference. Look for what is only half used, or try another idea.` }; if (k > 1.12) return { tone: 'ok', text: long?.k === 'beam' && !has('arch') && !has('truss') ? 'It stands. Would an arch or a grid do it with less?' : 'It stands. Slim down what is not working hard.' }; return { tone: 'ok', text: br ? 'It stands, and it is lean. Now the looks, or a wider road for a few more points.' : 'It stands, and it is lean. Now the looks.' };
}
