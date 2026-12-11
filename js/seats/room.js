import { escText } from '../util.js';
import { seatsFront, SEATS_BOUNDS, SEATS_BACK_WALKWAY_Y, SEATS_CROSS_WALKWAY, SEATS_FRONT_RIGHT_DOOR } from './model.js';
import { seatsAronDesign } from './room-design.js';

export function seatsRoomFeatures(plan, designed = false, printScale = 1, frontTop = 15) {
  const cross = SEATS_CROSS_WALKWAY;
  const door = SEATS_FRONT_RIGHT_DOOR;
  const { aron } = seatsFront(plan);
  const a = plan.tables.filter(table => ['A7', 'A8'].includes(table.id));
  const d = plan.tables.filter(table => ['D7', 'D8'].includes(table.id));
  const aRight = a.length ? Math.min(...a.map(table => table.x)) : 103;
  const dRight = d.length ? Math.min(...d.map(table => table.x)) : 1030;
  const dLeft = plan.tables.find(table => table.id === 'D6')?.x ?? 968;
  const aronPanel = designed ? seatsAronDesign(aron, printScale, frontTop, plan.monochrome) : '';
  const side = (id, left, right) => right - left < 24 ? '' : `<g class="walkway rear-side-walkway" data-walkway="${id}"><path d="M${left} ${cross.bottom} V${SEATS_BACK_WALKWAY_Y} M${right} ${cross.bottom} V${SEATS_BACK_WALKWAY_Y}"/></g>`;
  return `<path class="room-boundary" d="M17 ${cross.top} V70 H1183 V${door.top} M1183 ${door.bottom} V${cross.top} M1183 ${cross.bottom} V960 H17 V${cross.bottom}"/>
    <g class="aron-kodesh${designed ? ' realistic-fixture' : ''}" data-fixture="aron" aria-label="Aron Kodesh"><rect class="aron" x="${aron.x}" y="${aron.y}" width="${aron.width}" height="${aron.height}"/>${aronPanel}</g>
    <g class="walkway" data-walkway="cross" aria-label="Walkway between rows 6 and 7"><path d="M18 ${cross.top} H1182 M18 ${cross.bottom} H1182"/></g>
    <g class="room-opening" data-door="left-entrance" data-kind="open" aria-label="Left entrance"></g>
    <g class="room-opening" data-door="right-entrance" data-kind="open" aria-label="Right entrance"></g>
    <g class="room-opening" data-door="front-right" data-kind="open" aria-label="Front right opening"></g>
    ${side('rear-left', 41, aRight)}${side('rear-right', dLeft, dRight)}
    <g class="walkway rear-walkway" data-walkway="back" aria-label="Walkway across the back of the room"><path d="M41 ${SEATS_BACK_WALKWAY_Y} H1159 M41 936 H1159"/></g>
    <g class="room-door closed-door" data-door="back-left" data-kind="closed" aria-label="Back left door"><path class="door-gap" d="M241 960 H291"/><path class="door-leaf" d="M241 960 H291 M241 956 V964 M291 956 V964"/></g>
    <g class="room-door closed-door" data-door="back-right" data-kind="closed" aria-label="Back right door"><path class="door-gap" d="M909 960 H959"/><path class="door-leaf" d="M909 960 H959 M909 956 V964 M959 956 V964"/></g>`;
}

function seatsBookcaseDesign(object) {
  const vertical = object.height > object.width, inset = 2;
  const width = vertical ? object.height : object.width, height = vertical ? object.width : object.height;
  const centerX = (SEATS_BOUNDS.left + SEATS_BOUNDS.right) / 2, centerY = (SEATS_BOUNDS.top + SEATS_BOUNDS.bottom) / 2;
  const facing = vertical ? object.x + object.width / 2 < centerX ? 'east' : 'west'
    : object.y + object.height / 2 < centerY ? 'south' : 'north';
  // The books rest at the bottom of this elevation, so its open front points along +y.
  const transform = facing === 'east' ? `translate(0 ${object.height}) rotate(-90)`
    : facing === 'west' ? `translate(${object.width} 0) rotate(90)`
      : facing === 'north' ? `translate(${object.width} ${object.height}) rotate(180)` : '';
  const labelTones = ['red', 'red', 'blue', 'green', 'cream'];
  const columns = Math.max(1, Math.round(width / (height * 1.8)));
  const bayWidth = (width - inset * 2) / columns;
  const n = value => Math.round(value * 100) / 100;
  const art = [`<rect class="cabinet-frame" x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}"/>`];
  art.push(`<rect class="cabinet-cornice" x="1.2" y="1.2" width="${width - 2.4}" height="1.6"/><path class="cabinet-molding" d="M2 4 H${width - 2}"/><rect class="cabinet-plinth" x="1.2" y="${height - 2.8}" width="${width - 2.4}" height="1.6"/>`);
  for (let column = 0; column < columns; column++) {
    const left = inset + column * bayWidth, top = 4, seed = column;
    if (column) art.push(`<path class="cabinet-frame" d="M${n(left)} ${inset} V${height - inset}"/>`);
    if (column) art.push(`<rect class="cabinet-stile" x="${n(left - 1)}" y="3" width="2" height="${height - 6}"/>`);
    const x = left + 1.2, y = top + 1.1, w = bayWidth - 2.4, h = height - top * 2 - 2.2;
    const count = Math.max(3, Math.min(7, Math.floor(w / (h * .24 + 1.2)))), slot = w / count;
    for (let index = 0; index < count; index++) {
      const bookX = x + index * slot, bookHeight = h * (.72 + ((seed + index * 2) % 5) * .055), bottom = y + h;
      if (index === count - 2 && seed % 3 === 0) {
        const stack = bookHeight / 3;
        for (let volume = 0; volume < 3; volume++) art.push(`<rect class="book-volume book-tone-${(seed + index + volume) % 4}" x="${n(bookX + slot * .08)}" y="${n(bottom - bookHeight + volume * stack)}" width="${n(slot * .84)}" height="${n(stack - .45)}"/>`);
      } else if (index === count - 1 && seed % 2 === 0) {
        const lean = slot * .24, bookWidth = slot * .58, bookLeft = bookX + slot * (seed % 4 ? .34 : .1), shift = seed % 4 ? -lean : lean;
        art.push(`<path class="book-volume leaning-book book-tone-${(seed + index) % 4}" d="M${n(bookLeft)} ${n(bottom)} L${n(bookLeft + shift)} ${n(bottom - bookHeight)} H${n(bookLeft + shift + bookWidth)} L${n(bookLeft + bookWidth)} ${n(bottom)} Z"/>`);
      } else {
        const bookWidth = slot * (.68 + ((seed + index) % 3) * .06), bookLeft = bookX + slot * .08, bookTop = bottom - bookHeight;
        art.push(`<rect class="book-volume book-tone-${(seed + index) % 4}" x="${n(bookLeft)}" y="${n(bookTop)}" width="${n(bookWidth)}" height="${n(bookHeight)}"/>`);
        if ((seed + index) % 3 === 0) art.push(`<path class="book-band" d="M${n(bookLeft)} ${n(bookTop + bookHeight * .22)} h${n(bookWidth)} M${n(bookLeft)} ${n(bookTop + bookHeight * .33)} h${n(bookWidth)}"/>`);
        const labelTone = labelTones[(seed + Math.floor(index / 3)) % labelTones.length];
        art.push(`<path class="book-label-strip book-label-${labelTone}" d="M${n(bookLeft)} ${n(bottom - h * .12)} h${n(bookWidth)}"/>`);
      }
    }
  }
  return `<g class="cabinet-design" data-facing="${facing}"${transform ? ` transform="${transform}"` : ''} aria-hidden="true">${art.join('')}</g>`;
}

export function seatsCabinetArt(object, drawName, designed = false) {
  const vertical = object.height > object.width;
  const length = vertical ? object.height : object.width, depth = vertical ? object.width : object.height;
  const spines = Array.from({ length: Math.max(0, Math.floor((length - 8) / 12)) }, (_, index) => {
    const coordinate = 7 + index * 12;
    return vertical ? `<path d="M4 ${coordinate} h${object.width - 8}" class="shelf-line"/>`
      : `<path d="M${coordinate} 4 v${object.height - 8}" class="shelf-line"/>`;
  }).join('');
  const surface = `<rect width="${object.width}" height="${object.height}" rx="1" class="object-surface${designed ? ' cabinet-designed-surface' : ''}"/>${designed ? seatsBookcaseDesign(object) : spines}`;
  if (object.id.startsWith('rear-case-')) return surface;
  const labelWidth = Math.min(length - 6, Math.max(60, object.label.length * 5.5));
  return `${surface}<g transform="translate(${object.width / 2} ${object.height / 2})${vertical ? ' rotate(-90)' : ''}"><rect class="cabinet-label-bg" x="${-labelWidth / 2}" y="${-(depth - 6) / 2}" width="${labelWidth}" height="${depth - 6}"/>
    ${drawName(object.label, 0, -depth / 2, length - 6, depth, object.label, 10)}</g>`;
}

function seatsChairFrame(center, top, printScale, art) {
  // Keep each chair centered on its seat while the table fills wider paper.
  return `<g transform="translate(${center} ${top})"><g class="chair-paper-correction"><g transform="scale(${1 / printScale} 1)">${art}</g></g></g>`;
}

export function seatsChairArt(center, top, printScale = 1, designed = false) {
  const outline = '<path class="chair-marker" d="M-6 3 Q0 -1 6 3 v5 q0 3 -3 3 h-6 q-3 0 -3 -3 Z M-4 11 v3 m8 0 v-3"/>';
  const piping = designed ? '<path class="design-chair-piping" d="M-4.5 4 Q0 1 4.5 4 M-4 8.5 h8" aria-hidden="true"/>' : '';
  return seatsChairFrame(center, top, printScale, outline + piping);
}

export function seatsRavArt(object, printScale = 1) {
  const center = object.width / 2;
  const size = Math.min(object.width - 2, object.height - 30), width = size / printScale;
  const top = 30, nameHeight = size - 4;
  return `<rect class="station-frame" width="${object.width}" height="${object.height}"/>
    <g class="drag-handle"><rect x="0" y="-18" width="${object.width}" height="16" fill="transparent"/></g>
    <g class="table-seat rav-seat" role="img" aria-label="Rav" data-facing="south">
      ${seatsChairFrame(center, 0, printScale, '<path class="rav-chair" d="M-10 3 h20 M-8 7 h16 v10 h-16 z M-5 17 v5 m10 0 v-5"/>')}
      <rect class="shtender-surface" x="${center - width / 2}" y="${top}" width="${width}" height="${size}"/>
      <rect class="seat-area" x="${center - width / 2 + 2}" y="${top + 2}" width="${Math.max(1, width - 4)}" height="${nameHeight}"/>
      <text class="table-label rav-label" x="${center}" y="${top + 2 + nameHeight / 2 + 4}" text-anchor="middle">Rav</text>
    </g>`;
}
