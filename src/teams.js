'use strict';
// ---------------- CLUBS (all fictional) ----------------
// Ratings 1–10: SPD speed · SHT shooting · PAS passing · TKL tackling. Kit style: see KIT_STYLES in rig.js.
// Each club has a men's and a women's squad (same club, colours and ratings; their own players).
const TEAMS = [
  { name: 'Southside Vipers', short: 'SSV', home: { shirt: 0x1f9d55, trim: 0x111111, shorts: 0x111111, socks: 0x1f9d55, style: 1 }, away: { shirt: 0x111111, trim: 0x1f9d55, shorts: 0x111111, socks: 0x111111, style: 0 },
    r: { spd: 8, sht: 7, pas: 6, tkl: 6 },
    M: [['Dre', 'Okafor', 10, 'sht'], ['Luca', 'Ferreira', 7, 'spd'], ['Kenji', 'Mori', 4, 'tkl']],
    F: [['Aisha', 'Bello', 10, 'sht'], ['Maya', 'Torres', 7, 'spd'], ['Hana', 'Sato', 4, 'tkl']] },
  { name: 'Dockside Kings', short: 'DSK', home: { shirt: 0x14254f, trim: 0xf2c300, shorts: 0x14254f, socks: 0x14254f, style: 5 }, away: { shirt: 0xf2c300, trim: 0x14254f, shorts: 0x14254f, socks: 0xf2c300, style: 0 },
    r: { spd: 6, sht: 7, pas: 8, tkl: 7 },
    M: [['Marcus', 'Bell', 9, 'sht'], ['Rafa', 'Quintero', 11, 'pas'], ['Ollie', 'Grant', 5, 'tkl']],
    F: [['Chloe', 'Martin', 9, 'sht'], ['Lucia', 'Romero', 11, 'pas'], ['Grace', 'Kim', 5, 'tkl']] },
  { name: 'Eastgate Blaze', short: 'EGB', home: { shirt: 0xff6a13, trim: 0xffffff, shorts: 0xffffff, socks: 0xff6a13, style: 4 }, away: { shirt: 0xffffff, trim: 0xff6a13, shorts: 0xff6a13, socks: 0xffffff, style: 4 },
    r: { spd: 9, sht: 6, pas: 6, tkl: 6 },
    M: [['Sami', 'Haddad', 8, 'spd'], ['Theo', 'Novak', 17, 'sht'], ['Jayden', 'Price', 3, 'tkl']],
    F: [['Leila', 'Haddad', 8, 'spd'], ['Zoe', 'Novak', 17, 'sht'], ['Imani', 'Price', 3, 'tkl']] },
  { name: 'Neon Wolves', short: 'NWO', home: { shirt: 0x5b2a86, trim: 0x9cff3b, shorts: 0x1b1030, socks: 0x5b2a86, style: 0 }, away: { shirt: 0x9cff3b, trim: 0x5b2a86, shorts: 0x5b2a86, socks: 0x9cff3b, style: 0 },
    r: { spd: 7, sht: 8, pas: 7, tkl: 5 },
    M: [['Kofi', 'Mensah', 99, 'sht'], ['Ivan', 'Petrov', 6, 'pas'], ['Nico', 'Alvarez', 21, 'spd']],
    F: [['Ama', 'Mensah', 99, 'sht'], ['Sasha', 'Petrova', 6, 'pas'], ['Paula', 'Alvarez', 21, 'spd']] },
  { name: 'Rooftop Rebels', short: 'RTR', home: { shirt: 0xc81d25, trim: 0x111111, shorts: 0x111111, socks: 0xc81d25, style: 3 }, away: { shirt: 0xf4f4f4, trim: 0xc81d25, shorts: 0xf4f4f4, socks: 0xf4f4f4, style: 0 },
    r: { spd: 7, sht: 6, pas: 7, tkl: 9 },
    M: [['Malik', 'Jordan', 23, 'tkl'], ['Finn', "O'Neil", 14, 'sht'], ['Hugo', 'Lambert', 2, 'pas']],
    F: [['Nia', 'Jordan', 23, 'tkl'], ['Erin', "O'Neil", 14, 'sht'], ['Camille', 'Laurent', 2, 'pas']] },
  { name: 'Northline Phantoms', short: 'NLP', home: { shirt: 0xeeeeee, trim: 0x1c1c1c, shorts: 0x1c1c1c, socks: 0xeeeeee, style: 2 }, away: { shirt: 0x1c1c1c, trim: 0xbfc5cc, shorts: 0x1c1c1c, socks: 0x1c1c1c, style: 2 },
    r: { spd: 6, sht: 8, pas: 8, tkl: 6 },
    M: [['Arjun', 'Mehta', 77, 'pas'], ['Callum', 'Reid', 8, 'sht'], ['Diego', 'Santos', 13, 'tkl']],
    F: [['Priya', 'Mehta', 77, 'pas'], ['Isla', 'Reid', 8, 'sht'], ['Bianca', 'Santos', 13, 'tkl']] },
  { name: 'Old Mill Hornets', short: 'OMH', home: { shirt: 0xffcc00, trim: 0x141414, shorts: 0x141414, socks: 0x141414, style: 2 }, away: { shirt: 0x141414, trim: 0xffcc00, shorts: 0x141414, socks: 0xffcc00, style: 5 },
    r: { spd: 8, sht: 7, pas: 5, tkl: 7 },
    M: [['Leon', 'Fischer', 19, 'spd'], ['Tariq', 'Aziz', 10, 'sht'], ['Ben', 'Carter', 6, 'tkl']],
    F: [['Lena', 'Fischer', 19, 'spd'], ['Yasmin', 'Aziz', 10, 'sht'], ['Ruby', 'Carter', 6, 'tkl']] },
  { name: 'Bayview Tide', short: 'BVT', home: { shirt: 0x0aa5a5, trim: 0xffffff, shorts: 0xffffff, socks: 0x0aa5a5, style: 1 }, away: { shirt: 0xffffff, trim: 0x0aa5a5, shorts: 0x0a5f6a, socks: 0xffffff, style: 0 },
    r: { spd: 7, sht: 7, pas: 7, tkl: 7 },
    M: [['Mateo', 'Rossi', 11, 'pas'], ['Kwame', 'Asante', 15, 'spd'], ['Sean', 'Byrne', 4, 'tkl']],
    F: [['Giulia', 'Rossi', 11, 'pas'], ['Efua', 'Asante', 15, 'spd'], ['Niamh', 'Byrne', 4, 'tkl']] },
];
const BOOTS = [0x151515, 0xf4f4f4, 0x1a1a1a, 0xff4d1a, 0x2b7bff, 0x151515, 0xffd000];
// a player's ratings: the club's, +2 in their speciality, a small personal wobble
function playerRatings(T, p, i) {
  const r = { ...T.r };
  r[p[3]] = Math.min(10, r[p[3]] + 2);
  const w = ['spd', 'sht', 'pas', 'tkl'][(i + T.short.charCodeAt(0)) % 4]; if (w !== p[3]) r[w] = Math.max(3, r[w] - 1);
  return r;
}
function roster(T, gender) {
  return T[gender].map((p, i) => ({
    first: p[0], last: p[1], num: p[2], pos: p[3], r: playerRatings(T, p, i),
    look: makeLook(T.short.charCodeAt(0) * 7 + T.short.charCodeAt(2) * 13 + i * 31 + (gender === 'F' ? 500 : 0), gender),
    boot: BOOTS[(i * 3 + T.short.charCodeAt(1)) % BOOTS.length],
  }));
}
const teamOvr = T => Math.round((T.r.spd + T.r.sht + T.r.pas + T.r.tkl) / 4 * 10) / 10;
// colour clash: the away side wears its change kit when the two home shirts are too alike
function colourDist(a, b) { const A = new THREE.Color(a), B = new THREE.Color(b); return Math.abs(A.r - B.r) + Math.abs(A.g - B.g) + Math.abs(A.b - B.b); }
function kitsFor(H, A) { return [H.home, colourDist(H.home.shirt, A.home.shirt) < 0.6 ? A.away : A.home]; }
