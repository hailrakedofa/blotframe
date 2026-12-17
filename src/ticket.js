// An original, deliberately fictional ticket. The bar pattern encodes no data.
function ticket(canvas) {
  canvas.width = 1440; canvas.height = 900;
  const c = canvas.getContext('2d', { alpha: false });
  const ink = '#151614', cream = '#fff4d9', orange = '#ff6127', lemon = '#fff07a';
  const rect = (x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  function text(str, x, y, size, weight = 700, color = ink, mono = false, tracking = 0, max = 1400) {
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px ' + (mono ? '"Courier New",monospace' : 'Arial,sans-serif');
    if ('letterSpacing' in c) c.letterSpacing = tracking + 'px';
    c.fillText(str, x, y, max);
  }
  function shape(color, path) { c.fillStyle = color; c.fill(new Path2D(path)); }
  function sparkle(x, y, r, color) {
    c.save(); c.translate(x, y); c.scale(r / 100, r / 100);
    shape(color, 'M0 -100 Q7 -6 85 0 Q6 6 0 100 Q-7 6 -85 0 Q-6 -6 0 -100Z'); c.restore();
  }
  let seed = 36;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  rect(0, 0, 1440, 900, cream);
  c.save(); c.beginPath(); c.rect(0, 0, 888, 900); c.clip();
  const sky = c.createLinearGradient(0, 30, 0, 680);
  sky.addColorStop(0, '#ff772e'); sky.addColorStop(.55, '#ff5624'); sky.addColorStop(1, '#ffb451');
  rect(0, 0, 888, 900, sky);

  // Lettering is scaled into a fixed box to keep the ticket usable across system fonts.
  function title(s, x, y, width, capHeight) {
    c.save(); c.font = '900 200px Arial, sans-serif';
    if ('letterSpacing' in c) c.letterSpacing = '-13px';
    const m = c.measureText(s);
    c.translate(x, y);
    c.scale(width / m.width, capHeight / (m.actualBoundingBoxAscent || 138));
    c.fillStyle = c.strokeStyle = ink; c.lineWidth = 5; c.lineJoin = 'round';
    c.strokeText(s, 0, 0); c.fillText(s, 0, 0); c.restore();
  }
  // Dusk sun, engraved ridges and an S-curve to the horizon.
  c.save(); c.beginPath(); c.arc(667, 449, 174, 0, Math.PI * 2); c.clip();
  rect(470, 240, 380, 192, lemon);
  for (let i = 0; i < 15; i++) rect(476, 431 + i * 14, 380, 13 - i * .65, lemon);
  c.restore();
  text('AN OPEN-AIR WEEKENDER', 46, 72, 27, 700, ink, true, 1.3, 510);
  for (let i = 0; i < 5; i++) {
    c.save(); c.translate(747 + 20 * i, 57); c.rotate(.44); rect(-6, -17, 12, 34, ink); c.restore();
  }
  title('Sunset', 35, 225, 627, 126);
  title('Relay', 35, 367, 471, 126);
  sparkle(738, 191, 48, cream); sparkle(809, 226, 18, cream); sparkle(559, 310, 22, cream);
  sparkle(456, 452, 20, cream); sparkle(394, 482, 9, cream);
  function ridge(points, color, noise) {
    c.fillStyle = color; c.beginPath(); c.moveTo(points[0], 900);
    for (let i = 0; i < points.length - 2; i += 2) {
      const [x, y, x2, y2] = points.slice(i, i + 4);
      for (let dx = 0; dx < x2 - x; dx += 2) {
        c.lineTo(x + dx, y + (y2 - y) * dx / (x2 - x) + (rand() - .5) * noise);
      }
    }
    c.lineTo(888, 900); c.closePath(); c.fill();
  }
  ridge([0,420,122,464,229,448,373,533,458,546,521,520,567,537,654,503,714,517,888,435], '#f33f22', 8);
  ridge([0,434,103,476,199,488,278,539,359,549,434,591,583,583,690,541,765,542,888,472], '#842a26', 8);
  ridge([0,482,112,525,201,570,275,575,455,623,572,618,708,588,813,545,888,551], '#3b2121', 6);
  ridge([0,556,137,598,299,610,451,663,532,640,639,647,781,598,888,609], ink, 6);
  shape(orange, 'M550 581 C865 600 365 641 590 672 C851 707 838 793 719 900 L345 900 C665 765 726 735 531 689 C321 638 844 603 550 581Z');
  shape(lemon, 'M569 583 C844 606 361 640 551 681 C748 723 810 766 585 900 L546 900 C812 759 728 728 547 685 C350 638 850 604 569 583Z');
  text('18 JUL', 45, 789, 70, 900, cream, false, -3);
  text('WEST RIDGE  /  17:30', 48, 842, 27, 700, cream, true, 1.3, 408);
  // Print grain.
  const pixels = c.getImageData(0, 0, 888, 900);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = (rand() - .5) * 13;
    for (let j = 0; j < 3; j++) pixels.data[i + j] += v;
  }
  c.putImageData(pixels, 0, 0); c.restore();

  for (let i = 15; i < 900; i += 23) rect(900, i, 3, 10, '#9f987e');
  text('ADMIT ONE', 959, 96, 45, 800, ink, false, -1.6, 331);
  sparkle(1346, 80, 37, orange);
  rect(959, 137, 420, 4, ink);
  const tag = (label, y) => text(label, 960, y, 26, 700, '#655d4a', true, 1);
  tag('GUEST', 217);
  text('Rowan Lee', 961, 278, 45, 700, ink, false, -1, 350);
  tag('EMAIL', 368);
  text('rowan@example.com', 961, 424, 38, 600, ink, false, -.5, 405);
  rect(959, 486, 420, 2, '#b4aa8f');
  tag('GATE', 552);
  text('SECTION', 1169, 552, 26, 700, '#655d4a', true, 1);
  text('04', 959, 622, 56, 800, ink, false, -2);
  text('Lawn', 1169, 622, 56, 800, ink, false, -2);
  rect(959, 665, 420, 2, '#b4aa8f');
  for (let x = 967; x < 1367;) {
    const w = 2 + Math.floor(rand() * 5) * 2;
    rect(x, 723, w, 77, ink);
    x += w + 2 + Math.floor(rand() * 3) * 2;
  }
  text('SR-04-93276-EXAMPLE', 978, 839, 27, 700, ink, true, 3, 384);
  return [
    { id: 1, label: 'Guest name', x: 953, y: 230, w: 273, h: 64, ink: 'black' },
    { id: 2, label: 'Email address', x: 953, y: 381, w: 432, h: 62, ink: 'black' },
    { id: 3, label: 'Ticket code', x: 953, y: 711, w: 432, h: 143, ink: 'black' }
  ];
}
