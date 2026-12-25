// Mainboard: the copper lanes. Every edge of every piece is crossed square by the same eleven lanes
// (a bus of five in its middle, three beside each corner); these helpers say what they do inside.

import type { Edge, P2, PieceInfo } from '../lib/types';
import { beltPorts, inward, offsetLine, type Ctx } from '../shared-mainboard/kit';
import { socket, traces, via } from './parts';

/** A place given by an edge: `u` mm along it from its middle, `d` mm inside it. */
export function onEdge(e: Edge, u: number, d: number): P2 {
  const mx = (e.a.x + e.b.x) / 2, mz = (e.a.z + e.b.z) / 2;
  return { x: mx - e.nz * u - e.nx * d, z: mz + e.nx * u - e.nz * d };
}
export const BUS = [-2.6, -1.3, 0, 1.3, 2.6] as const, TRIPLE = [-1.3, 0, 1.3] as const, CORNER_U = 15.05, OUT = -3.7;

export interface Net { lines: P2[][]; vias: P2[] }
export const net = (): Net => ({ lines: [], vias: [] });

/** The middle bus of an edge runs `a` mm in and dives through a staggered row of vias. */
export function busToVias(n: Net, e: Edge, a: number, stagger = 1.25): void {
  BUS.forEach((o, k) => { const end = onEdge(e, o, a - (k % 2) * stagger); n.lines.push([onEdge(e, o, OUT), end]); n.vias.push(end); });
}
/** The buses of two edges joined: each runs `a` mm in, a straight run between. Next-door edges turn twice by 60 degrees, edges one apart twice by 30. */
export function busJoin(n: Net, e0: Edge, e1: Edge, a: number): void {
  const centre = [onEdge(e0, 0, OUT), onEdge(e0, 0, a), onEdge(e1, 0, a), onEdge(e1, 0, OUT)];
  for (const o of BUS) n.lines.push(offsetLine(centre, o));
}
export function busThrough(n: Net, e0: Edge, e1: Edge): void {
  const centre = [onEdge(e0, 0, OUT), onEdge(e1, 0, OUT)];
  for (const o of BUS) n.lines.push(offsetLine(centre, o));
}
/** The three lanes beside a corner go round it to the next edge, or stop in vias. */
export function corners(n: Net, p: PieceInfo, wrap: (i: number) => boolean, a = 4.3): void {
  const m = p.edges.length;
  for (let i = 0; i < m; i++) {
    const e0 = p.edges[i]!, e1 = p.edges[(i + 1) % m]!;
    if (e0.hex === e1.hex && wrap(i)) {
      const centre = [onEdge(e0, CORNER_U, OUT), onEdge(e0, CORNER_U, a), onEdge(e1, -CORNER_U, a), onEdge(e1, -CORNER_U, OUT)];
      for (const o of TRIPLE) n.lines.push(offsetLine(centre, o));
    } else {
      TRIPLE.forEach((o, k) => {
        for (const [e, s] of [[e0, 1], [e1, -1]] as const) { const end = onEdge(e, s * (CORNER_U + o), 2.6 + ((k + (s > 0 ? 0 : 1)) % 2) * 1.5 + (k === 1 ? 1.1 : 0)); n.lines.push([onEdge(e, s * (CORNER_U + o), OUT), end]); n.vias.push(end); }
      });
    }
  }
}
/** Every belt socket has a short lane to a via of its own. */
export function pigtails(n: Net, p: PieceInfo): void {
  for (const q of beltPorts(p)) {
    const end = { x: q.hole.x - q.nx * 4.9, z: q.hole.z - q.nz * 4.9 };
    n.lines.push([{ x: q.hole.x - q.nx * 2.6, z: q.hole.z - q.nz * 2.6 }, end]);
    n.vias.push(end);
  }
}
export function drawNet(ctx: Ctx, n: Net): void {
  traces(ctx, n.lines);
  for (const v of n.vias) via(ctx, v.x, v.z);
}
export function sockets(ctx: Ctx, p: PieceInfo): void { for (const q of beltPorts(p)) socket(ctx, q.hole.x, q.hole.z, inward(q)); }

