// Fast drop-in for makefun-diff 1.0.0: run(input) returns exactly makefun-diff's patch
// of { old, new }, as one JSON string, but faster. The rule is makefun-diff's own
// (its vendor index.js header states it): lines cut after every "\n"; the common
// prefix, then the common suffix; between them Myers's greedy search, which keeps
// on each diagonal the path reaching furthest into the old text and, when a
// deletion and an insertion reach the same point, the deletion's, never moves past
// either text's end, prunes no edge diagonal, and follows every run of equal lines
// as far as it goes; the first path to reach both ends is the script. The patch
// groups change runs into hunks with up to 3 kept lines of context, two runs at
// most 6 kept lines apart sharing a hunk.
//
// Speed comes from removing the reference's costs, not from changing the rule:
//   - lines are interned once to small integers (one shared Map for both texts),
//     so every comparison in the search is one integer compare, never a string one;
//   - the search keeps its V arrays as flat Int32Arrays, one per d, and records
//     the trace in them, so no path object is ever allocated; the script is
//     rebuilt by walking the trace backwards with the same tie-break;
//   - the V arrays are compact: V_d holds d + 1 entries, index j for diagonal
//     k = 2j - d; a deletion comes from V_{d-1}[j - 1], an insertion from V_{d-1}[j];
//   - the middle slices are copied with one sentinel slot past the end each (the
//     old slice's -1, the new slice's -2), so the snake that follows equal lines
//     reads two ids and compares them with no bounds checks: a compare can only
//     succeed on two real ids, which are both in bounds.
// Nothing is cached from one case to the next: every run() call tokenizes,
// interns and searches its own input from scratch.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A diagonal the search never reached (no V value is below -1 when reached). */
const UNREACHED = -0x40000000;

/**
 * A text's lines (each with its "\n", the last one without when the text does not
 * end in one) and their interned ids in one shared id space, so the same line in
 * both texts gets the same id. `maps` holds two maps sharing one counter: one for
 * lines that end in "\n" (keyed by the line without it) and one for a bare last
 * line (keyed by the line itself), so a bare line and the same text with a newline
 * are different lines, while a bare line in both texts is one line. Keying by the
 * split parts, not by the rebuilt lines, keeps the map's keys the strings split
 * already made.
 */
function linesAndIds(text, maps) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = parts[last] === '' ? last : parts.length;
  const lines = new Array(count);
  const ids = new Int32Array(count);
  const mapNL = maps.nl;
  for (let i = 0; i < last && i < count; i++) {
    const s = parts[i];
    lines[i] = s + '\n';
    let id = mapNL.get(s);
    if (id === undefined) {
      id = maps.next++;
      mapNL.set(s, id);
    }
    ids[i] = id;
  }
  if (count > last) {
    const s = parts[last];
    lines[last] = s;
    const mapBare = maps.bare;
    let id = mapBare.get(s);
    if (id === undefined) {
      id = maps.next++;
      mapBare.set(s, id);
    }
    ids[last] = id;
  }
  return { lines, ids };
}

/**
 * The runs of the edit script of the middle slices A into B: [{ kind, count }],
 * in order, by makefun-diff's rule. A and B are Int32Arrays of interned ids with
 * one sentinel slot past the end (A's is -1, B's is -2, so the two sentinels are
 * never equal to a real id or to each other): the snake reads A[xx + 1] against
 * B[y + 1] with no bounds checks, because a compare can only succeed on two real
 * ids, which are both in bounds. n and m are the real lengths, sentinels excluded.
 */
function editRuns(A, B) {
  const n = A.length - 1;
  const m = B.length - 1;
  if (n === 0 && m === 0) return [];
  // trace[d] is V_d: Int32Array(d + 1), V_d[j] the old lines consumed (x, last index)
  // on diagonal k = 2j - d after the snake, UNREACHED where the diagonal is dead.
  // Every slot is written explicitly, so no fill is needed.
  const trace = [];
  let x = -1;
  while (A[x + 1] === B[x + 1]) x++;
  trace[0] = new Int32Array([x]);
  let D = -1;
  let jEnd = 0;
  if (x + 1 >= n && x + 1 >= m) {
    D = 0;
  } else {
    outer: for (let d = 1; d <= n + m; d++) {
      const prev = trace[d - 1];
      const curr = new Int32Array(d + 1);
      // j = 0 (k = -d): insertion only, from prev[0].
      {
        const k = -d;
        const px = prev[0];
        if (px !== UNREACHED && px - k < m) {
          let xx = px;
          let y = xx - k;
          while (A[xx + 1] === B[y + 1]) {
            xx++;
            y++;
          }
          curr[0] = xx;
          if (xx + 1 >= n && y + 1 >= m) {
            D = d;
            jEnd = 0;
            trace[d] = curr;
            break outer;
          }
        } else {
          curr[0] = UNREACHED;
        }
      }
      // j = 1 .. d - 1: deletion from prev[j - 1], insertion from prev[j].
      // A move past either text's end is no candidate; the deletion wins a tie.
      for (let j = 1, k = 2 - d; j <= d - 1; j++, k += 2) {
        let byDel = -2;
        let byIns = -2;
        const pd = prev[j - 1];
        if (pd !== UNREACHED && pd + 1 < n) byDel = pd + 1;
        const pi = prev[j];
        if (pi !== UNREACHED && pi - k < m) byIns = pi;
        if (byDel === -2 && byIns === -2) {
          curr[j] = UNREACHED;
          continue;
        }
        let xx = byDel >= byIns ? byDel : byIns;
        let y = xx - k;
        while (A[xx + 1] === B[y + 1]) {
          xx++;
          y++;
        }
        curr[j] = xx;
        if (xx + 1 >= n && y + 1 >= m) {
          D = d;
          jEnd = j;
          trace[d] = curr;
          break outer;
        }
      }
      // j = d (k = d): deletion only, from prev[d - 1].
      {
        const k = d;
        const px = prev[d - 1];
        if (px !== UNREACHED && px + 1 < n) {
          let xx = px + 1;
          let y = xx - k;
          while (A[xx + 1] === B[y + 1]) {
            xx++;
            y++;
          }
          curr[d] = xx;
          if (xx + 1 >= n && y + 1 >= m) {
            D = d;
            jEnd = d;
            trace[d] = curr;
            break outer;
          }
        } else {
          curr[d] = UNREACHED;
        }
      }
      trace[d] = curr;
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Walk the trace backwards, recomputing each step's candidates with the same
  // tie-break, and collect the ops in reverse: each step's snake, then its edit.
  const ops = [];
  let xx = trace[D][jEnd];
  let j = jEnd;
  for (let d = D; d >= 1; d--) {
    const prev = trace[d - 1];
    const k = 2 * j - d;
    let byDel = -2;
    let byIns = -2;
    if (j >= 1) {
      const px = prev[j - 1];
      if (px !== UNREACHED && px + 1 < n) byDel = px + 1;
    }
    if (j <= d - 1) {
      const px = prev[j];
      if (px !== UNREACHED && px - k < m) byIns = px;
    }
    const del = byDel >= byIns;
    const xEdit = del ? byDel : byIns;
    const snake = xx - xEdit;
    if (snake > 0) ops.push([0, snake]);
    if (del) {
      ops.push([1, 1]);
      xx = prev[j - 1];
      j = j - 1;
    } else {
      ops.push([2, 1]);
      xx = prev[j];
    }
  }
  const x0 = trace[0][0];
  if (x0 + 1 > 0) ops.push([0, x0 + 1]);
  // Reverse the ops into forward order, coalescing runs of one kind.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const kind = ops[i][0] === 0 ? KEEP : ops[i][0] === 1 ? DELETE : INSERT;
    const count = ops[i][1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const maps = { nl: new Map(), bare: new Map(), next: 0 };
  const a = linesAndIds(input.old, maps);
  const b = linesAndIds(input.new, maps);
  const aIds = a.ids;
  const bIds = b.ids;
  const aLines = a.lines;
  const bLines = b.lines;
  const n = aIds.length;
  const m = bIds.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  // The middle slices, copied with one sentinel slot past the end each (A's -1,
  // B's -2), so the search's snake needs no bounds checks.
  const nMid = n - suffix - prefix;
  const mMid = m - suffix - prefix;
  const A = new Int32Array(nMid + 1);
  A.set(aIds.subarray(prefix, n - suffix));
  A[nMid] = -1;
  const B = new Int32Array(mMid + 1);
  B.set(bIds.subarray(prefix, m - suffix));
  B[mMid] = -2;
  runs.push(...editRuns(A, B));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aLines[at]));
  }
  return out.join('');
}
