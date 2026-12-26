// The pieces of a stream carry the time since the camera's stream began, often hours. In a file that is saved, the first
// picture has to be at zero, or a player shows a long empty stretch first.

/** The boxes directly inside a stretch of an MP4 file: [name, where its content starts, where it ends]. */
function* boxes(view: DataView, from: number, to: number): Generator<[string, number, number]> {
  for (let at = from; at + 8 <= to;) {
    const size = view.getUint32(at);
    if (size < 8) return; // a size written in another way, which these streams don't use
    yield [String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(at + i))), at + 8, Math.min(to, at + size)];
    at += size;
  }
}

/** Moves the times in one piece, in place. `clocks` remembers, for each track, how far and where the last piece got. */
export function shiftTimes(piece: ArrayBuffer, clocks: Map<number, { by: bigint; last: bigint }>): void {
  const view = new DataView(piece);
  for (const [name, from, to] of boxes(view, 0, piece.byteLength)) {
    if (name !== 'moof') continue;
    for (const [inner, start, end] of boxes(view, from, to)) {
      if (inner !== 'traf') continue;
      let track = 0;
      for (const [box, at] of boxes(view, start, end)) {
        if (box === 'tfhd') track = view.getUint32(at + 4);
        if (box !== 'tfdt') continue;
        const long = view.getUint8(at) === 1;
        const time = long ? view.getBigUint64(at + 4) : BigInt(view.getUint32(at + 4));
        const clock = clocks.get(track) ?? { by: time, last: 0n };
        if (time - clock.by < clock.last) clock.by = time - clock.last; // the camera's stream began anew
        clock.last = time - clock.by;
        clocks.set(track, clock);
        if (long) view.setBigUint64(at + 4, clock.last);
        else view.setUint32(at + 4, Number(clock.last));
      }
    }
  }
}
