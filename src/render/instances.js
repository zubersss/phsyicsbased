// Scenery and props share a 16-float instance layout. A moving camera can
// change a list's length without changing the rows at the front. Compare
// the packed values, so a new order, a falling tree, fire or a rewind all
// invalidate the right rows, even if the item count stays the same.
export function placeRow(batch, at, source, from, burn = source[from + 13]) {
  const a = batch.buf.array;
  let i = 0;
  for (; i < 16; i++) {
    if (!Object.is(a[at + i], i === 13 ? burn : source[from + i])) break;
  }
  if (i === 16) return;
  if (!batch.changedEnd) batch.changedStart = at;
  batch.changedEnd = at + 16;
  for (; i < 16; i++) a[at + i] = i === 13 ? burn : source[from + i];
}

export function sendRows(batch) {
  const end = batch.changedEnd;
  if (!end) return;
  const buf = batch.buf, pending = buf.updateRanges[0];
  // Three clears the range after submitting it. A shadow or a hidden
  // batch can have several updates before the next submission.
  if (pending) {
    const last = Math.max(end, pending.start + pending.count);
    pending.start = Math.min(batch.changedStart, pending.start);
    pending.count = last - pending.start;
  } else {
    buf.addUpdateRange(batch.changedStart, end - batch.changedStart);
  }
  buf.needsUpdate = true;
  batch.changedEnd = 0;
}
