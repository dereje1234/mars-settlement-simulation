/* ============================================================================
   Mars settlement simulator: MATH 2010 final project, Group 7

   Plain JavaScript. No libraries, no server, nothing loaded from outside.

    1. Model and parameters          8. Theory charts
    2. Solver (Runge-Kutta)          9. Circuit view and pole map
    3. Equilibria and eigenvalues   10. Picture of the settlement
    4. Scenarios                    11. Sliders
    5. State and helpers            12. Playback and buttons
    6. Result line and tables       13. Presentation mode
    7. Time charts                  14. Start
   ============================================================================ */
(() => {
  'use strict';

  /** Keeps v between lo and hi. */
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* ==========================================================================
     1. Model and parameters
     dP/dt = P (r R / (H + R) - d)                 population
     dR/dt = B - c P - m R                         resource stock
     dB/dt = (beta P / (K + P) - B) / tau          production rate
     ========================================================================== */

  const REPORT = {
    r: 3e-4, //    maximum birth rate, 1/day
    d: 1e-4, //    death rate, 1/day
    H: 1e5, //     stock at which births reach half their maximum, kg
    c: 3.2, //     use per person, kg/day (published data)
    m: 0.005, //   share of the stock lost per day
    beta: 4000, // maximum production, kg/day
    K: 200, //     workforce that reaches half of beta, people
    tau: 60, //    production delay, days
  };

  // Everything that can happen during a run. Zero length, cargo or crew means "off".
  const NO_EVENTS = {
    stormStart: 100, //  day
    stormLength: 0, //   days
    stormCapacity: 0.3, // share of production capacity left in the storm
    rationing: 0, //     largest cut in use, 0 to 1
    surge: 0, //         largest increase in capacity, 0 to 1
    cargo: 0, //         kg per supply ship
    crew: 0, //          people per supply ship
  };

  const TARGET_DAYS = 15; //  controls start when the stock covers fewer days than this
  const SHIP_INTERVAL = 780; // days between Earth-Mars launch windows

  /** Production (kg/day) that P workers can run. */
  const capacity = (P, q) => (q.beta * P) / (q.K + P);

  /** Shortage signal s: 0 when the stock covers 15 days, 1 when it is empty. */
  function shortage(P, R, q) {
    const target = TARGET_DAYS * q.c * P;
    return target > 0 ? Math.min(1, Math.max(0, (target - R) / target)) : 0;
  }

  /** Use (kg/day) after rationing. */
  const useRate = (P, R, q, ev) => q.c * (1 - ev.rationing * shortage(P, R, q)) * P;

  /** Right-hand side of the three equations. Writes dP, dR, dB into out. */
  function rates(t, P, R, B, q, ev, out) {
    const stock = R > 0 ? R : 0;
    let factor = 1 + ev.surge * shortage(P, stock, q);
    if (t >= ev.stormStart && t < ev.stormStart + ev.stormLength) factor *= ev.stormCapacity;

    out[0] = P * ((q.r * stock) / (q.H + stock) - q.d);
    out[1] = B - useRate(P, stock, q, ev) - q.m * stock;
    if (R <= 0 && out[1] < 0) out[1] = 0; // an empty stock cannot go below zero
    out[2] = (factor * capacity(P, q) - B) / q.tau;
  }

  /* ==========================================================================
     2. Solver: fourth-order Runge-Kutta
     ========================================================================== */

  /**
   * Runs the model.
   * @param q      parameters, as in REPORT
   * @param start  { P, R, B }. Without B, production starts matched to the workforce.
   * @param events changes to NO_EVENTS
   * @param days   length of the run
   * @param marks  population sizes; hits[] gets the day each is first reached
   */
  function simulate(q, start, events, days, marks = [], samples = 1500) {
    const ev = { ...NO_EVENTS, ...events };
    const h = days <= 3000 ? 0.25 : days <= 12000 ? 1 : 4; // step in days
    const steps = Math.round(days / h);
    const every = Math.max(1, Math.floor(steps / samples));
    const hasShips = ev.cargo > 0 || ev.crew > 0;

    let { P, R } = start;
    let B = start.B ?? capacity(P, q);
    const k1 = [0, 0, 0],
      k2 = [0, 0, 0],
      k3 = [0, 0, 0],
      k4 = [0, 0, 0];

    const run = {
      days,
      q,
      ev,
      start,
      t: [],
      P: [],
      R: [],
      B: [],
      use: [],
      minR: R,
      minP: P,
      emptyDays: 0,
      endP: P,
      hits: marks.map((size) => (P >= size ? 0 : null)),
    };
    const save = (t) => {
      run.t.push(t);
      run.P.push(P);
      run.R.push(R);
      run.B.push(B);
      const wanted = useRate(P, R, q, ev);
      run.use.push(R > 0 ? wanted : Math.min(B, wanted)); // an empty stock limits use to B
    };
    save(0);

    for (let i = 1; i <= steps; i++) {
      const t = (i - 1) * h;
      rates(t, P, R, B, q, ev, k1);
      rates(t + h / 2, P + (h / 2) * k1[0], R + (h / 2) * k1[1], B + (h / 2) * k1[2], q, ev, k2);
      rates(t + h / 2, P + (h / 2) * k2[0], R + (h / 2) * k2[1], B + (h / 2) * k2[2], q, ev, k3);
      rates(t + h, P + h * k3[0], R + h * k3[1], B + h * k3[2], q, ev, k4);
      P += (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      R += (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
      B += (h / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);
      if (R < 0) R = 0;

      const now = i * h;
      if (hasShips && now % SHIP_INTERVAL === 0) {
        R += ev.cargo;
        P += ev.crew;
      }
      if (R <= 0) run.emptyDays += h;
      if (R < run.minR) run.minR = R;
      if (P < run.minP) run.minP = P;
      for (let j = 0; j < marks.length; j++) {
        if (run.hits[j] === null && P >= marks[j]) run.hits[j] = now;
      }
      if (i % every === 0 || i === steps) save(now);
    }
    run.endP = P;
    return run;
  }

  /** Value of one series ('P', 'R', 'B' or 'use') at day t, between samples. */
  function valueAt(run, key, t) {
    const times = run.t;
    let i = clamp(Math.floor((t / run.days) * (times.length - 1)), 0, times.length - 2);
    while (i > 0 && times[i] > t) i--;
    while (i < times.length - 2 && times[i + 1] < t) i++;
    const w = clamp((t - times[i]) / (times[i + 1] - times[i]), 0, 1);
    return run[key][i] * (1 - w) + run[key][i + 1] * w;
  }

  /* ==========================================================================
     3. Equilibria and eigenvalues
     ========================================================================== */

  /** Stock at which births equal deaths: R* = d H / (r - d). NaN if r <= d. */
  const balancedStock = (q) => (q.r > q.d ? (q.d * q.H) / (q.r - q.d) : NaN);

  /** Smallest capacity beta, and largest use c, for which E1 and E2 exist. */
  const smallestBeta = (q) => (Math.sqrt(q.c * q.K) + Math.sqrt(q.m * balancedStock(q))) ** 2;
  const largestUse = (q) => Math.max(0, Math.sqrt(q.beta) - Math.sqrt(q.m * balancedStock(q))) ** 2 / q.K;

  /** E0, and E1 and E2 when they exist. They solve c P^2 + (c K + m R* - beta) P + m R* K = 0. */
  function equilibria(q) {
    const list = [{ id: 'E0', name: 'extinction', P: 0, R: 0 }];
    const Rs = balancedStock(q);
    if (Rs > 0) {
      const b = q.c * q.K + q.m * Rs - q.beta;
      const disc = b * b - 4 * q.c * q.m * Rs * q.K;
      if (b < 0 && disc > 0) {
        const root = Math.sqrt(disc);
        list.push({ id: 'E1', name: 'threshold', P: (-b - root) / (2 * q.c), R: Rs });
        list.push({ id: 'E2', name: 'viable settlement', P: (-b + root) / (2 * q.c), R: Rs });
      }
    }
    for (const e of list) {
      e.slope = (q.beta * q.K) / (q.K + e.P) ** 2; // g'(P): production added by one more person
      e.eigenvalues = eigenvalues(e, q);
      e.type = classify(e.eigenvalues);
    }
    return list;
  }

  /** Eigenvalues of the Jacobian as [real, imaginary], largest real part first. */
  function eigenvalues(e, q) {
    const k = 1 / q.tau;
    const bigFirst = (a, b) => b[0] - a[0];
    if (e.id === 'E0')
      return [
        [-q.d, 0],
        [-q.m, 0],
        [-k, 0],
      ].sort(bigFirst);

    // Characteristic polynomial: x^3 + a2 x^2 + a1 x + a0 = 0
    const a = (e.P * q.r * q.H) / (q.H + e.R) ** 2;
    const a2 = q.m + k;
    const a1 = q.m * k + a * q.c;
    const a0 = a * (q.c - e.slope) * k;

    // Cardano: shift x = y - a2/3, so that y^3 + p y + s = 0
    const p = a1 - (a2 * a2) / 3;
    const s = (2 * a2 ** 3) / 27 - (a2 * a1) / 3 + a0;
    const disc = (s * s) / 4 + p ** 3 / 27;
    if (disc <= 0) {
      const size = 2 * Math.sqrt(-p / 3);
      const angle = Math.acos(clamp((3 * s) / (p * size), -1, 1)) / 3;
      return [0, 1, 2].map((i) => [size * Math.cos(angle - (2 * Math.PI * i) / 3) - a2 / 3, 0]).sort(bigFirst);
    }
    const y = Math.cbrt(-s / 2 + Math.sqrt(disc)) + Math.cbrt(-s / 2 - Math.sqrt(disc));
    const real = y - a2 / 3;
    const pairReal = (-a2 - real) / 2;
    const pairImag = Math.sqrt(Math.max(0, -a0 / real - pairReal * pairReal));
    return [
      [real, 0],
      [pairReal, pairImag],
      [pairReal, -pairImag],
    ].sort(bigFirst);
  }

  function classify(values) {
    const growing = values.filter((v) => v[0] > 1e-12).length;
    if (growing) return growing < 3 ? 'Saddle, unstable' : 'Unstable';
    return values.some((v) => v[1] !== 0) ? 'Stable, with oscillation' : 'Stable node';
  }

  /* ==========================================================================
     4. Scenarios
     ========================================================================== */

  const E2 = equilibria(REPORT)[2];
  const SETTLED = { P: E2.P, R: E2.R, B: capacity(E2.P, REPORT) };
  const CREW_OF_6 = { P: 6, R: 50000 };

  // button: text on the button. name: text in legends. compare: runs drawn in grey.
  const SCENARIOS = [
    { group: 'Starting people', id: 'settled', button: '955', name: 'Settled base', days: 3000, start: SETTLED },
    { id: 'six', button: '6', name: '6 people, no ships', days: 6000, start: CREW_OF_6 },
    {
      id: 'sixteen',
      button: '16',
      name: '16 people',
      days: 80000,
      start: { P: 16, R: 50000 },
      compare: ['twentyfive'],
    },
    {
      id: 'twentyfive',
      button: '25',
      name: '25 people',
      days: 80000,
      start: { P: 25, R: 50000 },
      compare: ['sixteen'],
    },

    {
      group: 'Sudden loss',
      id: 'losspeople',
      button: 'People −20%',
      name: '20% of people lost',
      days: 3000,
      start: { ...SETTLED, P: 0.8 * SETTLED.P },
    },
    {
      id: 'lossstock',
      button: 'Stock −50%',
      name: 'Half the stock lost',
      days: 3000,
      start: { ...SETTLED, R: 0.5 * SETTLED.R },
    },
    {
      id: 'lossoutput',
      button: 'Output −50%',
      name: 'Half of production lost',
      days: 3000,
      start: { ...SETTLED, B: 0.5 * SETTLED.B },
    },

    { group: '180-day dust storm', id: 'nostorm', button: 'No storm', name: 'No storm', days: 1500, start: SETTLED },
    {
      id: 'nocontrol',
      button: 'No control',
      name: 'Storm, no control',
      days: 1500,
      start: SETTLED,
      events: { stormLength: 180 },
    },
    {
      id: 'rationing',
      button: 'Rationing',
      name: 'Storm, rationing',
      days: 1500,
      start: SETTLED,
      events: { stormLength: 180, rationing: 0.6 },
      compare: ['nocontrol'],
    },
    {
      id: 'surge',
      button: 'Rationing + surge',
      name: 'Storm, rationing + surge',
      days: 1500,
      start: SETTLED,
      events: { stormLength: 180, rationing: 0.6, surge: 0.6 },
      compare: ['nocontrol', 'rationing'],
    },

    {
      group: 'Crew of 6 with ships',
      id: 'cargo',
      button: 'Cargo',
      name: 'Ships with cargo only',
      days: 12000,
      start: CREW_OF_6,
      events: { cargo: 50000 },
      compare: ['six'],
    },
    {
      id: 'cargopeople',
      button: 'Cargo + people',
      name: 'Ships with cargo and 2 people',
      days: 12000,
      start: CREW_OF_6,
      events: { cargo: 50000, crew: 2 },
      compare: ['cargo'],
    },
  ];
  const scenarioById = (id) => SCENARIOS.find((s) => s.id === id);

  /* ==========================================================================
     5. State and helpers
     ========================================================================== */

  const state = {
    scenario: 'nocontrol',
    q: { ...REPORT },
    start: { ...SETTLED },
    ev: { ...NO_EVENTS },
    days: 1500,
    day: 0,
    playing: false,
    speed: 1,
    edited: false, // true once a slider has been moved
    kept: [], //      runs kept by the viewer for comparison
    bifurcation: 'beta',
    slide: -1, //     -1 when not presenting
  };
  let run; //         current run
  let comparisons = []; // [{ name, run }]
  let points; //      equilibria at the current parameters

  const $ = (id) => document.getElementById(id);
  const presenting = () => state.slide >= 0;
  const textScale = () => (presenting() && innerWidth > 900 ? 1.25 : 1);

  const whole = (v) => Math.round(v).toLocaleString('en-US');
  const tenth = (v) => (v >= 1000 ? whole(v) : (Math.round(v * 10) / 10).toLocaleString('en-US'));
  const percent = (v) => `${Math.round(v * 100)}%`;
  const compact = (v) =>
    v >= 10000
      ? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`
      : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  /** 0.0000596 becomes +5.96×10 to the power −5, as HTML. */
  function scientific(v) {
    if (!v) return '0';
    let power = Math.floor(Math.log10(Math.abs(v)));
    let front = v / 10 ** power;
    if (Math.abs(front) >= 9.995) {
      front /= 10;
      power++;
    }
    return `${front > 0 ? '+' : '−'}${Math.abs(front).toFixed(2)}×10<sup>${String(power).replace('-', '−')}</sup>`;
  }

  /** Solves the current settings and redraws everything. */
  function solve() {
    const { q, start, ev, days } = state;
    points = equilibria(q);
    const [, e1, e2] = points;
    run = simulate(q, start, ev, days, e2 ? [e1.P, 0.9 * e2.P] : []);

    const fromScenario = (scenarioById(state.scenario).compare || []).map(scenarioById);
    comparisons = [
      ...fromScenario.map((s) => ({ name: s.name, run: simulate(q, s.start, s.events, days) })),
      ...(presenting() ? [] : state.kept).map((k) => ({ name: k.name, run: simulate(k.q, k.start, k.ev, days) })),
    ].slice(-3);

    state.day = Math.min(state.day, days);
    showResult();
    drawTimeCharts();
    drawTheorySoon();
    paint();
  }

  function loadScenario(id, day = 0) {
    const s = scenarioById(id);
    state.scenario = id;
    state.q = { ...REPORT };
    state.start = { ...s.start };
    state.ev = { ...NO_EVENTS, ...s.events };
    state.days = s.days;
    state.day = day;
    state.edited = false;
    solve();
    showSliders();
    showButtons();
  }

  /* ==========================================================================
     6. Result line and tables
     ========================================================================== */

  /** One sentence that says what happened in the current run. */
  function verdict() {
    const { q, start, ev, days } = state;
    const [, e1, e2] = points;
    const ships = ev.cargo > 0 || ev.crew > 0;

    if (!e2) {
      if (ships) return 'Without ships, no settlement size can balance at these settings.';
      if (q.r <= q.d) return 'Births can never beat deaths here, so every settlement dies out.';
      return `No size can balance here: capacity must be at least ${whole(smallestBeta(q))} kg/day. Every settlement dies out.`;
    }
    if (run.emptyDays > 0) return `The stock is empty for ${whole(run.emptyDays)} days. Real life support would fail.`;

    const limit = `the threshold of ${e1.P.toFixed(2)} people`;
    if (ships && start.P < e1.P) {
      const day = run.hits[0];
      return day === null
        ? `Ships do not lift the crew past ${limit}.`
        : `Ships lift the crew past ${limit} on day ${whole(day)}, about ${whole(day / 365.25)} years in.`;
    }
    if (run.endP < e1.P) {
      const left = run.endP < 1 ? 'nobody is' : `${tenth(run.endP)} are`;
      return `Below ${limit}, so the settlement shrinks: ${left} left after ${whole(days)} days.`;
    }
    if (ev.stormLength > 0) return `The stock never runs out. Its lowest point is ${whole(run.minR)} kg.`;
    if (start.P < 0.7 * e2.P) {
      const day = run.hits[1];
      return day === null
        ? `Above ${limit}, so it grows, slowly: ${whole(run.endP)} people after ${whole(days)} days.`
        : `Above ${limit}, so it grows to ${tenth(e2.P)}. It takes ${whole(day)} days to reach 90%.`;
    }
    const near = (a, b) => Math.abs(a / b - 1) < 0.001;
    if (near(run.endP, e2.P) && near(run.minP, e2.P) && near(run.minR, e2.R)) {
      return 'In balance: births match deaths, and production matches use and losses.';
    }
    const share = run.endP / e2.P;
    const digits = share > 0.985 && share < 1 ? 1 : 0;
    return `After ${whole(days)} days the population is at ${(share * 100).toFixed(digits)}% of its settled size of ${tenth(e2.P)}.`;
  }

  const figureList = (items) => items.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  const tableRows = (rows) => rows.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');

  const COMPARE_STYLE = [
    { color: 'var(--compare-1)', dash: '' },
    { color: 'var(--compare-1)', dash: '7 4' },
    { color: 'var(--compare-2)', dash: '2 4' },
  ];
  const lineSample = (color, dash, width) =>
    `<svg viewBox="0 0 26 8" aria-hidden="true"><path d="M0 4H26" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash}"/></svg>`;
  const runName = () => (state.edited ? 'Your settings' : scenarioById(state.scenario).name);

  function showResult() {
    $('verdict').textContent = verdict();
    $('runFigures').innerHTML = figureList([
      ['lowest stock, kg', whole(run.minR)],
      ['days stock is empty', whole(run.emptyDays)],
      ['lowest population', tenth(run.minP)],
      ['people at the end', tenth(run.endP)],
    ]);
    const others = comparisons.map(
      (c, i) => `<span>${lineSample(COMPARE_STYLE[i].color, COMPARE_STYLE[i].dash, 2)}${c.name}</span>`,
    );
    $('legend').innerHTML =
      others.length || presenting()
        ? `<span>${lineSample('var(--ink)', '', 3)}<b>${runName()}</b>${others.length ? '(coloured line)' : ''}</span>${others.join('')}`
        : '';
  }

  /** Tables that always use the report's parameters, whatever the sliders say. */
  function showFixedTables() {
    const runScenario = (id) => {
      const s = scenarioById(id);
      return simulate(REPORT, s.start, s.events, s.days);
    };
    const [, e1, e2] = equilibria(REPORT);

    // Four dust storm cases
    const storms = ['nostorm', 'nocontrol', 'rationing', 'surge'].map((id) => ({
      s: scenarioById(id),
      run: runScenario(id),
    }));
    const longest = Math.max(...storms.map((x) => x.run.emptyDays));
    $('stormTable').tBodies[0].innerHTML = tableRows(
      storms.map(({ s, run: r }) => [
        s.button,
        `<span class="meter">${r.emptyDays ? `<i style="width:${(r.emptyDays / longest) * 55}%"></i>` : ''}${whole(r.emptyDays)}</span>`,
        `${whole(r.minR)} kg`,
        r.minP.toFixed(1),
        r.endP.toFixed(1),
      ]),
    );

    // Supply ships for a crew of 6
    const cases = [
      ['Nothing (no ships)', {}],
      ['50,000 kg', { cargo: 50000 }],
      ['150,000 kg', { cargo: 150000 }],
      ['2 people', { crew: 2 }],
      ['50,000 kg and 2 people', { cargo: 50000, crew: 2 }],
    ];
    $('shipTable').tBodies[0].innerHTML = tableRows(
      cases.map(([name, events]) => {
        const r = simulate(REPORT, CREW_OF_6, events, 12000, [e1.P]);
        return [name, r.hits[0] === null ? 'Never' : `Day ${whole(r.hits[0])}`, r.endP.toFixed(1)];
      }),
    );

    // Conditions for survival
    $('needs').innerHTML = figureList([
      ['people at the start, or it shrinks', e1.P.toFixed(2)],
      ['kg per day of production capacity, at least', whole(smallestBeta(REPORT))],
      ['kg used per person per day, at most', largestUse(REPORT).toFixed(2)],
      ['days of stock: start rationing and surge below this', TARGET_DAYS],
    ]);

    // Check against the numbers printed in the report
    const reach90 = (P) => whole(simulate(REPORT, { P, R: 50000 }, {}, 60000, [0.9 * e2.P]).hits[0]);
    $('checkTable').tBodies[0].innerHTML = tableRows([
      ['Threshold E1, people', '16.35', e1.P.toFixed(2)],
      ['Viable size E2, people', '955.5', e2.P.toFixed(1)],
      ['Growing eigenvalue at E1', scientific(5.96e-5), scientific(e1.eigenvalues[0][0])],
      ['Slowest eigenvalue at E2', scientific(-7.76e-4), scientific(e2.eigenvalues[0][0])],
      ['25 people reach 90%, day', 'about 44,100', reach90(25)],
      ['200 people reach 90%, day', 'about 13,700', reach90(200)],
      [
        'Population after 20% loss, day 3,000',
        '0.94 of E2',
        `${(runScenario('losspeople').endP / e2.P).toFixed(2)} of E2`,
      ],
      ['Storm, no control: days empty', '233', whole(storms[1].run.emptyDays)],
      ['Storm, no control: lowest population', '918.6', storms[1].run.minP.toFixed(1)],
      ['Rationing: days empty', '15', whole(storms[2].run.emptyDays)],
      ['Rationing + surge: lowest stock, kg', '7,317', whole(storms[3].run.minR)],
    ]);
  }

  function showEigenTable() {
    const { q } = state;
    const rows = points.map((e) => {
      const complex = e.eigenvalues.some((v) => v[1] !== 0);
      const values = complex ? e.eigenvalues.filter((v) => v[1] >= 0) : e.eigenvalues;
      const number = (v) => scientific(v[0]) + (v[1] ? ` ± ${scientific(v[1]).slice(1)} i` : '');
      const scale = (v) => (v[0] ? `${whole(1 / Math.abs(v[0]))} days ${v[0] > 0 ? 'growth' : 'decay'}` : 'none');
      return [
        `${e.id}, ${e.name}`,
        e.P ? e.P.toFixed(e.P < 100 ? 2 : 1) : '0',
        `${e.slope.toFixed(2)} ${e.slope > q.c ? '&gt;' : '&lt;'} ${q.c.toFixed(1)} kg/day`,
        `<span>${values.map(number).join('<br>')}</span>`,
        `<span>${values.map(scale).join('<br>')}</span>`,
        e.type,
      ];
    });
    const table = $('eigenTable');
    table.tBodies[0].innerHTML = tableRows(rows);
    if (points.length < 3) {
      const reason =
        q.r <= q.d
          ? 'the birth rate must exceed the death rate.'
          : `capacity must be at least ${whole(smallestBeta(q))} kg/day.`;
      table.tBodies[0].insertAdjacentHTML(
        'beforeend',
        `<tr><td colspan="6">No positive equilibrium at these settings: ${reason}</td></tr>`,
      );
    }
    // Column names for the phone layout
    const heads = [...table.tHead.rows[0].cells].map((c) => c.textContent);
    for (const row of table.tBodies[0].rows) [...row.cells].forEach((cell, i) => (cell.dataset.label = heads[i]));
  }

  /* ==========================================================================
     7. Time charts
     ========================================================================== */

  const CHARTS = {
    chartP: { unit: 'people', lines: [['P', 'var(--people)']] },
    chartR: { unit: 'kg', lines: [['R', 'var(--stock)']] },
    chartB: {
      unit: 'kg/day',
      lines: [
        ['use', 'var(--people)'],
        ['B', 'var(--made)'],
      ],
    },
  };
  const frames = {}; // scales of each chart, for the pointer and the moving day line

  /** Round tick values between lo and hi. */
  function ticks(lo, hi, count = 4) {
    const rough = (hi - lo) / count;
    const unit = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].find((k) => k * unit >= rough * 0.999) * unit;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(10));
    return out;
  }

  const line = (d, attributes) => `<path d="${d}" fill="none" ${attributes}/>`;
  const label = (x, y, text, anchor = 'start', cls = '') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${text}</text>`;

  function seriesPath(r, key, X, Y, until = Infinity) {
    const skip = Math.max(1, Math.floor(r.t.length / 420));
    let d = '';
    for (let i = 0; i < r.t.length; i++) {
      if (i % skip && i < r.t.length - 1) continue;
      if (r.t[i] > until) break;
      d += `${d ? 'L' : 'M'}${X(r.t[i]).toFixed(1)} ${Y(r[key][i]).toFixed(1)}`;
    }
    return d;
  }

  const drawTimeCharts = () => Object.keys(CHARTS).forEach(drawTimeChart);

  function drawTimeChart(id) {
    const svg = $(id);
    const W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return;
    const { lines } = CHARTS[id];
    const key = lines[lines.length - 1][0];
    const { ev, days } = state;
    const [, e1, e2] = points;
    const k = textScale();

    // Range of the vertical axis
    const all = [run, ...comparisons.map((c) => c.run)];
    let lo = Infinity,
      hi = -Infinity;
    const include = (v) => {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    };
    all.forEach((r) => r[key].forEach(include));
    if (key === 'B') run.use.forEach(include);

    const guides = [];
    if (e2 && key === 'P') {
      if (lo < 3 * e1.P) guides.push([e1.P, `Threshold ${e1.P.toFixed(2)}`]);
      if (hi > 0.6 * e2.P && lo > 0) guides.push([e2.P, `Settled size ${tenth(e2.P)}`]);
    }
    if (e2 && key === 'R' && e2.R < hi * 2.2 && e2.R > lo * 0.4)
      guides.push([e2.R, `Births = deaths ${compact(e2.R)}`]);
    guides.forEach(([v]) => include(v));
    if (key === 'B' || lo < 0.45 * hi || hi - lo < 0.012 * hi) lo = 0;
    else lo -= (hi - lo) * 0.1;
    hi += (hi - lo) * 0.12 || 1;

    // Scales
    const left = 46 * k,
      right = 10,
      top = 20 * k,
      bottom = 26 * k;
    const X = (t) => left + (t / days) * (W - left - right);
    const Y = (v) => H - bottom - ((v - lo) / (hi - lo)) * (H - top - bottom);
    frames[id] = { X, Y, left, right, top, bottom, W, H };

    let out = '';
    if (ev.stormLength > 0) {
      const a = X(Math.min(ev.stormStart, days)),
        b = X(Math.min(ev.stormStart + ev.stormLength, days));
      out += `<rect x="${a}" y="${top}" width="${b - a}" height="${H - top - bottom}" fill="var(--storm)" opacity="0.6"/>`;
    }
    for (const v of ticks(lo, hi, H < 160 ? 3 : 4)) {
      out +=
        line(`M${left} ${Y(v)}H${W - right}`, 'stroke="var(--line)"') +
        label(left - 7, Y(v) + 4 * k, compact(v), 'end');
    }
    for (const v of ticks(0, days)) {
      const anchor = v === 0 ? 'start' : X(v) > W - 24 * k ? 'end' : 'middle';
      out += label(X(v), H - 7, v === 0 ? 'day 0' : compact(v), anchor);
    }
    out += line(`M${left} ${H - bottom}H${W - right}`, 'stroke="var(--axis)"');

    for (const [v, text] of guides) {
      out += line(`M${left} ${Y(v)}H${W - right}`, 'stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"');
      const y = Y(v) - 6;
      const crowded = (x) => all.some((r) => Math.abs(Y(valueAt(r, key, x)) - (y - 4.5 * k)) < 9 * k);
      const atRight = !crowded(days * 0.97) && !crowded(days * 0.75);
      out += label(atRight ? W - right : left + 6, y, text, atRight ? 'end' : 'start', 'strong halo');
    }
    comparisons.forEach((c, i) => {
      out += line(
        seriesPath(c.run, key, X, Y),
        `stroke="${COMPARE_STYLE[i].color}" stroke-width="2" stroke-dasharray="${COMPARE_STYLE[i].dash}"`,
      );
    });
    for (const [name, color] of lines) {
      out += line(
        seriesPath(run, name, X, Y),
        `stroke="${color}" stroke-width="2" stroke-linejoin="round" opacity="0.38"`,
      );
      out += line(
        '',
        `data-line="${name}" stroke="${color}" stroke-width="${2.6 * k}" stroke-linejoin="round" stroke-linecap="round"`,
      );
    }
    if (key === 'B') {
      let made = Y(valueAt(run, 'B', days * 0.9)),
        used = Y(valueAt(run, 'use', days * 0.9));
      if (made <= used) [made, used] = [made - 8, used + 18 * k];
      else [made, used] = [made + 18 * k, used - 8];
      for (const [text, y] of [
        ['made', made],
        ['used', used],
      ]) {
        out += label(W - right, clamp(y, 12 * k, H - bottom - 5), text, 'end', 'strong halo');
      }
    }
    out += line('', 'data-role="now" stroke="var(--ink)"');
    for (const [name, color] of lines)
      out += `<circle data-dot="${name}" r="${5 * k}" fill="${color}" stroke="var(--bg)" stroke-width="2"/>`;
    out += line('', 'data-role="hover" stroke="var(--soft)"');
    svg.innerHTML = out;
    moveDayLine(id);
  }

  /** Moves the day line, the dots and the bright part of each line to the current day. */
  function moveDayLine(id) {
    const f = frames[id],
      svg = $(id),
      t = state.day;
    if (!f || !svg.firstChild) return;
    svg.querySelector('[data-role="now"]').setAttribute('d', `M${f.X(t)} ${f.top}V${f.H - f.bottom}`);
    svg.querySelectorAll('[data-dot]').forEach((dot) => {
      dot.setAttribute('cx', f.X(t));
      dot.setAttribute('cy', f.Y(valueAt(run, dot.dataset.dot, t)));
    });
    svg.querySelectorAll('[data-line]').forEach((path) => {
      const name = path.dataset.line;
      path.setAttribute('d', `${seriesPath(run, name, f.X, f.Y, t)}L${f.X(t)} ${f.Y(valueAt(run, name, t))}`);
    });
  }

  function showTooltip(event, head, rows) {
    const tip = $('tooltip');
    tip.hidden = false;
    tip.innerHTML = `${head}<br>${rows.map(([value, name]) => `<b>${value}</b> ${name}`).join('<br>')}`;
    const { offsetWidth: w, offsetHeight: h } = tip;
    const x = event.clientX + 14 + w > innerWidth ? event.clientX - w - 14 : event.clientX + 14;
    tip.style.left = `${clamp(x, 6, innerWidth - w - 6)}px`;
    tip.style.top = `${clamp(event.clientY - h - 12, 6, innerHeight - h - 6)}px`;
  }

  /** Point at a chart to read values; click or drag to move to that day. */
  function connectPointer(id) {
    const svg = $(id);
    const { unit, lines } = CHARTS[id];
    const key = lines[lines.length - 1][0];
    let dragging = false;
    const dayAt = (event) => {
      const f = frames[id];
      const x = event.clientX - svg.getBoundingClientRect().left;
      return clamp((x - f.left) / (f.W - f.left - f.right), 0, 1) * state.days;
    };
    const goTo = (day) => {
      state.day = day;
      pause();
      paint();
    };
    svg.addEventListener('pointerdown', (event) => {
      dragging = true;
      goTo(dayAt(event));
    });
    addEventListener('pointerup', () => (dragging = false));
    svg.addEventListener('pointermove', (event) => {
      if (!frames[id]) return;
      const day = dayAt(event),
        f = frames[id];
      if (dragging) goTo(day);
      svg.querySelector('[data-role="hover"]').setAttribute('d', `M${f.X(day)} ${f.top}V${f.H - f.bottom}`);
      const read = (r, name) => `${tenth(valueAt(r, name, day))} ${unit}`;
      const rows = [[read(run, key), key === 'B' ? 'made' : comparisons.length ? runName() : '']];
      if (key === 'B') rows.push([read(run, 'use'), 'used']);
      comparisons.forEach((c) => rows.push([read(c.run, key), c.name + (key === 'B' ? ' (made)' : '')]));
      showTooltip(event, `Day ${whole(day)}${state.days > 10000 ? `, year ${whole(day / 365.25)}` : ''}`, rows);
    });
    svg.addEventListener('pointerleave', () => {
      $('tooltip').hidden = true;
      svg.querySelector('[data-role="hover"]')?.setAttribute('d', '');
    });
  }

  /* ==========================================================================
     8. Theory charts: phase portrait and bifurcation diagram
     ========================================================================== */

  let theoryTimer;
  function drawTheorySoon() {
    clearTimeout(theoryTimer);
    theoryTimer = setTimeout(drawTheory, 90); // waits until a slider stops moving
  }
  function drawTheory() {
    drawPhase();
    drawBifurcation();
    drawCircuit();
    drawPoles();
    showEigenTable();
  }

  const START_SIZES = [2.2, 5, 10, 14, 20, 32, 70, 180, 450, 1400];

  function drawPhase() {
    const svg = $('chartPhase');
    const W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return;
    const { q } = state;
    const [, e1, e2] = points;
    const k = textScale();
    const maxP = Math.max(3000, e2 ? e2.P * 2 : 0);

    // Where the stock settles for a fixed population: dR/dt = 0 with B = g(P)
    const settledStock = (P) => (capacity(P, q) - q.c * P) / Math.max(q.m, 1e-4);
    let peak = 0;
    for (let u = 0; u <= 3.6; u += 0.05) peak = Math.max(peak, settledStock(10 ** u));
    const Rs = balancedStock(q) || 0;
    const maxR = Math.max(peak * 1.2, Math.min(Rs * 1.7, 6e5), 4e4);

    const left = 48 * k,
      right = 12,
      top = 12,
      bottom = 42 * k;
    const X = (P) => left + (Math.log10(clamp(P, 1, maxP)) / Math.log10(maxP)) * (W - left - right);
    const Y = (R) => H - bottom - (clamp(R, 0, maxR) / maxR) * (H - top - bottom);
    frames.phase = { X, Y };

    let out = '';
    for (const v of ticks(0, maxR))
      out +=
        line(`M${left} ${Y(v)}H${W - right}`, 'stroke="var(--line)"') +
        label(left - 7, Y(v) + 4 * k, compact(v), 'end');
    for (const v of [1, 10, 100, 1000])
      out +=
        line(`M${X(v)} ${top}V${H - bottom}`, 'stroke="var(--line)"') + label(X(v), H - 24 * k, whole(v), 'middle');
    out +=
      label((left + W - right) / 2, H - 5, 'people (each step is ten times more)', 'middle') +
      label(left + 4, top + 10 * k, 'stock, kg');

    // Runs from many starting points
    START_SIZES.forEach((P, i) => {
      for (const R of i % 2 ? [maxR] : [maxR * 0.02, maxR * 0.8]) {
        const r = simulate(q, { P, R }, {}, 60000, [], 2500);
        let d = '',
          lastX = -99,
          lastY = -99;
        for (let j = 0; j < r.t.length && r.P[j] >= 1; j++) {
          const x = X(r.P[j]),
            y = Y(r.R[j]);
          if (Math.hypot(x - lastX, y - lastY) < 2.5) continue;
          d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
          lastX = x;
          lastY = y;
        }
        out += line(d, 'stroke="var(--compare-2)" stroke-width="1.3" opacity="0.75"');
      }
    });

    // The curve that every run settles onto, with arrows for the slow drift
    let curve = '';
    for (let u = 0; u <= Math.log10(maxP); u += 0.02) {
      const R = settledStock(10 ** u);
      if (R < 0) break;
      curve += `${curve ? 'L' : 'M'}${X(10 ** u).toFixed(1)} ${Y(R).toFixed(1)}`;
    }
    out += line(curve, `stroke="var(--stock)" stroke-width="${3 * k}"`);
    for (let u = 0.3; u < 3.3; u += 0.32) {
      const P = 10 ** u,
        R = settledStock(P);
      const nearPoint = e2 && [e1, e2].some((e) => Math.abs(Math.log10(P / e.P)) < 0.12);
      if (R <= 0 || nearPoint) continue;
      const grows = Rs > 0 && R > Rs;
      const slope = (Math.atan2(Y(settledStock(P * 1.02)) - Y(R), X(P * 1.02) - X(P)) * 180) / Math.PI;
      out += `<path d="M-5 -6L6 0L-5 6Z" fill="var(--stock)" stroke="var(--bg)" stroke-width="1.5" transform="translate(${X(P)} ${Y(R)}) rotate(${slope + (grows ? 0 : 180)}) scale(${k})"/>`;
    }
    if (Rs && Rs < maxR) {
      out += line(`M${left} ${Y(Rs)}H${W - right}`, 'stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"');
      out += label(left + 6, Y(Rs) - 7, 'Births = deaths', 'start', 'strong halo');
    }
    out += line('', `id="phaseTrail" stroke="var(--people)" stroke-width="${3 * k}" stroke-linejoin="round"`);
    if (e2) {
      const short = W < 430;
      const point = (e, text, filled, dx, anchor) =>
        `<circle cx="${X(e.P)}" cy="${Y(e.R)}" r="${7 * k}" fill="${filled ? 'var(--ink)' : 'var(--bg)'}" stroke="var(--ink)" stroke-width="2.5"/>` +
        label(X(e.P) + dx, Y(e.R) + 24 * k, text, anchor, 'strong halo');
      out += point(e1, `${short ? '' : 'Threshold '}${e1.P.toFixed(2)}`, false, 8, 'start');
      out += point(e2, `${short ? '' : 'Settled '}${tenth(e2.P)}`, true, -10, 'end');
    }
    out += `<circle id="phaseDot" r="${6 * k}" fill="var(--people)" stroke="var(--bg)" stroke-width="2"/>`;
    svg.innerHTML = out;
    movePhaseTrail();
  }

  /** Path of the current run in the phase portrait, up to the current day. */
  function movePhaseTrail() {
    const trail = $('phaseTrail'),
      f = frames.phase;
    if (!trail || !f) return;
    const skip = Math.max(1, Math.floor(run.t.length / 500));
    let d = '';
    for (let i = 0; i < run.t.length && run.t[i] <= state.day; i += skip) {
      if (run.P[i] >= 1) d += `${d ? 'L' : 'M'}${f.X(run.P[i]).toFixed(1)} ${f.Y(run.R[i]).toFixed(1)}`;
    }
    const P = valueAt(run, 'P', state.day);
    const x = f.X(P),
      y = f.Y(valueAt(run, 'R', state.day));
    if (P >= 1) d += `${d ? 'L' : 'M'}${x} ${y}`;
    trail.setAttribute('d', d);
    $('phaseDot').setAttribute('cx', x);
    $('phaseDot').setAttribute('cy', y);
  }

  function drawBifurcation() {
    const svg = $('chartBif');
    const W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return;
    const { q, bifurcation: name } = state;
    const byBeta = name === 'beta';
    const [lo, hi] = byBeta ? [1000, 6000] : [1, 13];
    const k = textScale();
    const left = 48 * k,
      right = 12,
      top = 12,
      bottom = 42 * k;
    const X = (v) => left + ((v - lo) / (hi - lo)) * (W - left - right);
    const Y = (P) => H - bottom - (Math.log10(clamp(P, 1, 1e4)) / 4) * (H - top - bottom);

    let out = '';
    for (const v of [1, 10, 100, 1000, 10000])
      out +=
        line(`M${left} ${Y(v)}H${W - right}`, 'stroke="var(--line)"') +
        label(left - 7, Y(v) + 4 * k, compact(v), 'end');
    for (const v of ticks(lo, hi)) out += label(X(v), H - 24 * k, compact(v), X(v) > W - right - 12 ? 'end' : 'middle');
    out += line(`M${X(q[name])} ${top}V${H - bottom}`, 'stroke="var(--ink)"');
    out += line(`M${left} ${H - bottom}H${W - right}`, 'stroke="var(--axis)"');
    out += label(
      (left + W - right) / 2,
      H - 5,
      byBeta ? 'production capacity β, kg/day' : 'consumption c, kg per person per day',
      'middle',
    );

    // Both branches, with extra points close to where they meet
    const limit = byBeta ? smallestBeta(q) : largestUse(q);
    const inside = limit > lo && limit < hi;
    const values = Array.from({ length: 401 }, (_, i) => lo + ((hi - lo) * i) / 400);
    if (inside) values.push(limit * (byBeta ? 1.00001 : 0.99999));
    values.sort((a, b) => a - b);
    const upper = [],
      lower = [];
    for (const v of values) {
      const [, e1, e2] = equilibria({ ...q, [name]: v });
      if (!e2) continue;
      upper.push([X(v), Y(e2.P)]);
      lower.push([X(v), Y(e1.P)]);
    }
    const join = (list) => list.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    out += line(join(upper), `stroke="var(--made)" stroke-width="${3 * k}"`);
    out += line(join(lower), `stroke="var(--people)" stroke-width="${3 * k}" stroke-dasharray="7 5"`);

    if (upper.length) {
      const last = upper.length - 1;
      const i = byBeta ? last : Math.floor(last / 2);
      const anchor = byBeta ? 'end' : 'start';
      out += label(upper[i][0], upper[i][1] - (byBeta ? 13 : 10), 'Settled size, stable', anchor, 'strong halo');
      out += label(lower[i][0], lower[i][1] + 24 * k, 'Threshold, unstable', anchor, 'strong halo');
      if (inside) {
        const j = byBeta ? 0 : last;
        const y = (upper[j][1] + lower[j][1]) / 2;
        out += `<circle cx="${X(limit)}" cy="${y}" r="5" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/>`;
        out += byBeta
          ? label(X(limit) - 10, y + 5, whole(limit), 'end', 'strong halo')
          : label(X(limit), y - 14, limit.toFixed(2), X(limit) > W - 60 ? 'end' : 'middle', 'strong halo');
      }
    }
    const [, e1, e2] = points;
    if (e2) {
      for (const [e, color] of [
        [e2, 'var(--made)'],
        [e1, 'var(--people)'],
      ]) {
        out += `<circle cx="${X(q[name])}" cy="${Y(e.P)}" r="${6 * k}" fill="${color}" stroke="var(--bg)" stroke-width="2"/>`;
      }
    }
    const nearEdge = X(q[name]) > W - 90 * k;
    out += label(
      X(q[name]) + (nearEdge ? -6 : 6),
      top + 10 * k,
      `now ${byBeta ? whole(q.beta) : q.c.toFixed(1)}`,
      nearEdge ? 'end' : 'start',
      'strong halo',
    );
    svg.innerHTML = out;
  }

  /* ==========================================================================
     9. Circuit view and pole map
     The stock equation dR/dt = B - cP - mR has the form of a circuit node:
     C dV/dt = I(source) - I(load) - V / R(leak), with C = 1 and R(leak) = 1/m.
     ========================================================================== */

  /** All flows (kg/day) and control signals at the current day. */
  function flowsNow() {
    const { q, ev, day } = state;
    const P = valueAt(run, 'P', day),
      R = valueAt(run, 'R', day),
      B = valueAt(run, 'B', day),
      use = valueAt(run, 'use', day);
    const s = shortage(P, R, q);
    const storm = day >= ev.stormStart && day < ev.stormStart + ev.stormLength;
    return {
      P,
      R,
      B,
      use,
      leak: q.m * R,
      net: B - use - q.m * R,
      shed: ev.rationing * s,
      reserve: ev.surge * s,
      storm,
    };
  }

  function drawCircuit() {
    const svg = $('chartCircuit');
    const W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return;
    const k = textScale();
    const top = 92 * k,
      bottom = H - 62 * k,
      mid = (top + bottom) / 2;
    const [xs, xl, xc, xp] = [0.13, 0.38, 0.62, 0.87].map((f) => f * W); // source, leak, capacitor, people
    const wire = 'stroke="var(--ink)" stroke-width="2"';
    const vertical = (x, half) => line(`M${x} ${top}V${mid - half}M${x} ${mid + half}V${bottom}`, wire);

    let out = line(`M${xs} ${top}H${xp}M${xs} ${bottom}H${xp}`, wire);
    out += vertical(xs, 24) + vertical(xl, 26) + vertical(xc, 7) + vertical(xp, 26);
    for (const x of [xl, xc])
      out += `<circle cx="${x}" cy="${top}" r="4" fill="var(--ink)"/><circle cx="${x}" cy="${bottom}" r="4" fill="var(--ink)"/>`;

    // Current source, leak resistor, capacitor, variable load
    out += `<circle cx="${xs}" cy="${mid}" r="24" fill="var(--bg)" stroke="var(--made)" stroke-width="3"/>`;
    out += line(
      `M${xs} ${mid + 13}V${mid - 12}M${xs - 6} ${mid - 5}L${xs} ${mid - 13}L${xs + 6} ${mid - 5}`,
      'stroke="var(--made)" stroke-width="3"',
    );
    out += `<rect x="${xl - 10}" y="${mid - 26}" width="20" height="52" fill="var(--bg)" stroke="var(--soft)" stroke-width="3"/>`;
    out += line(
      `M${xc - 32} ${mid - 7}H${xc + 32}M${xc - 32} ${mid + 7}H${xc + 32}`,
      'stroke="var(--stock)" stroke-width="5"',
    );
    out += `<rect x="${xp - 10}" y="${mid - 26}" width="20" height="52" fill="var(--bg)" stroke="var(--people)" stroke-width="3"/>`;
    out += line(
      `M${xp - 20} ${mid + 20}L${xp + 20} ${mid - 20}M${xp + 10} ${mid - 20}H${xp + 20}V${mid - 10}`,
      'stroke="var(--people)" stroke-width="2"',
    );

    // Controller: senses the stock, acts on the source and on the load
    const boxHalf = Math.min(W * 0.27, 150 * k),
      boxTop = 8,
      boxBottom = 50 * k,
      boxMid = (boxTop + boxBottom) / 2,
      center = W / 2;
    const signal = 'stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="5 4"';
    out += line(`M${xc} ${top}V${boxBottom + 7}`, signal);
    out += `<path d="M${xc - 5} ${boxBottom + 9}L${xc} ${boxBottom + 1}L${xc + 5} ${boxBottom + 9}Z" fill="var(--soft)"/>`;
    out +=
      line(`M${center - boxHalf} ${boxMid}H${xs - 37}V${mid}H${xs - 28}`, signal) +
      line(`M${center + boxHalf} ${boxMid}H${xp + 34}V${mid}H${xp + 14}`, signal);
    out += `<rect id="controllerBox" x="${center - boxHalf}" y="${boxTop}" width="${boxHalf * 2}" height="${boxBottom - boxTop}" rx="6" fill="var(--bg)" stroke="var(--soft)" stroke-width="2"/>`;
    out +=
      label(center, boxMid - 3, 'Controller', 'middle', 'strong') +
      `<text id="controllerText" x="${center}" y="${boxMid + 14 * k}" text-anchor="middle"></text>`;

    // Arrows whose width shows the flow, and live values under each element
    for (const [id, x, color] of [
      ['B', xs, '--made'],
      ['leak', xl, '--soft'],
      ['net', xc, '--stock'],
      ['use', xp, '--people'],
    ]) {
      out += `<path id="flow-${id}" fill="var(${color})" data-x="${x}" data-top="${top + 5}" data-bottom="${mid - (id === 'net' ? 14 : 31)}"/>`;
    }
    const names = [
      ['B', xs, 'Production'],
      ['leak', xl, 'Losses'],
      ['net', xc, 'Stock'],
      ['use', xp, 'People'],
    ];
    for (const [id, x, name] of names) {
      out +=
        label(x, bottom + 22 * k, name, 'middle', 'strong') +
        `<text id="value-${id}" x="${x}" y="${bottom + 41 * k}" text-anchor="middle"></text>`;
    }
    svg.innerHTML = out;
    moveCircuit();
  }

  function moveCircuit() {
    if (!$('controllerBox')) return;
    const now = flowsNow();
    const { ev, q } = state;
    const largest = Math.max(now.B, now.use, now.leak, 1);

    for (const id of ['B', 'leak', 'net', 'use']) {
      const path = $(`flow-${id}`);
      const x = +path.dataset.x,
        a = +path.dataset.top,
        b = +path.dataset.bottom;
      const size = Math.abs(now[id]) / largest;
      if (size < 0.004) {
        path.setAttribute('d', '');
        continue;
      }
      const half = 1.5 + 6 * size,
        head = half + 5,
        tip = Math.min(12, (b - a) * 0.6);
      const up = id === 'B' || now[id] < 0; // the source pushes up; a draining capacitor gives back
      const [from, to, dir] = up ? [b, a, 1] : [a, b, -1];
      path.setAttribute(
        'd',
        `M${x - half} ${from}V${to + dir * tip}H${x - head}L${x} ${to}L${x + head} ${to + dir * tip}H${x + half}V${from}Z`,
      );
    }
    $('value-B').textContent = `${whole(now.B)} kg/day`;
    $('value-leak').textContent = `${whole(now.leak)} kg/day`;
    $('value-net').textContent = `${whole(now.R)} kg`;
    $('value-use').textContent = `${whole(now.use)} kg/day`;

    const active = now.shed > 0 || now.reserve > 0;
    const parts = [];
    if (ev.rationing > 0) parts.push(`load −${percent(now.shed)}`);
    if (ev.surge > 0) parts.push(`reserve +${percent(now.reserve)}`);
    $('controllerText').textContent = parts.length ? parts.join(', ') : 'not connected';
    $('controllerBox').setAttribute('stroke', active ? 'var(--people)' : 'var(--soft)');
    $('controllerBox').setAttribute('stroke-width', active ? 4 : 2);
    const balance =
      Math.abs(now.net) < 1
        ? 'balanced'
        : now.net > 0
          ? `charging, +${whole(now.net)} kg/day`
          : `discharging, −${whole(-now.net)} kg/day`;
    $('chargeState').textContent =
      (now.storm ? `storm: source cut to ${percent(ev.stormCapacity)}, ` : '') +
      (now.R <= 0 && Math.abs(now.net) < 1 ? 'empty' : balance);

    const storm =
      ev.stormLength > 0
        ? `source at ${percent(ev.stormCapacity)} for ${whole(ev.stormLength)} days`
        : 'no storm in this run';
    $('analogyTable').tBodies[0].innerHTML = tableRows([
      ['Resource stock R', 'Charge on a capacitor', `${whole(now.R)} kg`],
      ['Production B', 'Current source', `${whole(now.B)} kg/day`],
      ['People using cP', 'Load current', `${whole(now.use)} kg/day`],
      ['Leaks and spoilage mR', 'Leak resistor, time constant 1/m', `${whole(1 / q.m)} days`],
      ['Production delay τ', 'First-order lag, like an RC low-pass filter', `${whole(q.tau)} days`],
      ['Dust storm', 'Supply drop (brownout)', storm],
      ['Rationing', 'Load shedding', ev.rationing ? `up to ${percent(ev.rationing)}, now ${percent(now.shed)}` : 'off'],
      [
        'Production surge',
        'Reserve generation',
        ev.surge ? `up to ${percent(ev.surge)}, now ${percent(now.reserve)}` : 'off',
      ],
    ]);
  }

  /** Eigenvalues on a scale that is logarithmic on each side of zero. */
  function drawPoles() {
    const svg = $('chartPoles');
    const W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return;
    const k = textScale();
    const left = 8,
      right = 8,
      top = 26 * k,
      bottom = 46 * k;
    const smallest = 1e-5,
      decadesLeft = 4,
      decadesRight = 2;
    const unit = (W - left - right) / (decadesLeft + decadesRight);
    const zero = left + decadesLeft * unit;
    const X = (v) =>
      zero + Math.sign(v) * clamp(Math.log10(Math.abs(v) / smallest), 0, v < 0 ? decadesLeft : decadesRight) * unit;

    let out = `<rect x="${zero}" y="${top}" width="${W - right - zero}" height="${H - top - bottom}" fill="var(--unstable)"/>`;
    out += label(left, 16 * k, 'decays: stable') + label(W - right, 16 * k, 'grows: unstable', 'end');
    const powers = [
      [-1e-2, '−2', '−'],
      [-1e-3, '−3', '−'],
      [-1e-4, '−4', '−'],
      [1e-4, '−4', '+'],
    ];
    for (const [v, power, sign] of powers) {
      out += line(`M${X(v)} ${top}V${H - bottom}`, 'stroke="var(--line)"');
      out += `<text x="${X(v)}" y="${H - 27 * k}" text-anchor="middle">${sign}10<tspan dy="-5" font-size="0.75em">${power}</tspan></text>`;
    }
    out +=
      line(`M${zero} ${top}V${H - bottom}`, 'stroke="var(--ink)" stroke-width="2"') +
      label(zero, H - 27 * k, '0', 'middle');
    out += label(W / 2, H - 6, 'real part of the pole, 1/day (log scale)', 'middle');

    const row = (H - top - bottom) / 3;
    points.forEach((e, i) => {
      const y = top + row * (i + 0.62);
      out += line(`M${left} ${y}H${W - right}`, 'stroke="var(--axis)"');
      out += label(left, y - row * 0.36, `${e.id}, ${e.name}`, 'start', 'strong halo');
      for (const [re, im] of e.eigenvalues) {
        if (im < 0) continue;
        const x = X(re),
          s = 7 * k;
        out += line(
          `M${x - s} ${y - s}L${x + s} ${y + s}M${x + s} ${y - s}L${x - s} ${y + s}`,
          `stroke="${re > 0 ? 'var(--people)' : 'var(--made)'}" stroke-width="${3.5 * k}" stroke-linecap="round"`,
        );
        if (im > 0) out += label(x, y + 24 * k, 'complex pair', 'middle', 'halo');
      }
    });
    if (points.length < 3)
      out += label(left, top + row * 1.6, 'E1 and E2 do not exist at these settings', 'start', 'strong');
    svg.innerHTML = out;
  }

  /* ==========================================================================
     10. Picture of the settlement (canvas)
     ========================================================================== */

  const canvas = $('sceneCanvas');
  const ctx = canvas.getContext('2d');
  const isDark = () => document.documentElement.dataset.theme === 'dark';
  let backdrop,
    backdropKey = '';
  let crowd = { slots: -1 };
  let stormClock = 0; // seconds of playback, moves the dust

  function gradient(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    return g;
  }
  function ellipse(c, x, y, rx, ry, color) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    c.fill();
  }
  const shadow = (x, y, rx, ry) => ellipse(ctx, x, y, rx, ry, '#3a100744');

  /** Rounded rectangle path, for browsers without roundRect too. */
  function roundedRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /** Sky, hills and ground. Drawn once and reused until the size or theme changes. */
  function makeBackdrop(W, H, ratio, groundY, dark) {
    const layer = document.createElement('canvas');
    layer.width = W * ratio;
    layer.height = H * ratio;
    const c = layer.getContext('2d');
    c.scale(ratio, ratio);

    c.fillStyle = gradient(
      c,
      0,
      0,
      0,
      groundY,
      dark
        ? [
            [0, '#1c1220'],
            [0.6, '#4a3a4c'],
            [1, '#7f8fa6'],
          ]
        : [
            [0, '#e3a878'],
            [0.65, '#f2cba6'],
            [1, '#fbe4cc'],
          ],
    );
    c.fillRect(0, 0, W, groundY + 4);
    const sunX = W * 0.57,
      sunY = groundY - (dark ? 34 : 66);
    ellipse(c, sunX, sunY, 30, 30, dark ? '#9fc3e655' : '#fff6e666');
    ellipse(c, sunX, sunY, 13, 13, dark ? '#dcefff' : '#fffaf0');

    const hills = (base, wave, color, seed) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, groundY + 4);
      c.lineTo(0, groundY - base);
      const step = W / 24;
      for (let i = 0; i <= 24; i++) {
        const x = i * step;
        const y = groundY - base - wave * 0.5 * (Math.sin(i * 1.3 + seed) + 1.4 * Math.sin(i * 0.47 + seed * 2));
        c.bezierCurveTo(x - step * 0.6, y, x - step * 0.35, y, x, y);
      }
      c.lineTo(W, groundY + 4);
      c.fill();
    };
    hills(34, 22, dark ? '#5f5563' : '#ecb58d', 1.2);
    hills(16, 13, dark ? '#4d3238' : '#d58a5f', 4);

    c.fillStyle = gradient(
      c,
      0,
      groundY,
      0,
      H,
      dark
        ? [
            [0, '#84402a'],
            [1, '#6a2616'],
          ]
        : [
            [0, '#c9683f'],
            [1, '#9c3d24'],
          ],
    );
    c.fillRect(0, groundY, W, H - groundY);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // same rocks every time
    for (let i = 0; i < 46; i++) {
      const x = random() * W,
        y = groundY + 8 + random() * (H - groundY - 10);
      const r = (1.5 + random() * 4) * (0.5 + (y - groundY) / (H - groundY));
      ellipse(c, x + r * 0.7, y + r * 0.3, r * 1.5, r * 0.5, '#3a100733');
      ellipse(c, x, y, r, r * 0.6, dark ? '#a4583d' : '#dd8a60');
    }
    return layer;
  }

  // Places for the homes: [x, y, radius], in the order they are built
  const HOMES = [
    [0, 10, 48],
    [-84, 12, 37],
    [86, 12, 39],
    [-150, 7, 28],
    [154, 7, 30],
    [-42, -3, 31],
    [46, -3, 29],
    [-116, -4, 23],
    [118, -4, 24],
    [198, 2, 20],
    [-194, 2, 20],
    [4, -6, 26],
  ];

  function drawHome(x, y, r, lit, dark) {
    shadow(x + r * 0.5, y + 1, r * 1.25, r * 0.17);
    const rim = r * 0.92;
    ctx.fillStyle = gradient(
      ctx,
      x - r,
      0,
      x + r,
      0,
      dark
        ? [
            [0, '#cfe0ec'],
            [0.45, '#8fa9bd'],
            [1, '#4e6172'],
          ]
        : [
            [0, '#ffffff'],
            [0.45, '#e8eef0'],
            [1, '#a9b7bb'],
          ],
    );
    ctx.beginPath();
    ctx.ellipse(x, y, r, rim, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = dark ? '#33445266' : '#6d7f8566';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const k of [0.35, 0.72]) {
      ctx.moveTo(x - r * k, y);
      ctx.ellipse(x, y, r * k, rim, 0, Math.PI, 0);
    }
    ctx.moveTo(x - r * 0.86, y - r * 0.47);
    ctx.lineTo(x + r * 0.86, y - r * 0.47);
    ctx.stroke();
    ctx.fillStyle = lit ? '#ffc45c' : '#5b4a48'; // windows go dark when the stock is empty
    for (const k of [-0.62, -0.33, 0.33, 0.62]) ctx.fillRect(x + k * r - r * 0.065, y - r * 0.3, r * 0.13, r * 0.13);
    ctx.fillStyle = '#5a2a1d';
    ctx.beginPath();
    ctx.arc(x, y - r * 0.19, r * 0.13, Math.PI, 0);
    ctx.lineTo(x + r * 0.13, y);
    ctx.lineTo(x - r * 0.13, y);
    ctx.fill();
    ctx.fillStyle = dark ? '#8b9caa' : '#c4ced0';
    ctx.fillRect(x - r * 1.04, y - r * 0.05, r * 2.08, r * 0.07);
  }

  function drawPerson(x, y, h, missing) {
    if (missing) {
      ctx.strokeStyle = '#ffffffb0';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      roundedRect(ctx, x - h * 0.2, y - h * 0.68, h * 0.4, h * 0.68, h * 0.12);
      ctx.moveTo(x + h * 0.19, y - h * 0.84);
      ctx.arc(x, y - h * 0.84, h * 0.19, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    shadow(x + h * 0.2, y, h * 0.34, h * 0.08);
    ctx.fillStyle = '#fff4ea';
    ctx.beginPath();
    roundedRect(ctx, x - h * 0.2, y - h * 0.7, h * 0.4, h * 0.52, h * 0.12);
    ctx.fill();
    ctx.fillRect(x - h * 0.17, y - h * 0.25, h * 0.14, h * 0.25);
    ctx.fillRect(x + h * 0.03, y - h * 0.25, h * 0.14, h * 0.25);
    ellipse(ctx, x, y - h * 0.84, h * 0.2, h * 0.2, '#fff4ea');
    if (h > 8) ellipse(ctx, x + h * 0.04, y - h * 0.84, h * 0.12, h * 0.09, '#7c2b16');
  }

  function drawTank(x, y, w, h, level) {
    shadow(x + w * 0.75, y, w * 0.7, w * 0.14);
    ctx.fillStyle = '#e9eef066';
    ctx.beginPath();
    roundedRect(ctx, x, y - h, w, h, w * 0.3);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = gradient(ctx, x, 0, x + w, 0, [
      [0, '#5fb0f5'],
      [1, '#1763b3'],
    ]);
    ctx.fillRect(x, y - h * level, w, h * level);
    ctx.fillStyle = '#ffffff55';
    ctx.fillRect(x + w * 0.16, y - h, w * 0.12, h);
    ctx.restore();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    roundedRect(ctx, x, y - h, w, h, w * 0.3);
    ctx.stroke();
  }

  function drawGreenhouse(x, y, r, output) {
    const shape = () => {
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI, 0);
      ctx.closePath();
    };
    shadow(x + r * 0.4, y, r * 1.2, r * 0.16);
    ctx.fillStyle = '#6a3a2c';
    shape();
    ctx.fill();
    if (output > 0.01) {
      ctx.globalAlpha = output;
      ctx.fillStyle = '#38c794';
      shape();
      ctx.fill();
      for (const k of [-0.55, -0.18, 0.18, 0.55]) ellipse(ctx, x + k * r, y - r * 0.18, r * 0.13, r * 0.26, '#0b6b4c');
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    shape();
    ctx.stroke();
  }

  function drawShip(x, y, h, landing) {
    if (landing) {
      ctx.fillStyle = '#ffe2a8';
      ctx.beginPath();
      ctx.moveTo(x - h * 0.1, y - h * 0.14);
      ctx.lineTo(x, y + h * 0.2);
      ctx.lineTo(x + h * 0.1, y - h * 0.14);
      ctx.fill();
    } else shadow(x + h * 0.2, y, h * 0.5, h * 0.07);
    ctx.strokeStyle = '#e9d9cd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(x + side * h * 0.14, y - h * 0.2);
      ctx.lineTo(x + side * h * 0.3, y);
    }
    ctx.stroke();
    const w = h * 0.17;
    ctx.fillStyle = gradient(ctx, x - w, 0, x + w, 0, [
      [0, '#ffffff'],
      [1, '#b9a9a2'],
    ]);
    ctx.beginPath();
    ctx.moveTo(x - w, y - h * 0.14);
    ctx.lineTo(x - w, y - h * 0.62);
    ctx.quadraticCurveTo(x - w * 0.8, y - h * 0.92, x, y - h);
    ctx.quadraticCurveTo(x + w * 0.8, y - h * 0.92, x + w, y - h * 0.62);
    ctx.lineTo(x + w, y - h * 0.14);
    ctx.fill();
    ctx.fillStyle = '#d4441c';
    ctx.fillRect(x - w, y - h * 0.36, w * 2, h * 0.07);
    ellipse(ctx, x, y - h * 0.62, h * 0.065, h * 0.065, '#35130b');
  }

  function drawScene(P, R, B) {
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    if (!W || !H) return;
    const { q, ev, day } = state;
    const ratio = Math.min(2, devicePixelRatio || 1),
      dark = isDark();
    if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
      canvas.width = Math.round(W * ratio);
      canvas.height = Math.round(H * ratio);
    }
    const u = clamp(Math.min(W / 1120, H / 240), 0.62, 1.6); // drawing scale
    const ground = clamp(H * 0.36, 118, 200);
    const groundY = H - ground;
    const key = [W, H, ratio, dark].join();
    if (key !== backdropKey) {
      backdrop = makeBackdrop(W, H, ratio, groundY, dark);
      backdropKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(backdrop, 0, 0);
    ctx.scale(ratio, ratio);

    // Storm strength for the picture: fades in and out over a few days
    const sinceStart = (day - ev.stormStart) / 8 + 0.5,
      untilEnd = (ev.stormStart + ev.stormLength - day) / 8 + 0.5;
    const storm =
      ev.stormLength > 0 ? clamp(Math.min(sinceStart, untilEnd), 0, 1) * (0.35 + 0.65 * (1 - ev.stormCapacity)) : 0;
    if (storm) {
      ctx.globalAlpha = storm * 0.75;
      ctx.fillStyle = dark ? '#5d3420' : '#cf8a55';
      ctx.fillRect(0, 0, W, groundY);
      ctx.globalAlpha = 1;
    }

    const middle = W / 2,
      side = Math.min(352 * u, middle - 16),
      baseY = groundY + 16 * u;

    // Stock: four tanks, sized so that the fullest day of the run fits
    let fullest = 0;
    for (const v of run.R) if (v > fullest) fullest = v;
    const tankSize = [5e3, 1e4, 2e4, 25e3, 5e4, 75e3, 1e5, 2e5, 5e5, 1e6].find((v) => v * 4 >= fullest) || 2e6;
    const tankX = Math.max(16, middle - side - 8 * u),
      tankW = 24 * u;
    for (let i = 0; i < 4; i++) drawTank(tankX + i * tankW * 1.22, baseY, tankW, 66 * u, clamp(R / tankSize - i, 0, 1));

    // Production: one greenhouse bay for each 500 kg/day
    const bays = clamp(Math.ceil(q.beta / 500), 1, 12),
      front = Math.ceil(bays / 2),
      bayR = 15 * u;
    const bayX = Math.min(W - 16 - bayR, middle + side + 30 * u);
    for (let i = bays - 1; i >= 0; i--) {
      const back = i >= front,
        column = front - 1 - (back ? i - front : i);
      const x = bayX - column * bayR * 2.1 - (back ? bayR * 0.4 : 0);
      drawGreenhouse(x, back ? groundY - 7 * u : baseY, back ? bayR * 0.86 : bayR, clamp(B / 500 - i, 0, 1));
    }

    // Homes: one for each 100 people
    const homes = clamp(Math.ceil(P / 100), P >= 0.5 ? 1 : 0, HOMES.length);
    const spread = u * clamp(W / 640, 0.64, 1);
    HOMES.slice(0, homes)
      .sort((a, b) => a[1] - b[1])
      .forEach(([x, y, r]) => drawHome(middle + x * spread, groundY + y * u, r * spread, R > 0, dark));

    // Supply ship: comes down at the end of each interval, stays for the first half
    if (ev.cargo > 0 || ev.crew > 0) {
      const phase = (day % SHIP_INTERVAL) / SHIP_INTERVAL;
      const x = middle + (homes > 5 ? 232 : 140) * u,
        y = groundY + 20 * u;
      if (day >= SHIP_INTERVAL && phase < 0.5) drawShip(x, y, 74 * u, false);
      else if (phase > 0.8) drawShip(x, y - ((1 - phase) / 0.2) * 120 * u, 74 * u, true);
    }

    // People: one figure each, plus outlines for those missing to reach the threshold
    const threshold = points[1]?.P || 0;
    const count = Math.round(P);
    const slots = Math.max(count < threshold ? Math.ceil(threshold) : count, 1);
    const zoom = 1 + 1.5 * (1 - clamp(Math.log(slots / 20) / Math.log(40), 0, 1)); // small crews are drawn larger
    const gapX = Math.min(12.4 * u * zoom, (W * 0.47) / Math.sqrt(slots));
    const gapY = Math.min(gapX * 0.2, (ground * 0.22) / Math.sqrt(slots));
    if (crowd.slots !== slots || crowd.count !== count) {
      const places = [];
      for (let i = 0; i < slots; i++) {
        const radius = Math.sqrt(i + 0.4),
          angle = i * 2.399963; // sunflower pattern
        places.push([Math.cos(angle) * radius, Math.sin(angle) * radius, i >= count]);
      }
      crowd = { slots, count, places: places.sort((a, b) => a[1] - b[1]) };
    }
    const crowdY = groundY + ground * 0.61,
      height = Math.max(6.5, 11 * u * zoom);
    for (const [x, y, missing] of crowd.places) drawPerson(middle + x * gapX, crowdY + y * gapY, height, missing);

    // Dust in the air
    if (storm) {
      ctx.globalAlpha = storm * 0.34;
      ctx.fillStyle = '#c9763f';
      ctx.fillRect(0, groundY - 110 * u, W, H);
      ctx.globalAlpha = storm * 0.5;
      ctx.strokeStyle = '#f6cfa4';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 70; i++) {
        const x = ((i * 197.3 + stormClock * (260 + (i % 7) * 50)) % (W + 160)) - 90,
          y = H * (((i * 61.8) % 100) / 100);
        ctx.moveTo(x, y);
        ctx.lineTo(x + 30 + ((i * 37) % 60), y - 2);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.font = `500 ${Math.round(13 * clamp(u, 1, 1.35))}px Barlow, system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    const labelY = baseY + 7 + 13 * clamp(u, 1, 1.35);
    ctx.textAlign = 'left';
    ctx.fillText(`1 tank = ${whole(tankSize)} kg`, tankX, labelY);
    ctx.textAlign = 'right';
    ctx.fillText('1 bay = 500 kg/day', bayX + bayR, labelY);
    ctx.textAlign = 'center';
    ctx.fillText(
      count < threshold
        ? `1 figure = 1 person, outlines are missing to reach ${threshold.toFixed(2)}`
        : '1 figure = 1 person',
      middle,
      H - 8,
    );
  }

  /** Redraws everything that depends on the current day. */
  function paint() {
    const { day, days, q } = state;
    const P = valueAt(run, 'P', day),
      R = valueAt(run, 'R', day),
      B = valueAt(run, 'B', day);
    const cover = P > 0.01 ? R / (q.c * P) : 0;
    $('liveDay').textContent = whole(day);
    $('livePeople').textContent = P < 20 ? P.toFixed(1) : whole(P);
    $('liveStock').textContent = cover > 999 ? '999+' : cover.toFixed(cover < 100 ? 1 : 0);
    $('liveMade').textContent = whole(B);
    $('timeline').value = (day / days) * 1000;
    $('timeline').setAttribute('aria-valuetext', `Day ${whole(day)}`);
    canvas.setAttribute(
      'aria-label',
      `Mars settlement on day ${whole(day)}: ${whole(P)} people, stock ${whole(R)} kg, production ${whole(B)} kg per day`,
    );
    drawScene(P, R, B);
    Object.keys(CHARTS).forEach(moveDayLine);
    movePhaseTrail();
    moveCircuit();
  }

  /* ==========================================================================
     11. Sliders
     ========================================================================== */

  const perDay = (v) => `${(v * 1e4).toFixed(1)}×10<sup>−4</sup> /day`;
  const orNone = (format, none) => (v) => (v ? format(v) : none);

  // part: which object in state. log: slider position is log10 of the value.
  const SLIDER_GROUPS = [
    {
      title: 'Starting point',
      sliders: [
        { part: 'start', key: 'P', label: 'People', min: 0, max: 3.2, step: 0.005, log: true, show: tenth },
        { part: 'start', key: 'R', label: 'Stock', min: 0, max: 300000, step: 1000, show: (v) => `${whole(v)} kg` },
      ],
    },
    {
      title: 'Dust storm',
      sliders: [
        {
          part: 'ev',
          key: 'stormLength',
          label: 'Length',
          min: 0,
          max: 720,
          step: 10,
          show: orNone((v) => `${whole(v)} days`, 'no storm'),
        },
        { part: 'ev', key: 'stormCapacity', label: 'Capacity left', min: 0, max: 1, step: 0.05, show: percent },
        { part: 'ev', key: 'stormStart', label: 'Starts on day', min: 0, max: 1000, step: 10, show: whole },
      ],
    },
    {
      title: 'Controls when stock is short',
      sliders: [
        {
          part: 'ev',
          key: 'rationing',
          label: 'Rationing, up to',
          min: 0,
          max: 1,
          step: 0.05,
          show: orNone((v) => `−${percent(v)} use`, 'off'),
        },
        {
          part: 'ev',
          key: 'surge',
          label: 'Production surge, up to',
          min: 0,
          max: 1,
          step: 0.05,
          show: orNone((v) => `+${percent(v)}`, 'off'),
        },
      ],
    },
    {
      title: 'Supply ship every 780 days',
      sliders: [
        {
          part: 'ev',
          key: 'cargo',
          label: 'Cargo',
          min: 0,
          max: 500000,
          step: 5000,
          show: orNone((v) => `${whole(v)} kg`, 'none'),
        },
        { part: 'ev', key: 'crew', label: 'New people', min: 0, max: 10, step: 1, show: orNone(whole, 'none') },
      ],
    },
    {
      title: 'Model parameters: resources',
      wide: true,
      sliders: [
        {
          part: 'q',
          key: 'beta',
          label: 'Max production β',
          min: 1000,
          max: 6000,
          step: 10,
          show: (v) => `${whole(v)} kg/day`,
        },
        {
          part: 'q',
          key: 'c',
          label: 'Use per person c',
          min: 1,
          max: 12,
          step: 0.1,
          show: (v) => `${v.toFixed(1)} kg/day`,
        },
        { part: 'q', key: 'K', label: 'Crew at half output K', min: 50, max: 600, step: 10, show: whole },
        {
          part: 'q',
          key: 'm',
          label: 'Stock lost per day m',
          min: 0.001,
          max: 0.02,
          step: 0.0005,
          show: (v) => `${(v * 100).toFixed(2)}%`,
        },
      ],
    },
    {
      title: 'Model parameters: people and delay',
      wide: true,
      sliders: [
        { part: 'q', key: 'r', label: 'Max birth rate r', min: 0.5e-4, max: 6e-4, step: 1e-5, show: perDay },
        { part: 'q', key: 'd', label: 'Death rate d', min: 0.5e-4, max: 3e-4, step: 1e-5, show: perDay },
        {
          part: 'q',
          key: 'H',
          label: 'Half-birth-rate stock H',
          min: 20000,
          max: 300000,
          step: 10000,
          show: (v) => `${whole(v)} kg`,
        },
        {
          part: 'q',
          key: 'tau',
          label: 'Production delay τ',
          min: 10,
          max: 365,
          step: 5,
          show: (v) => `${whole(v)} days`,
        },
      ],
    },
  ];
  const SLIDERS = SLIDER_GROUPS.flatMap((g) => g.sliders);
  const sliderId = (s) => `slider-${s.part}-${s.key}`;

  function makeSliders() {
    $('sliders').innerHTML = SLIDER_GROUPS.map(
      (g) =>
        `<div${g.wide ? ' class="wide"' : ''}><h3>${g.title}</h3><div>${g.sliders
          .map(
            (s) => `<label for="${sliderId(s)}"><span>${s.label}</span><output id="${sliderId(s)}-value"></output>
          <input type="range" id="${sliderId(s)}" min="${s.min}" max="${s.max}" step="${s.step}"></label>`,
          )
          .join('')}</div></div>`,
    ).join('');
    let frame;
    for (const s of SLIDERS) {
      $(sliderId(s)).addEventListener('input', (event) => {
        const position = +event.target.value;
        state[s.part][s.key] = s.log ? Math.max(1, Math.round(10 ** position)) : position;
        if (s.part === 'start' && s.key === 'P') delete state.start.B; // production follows the new workforce
        state.edited = true;
        showSliders(s);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          solve();
          showButtons();
        });
      });
    }
  }

  function showSliders(moving) {
    for (const s of SLIDERS) {
      const value = state[s.part][s.key];
      $(`${sliderId(s)}-value`).innerHTML = s.show(value);
      if (s !== moving) $(sliderId(s)).value = s.log ? Math.log10(value) : value;
    }
  }

  /* ==========================================================================
     12. Playback and buttons
     ========================================================================== */

  const RUN_SECONDS = 14; // one full run at normal speed
  let lastFrame = 0;

  function play() {
    if (state.day >= state.days) state.day = 0;
    lastFrame = 0;
    if (!state.playing) {
      state.playing = true;
      requestAnimationFrame(tick);
    }
    showButtons();
  }
  function pause() {
    if (!state.playing) return;
    state.playing = false;
    showButtons();
  }
  function tick(time) {
    if (!state.playing) return;
    const seconds = lastFrame ? Math.min(0.1, (time - lastFrame) / 1000) : 0;
    lastFrame = time;
    stormClock += seconds;
    state.day = Math.min(state.days, state.day + (seconds * state.days * state.speed) / RUN_SECONDS);
    if (state.day >= state.days) state.playing = false;
    paint();
    if (state.playing) requestAnimationFrame(tick);
    else showButtons();
  }

  function showButtons() {
    document
      .querySelectorAll('[data-scenario]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.scenario === state.scenario));
    $('playButton').textContent = $('slidePlay').textContent = state.playing ? 'Pause' : 'Play';
    $('runLength').value = state.days;
    $('clearButton').hidden = !state.kept.length;
  }

  function makeScenarioButtons() {
    const groups = [];
    for (const s of SCENARIOS) {
      if (s.group) groups.push({ title: s.group, items: [] });
      groups[groups.length - 1].items.push(s);
    }
    $('scenarioButtons').innerHTML = groups
      .map(
        (g) =>
          `<div><h3>${g.title}</h3><div class="row">${g.items
            .map((s) => `<button type="button" data-scenario="${s.id}" aria-label="${s.name}">${s.button}</button>`)
            .join('')}</div></div>`,
      )
      .join('');
    $('scenarioButtons').addEventListener('click', (event) => {
      const button = event.target.closest('[data-scenario]');
      if (!button) return;
      loadScenario(button.dataset.scenario);
      play();
      try {
        history.replaceState(null, '', `#run-${button.dataset.scenario}`); // the address now opens this scenario
      } catch {
        /* some browsers refuse this for local files */
      }
    });
  }

  /** Saves the current run as a spreadsheet file. */
  function downloadCsv() {
    const rows = ['day,population,stock_kg,production_kg_per_day,use_kg_per_day'];
    for (let i = 0; i < run.t.length; i++) {
      rows.push(
        [run.t[i], run.P[i].toFixed(3), run.R[i].toFixed(1), run.B[i].toFixed(2), run.use[i].toFixed(2)].join(','),
      );
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    link.download = `mars-${state.edited ? 'my-settings' : state.scenario}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $('themeButton').textContent = theme === 'dark' ? 'Light' : 'Dark';
    try {
      localStorage.setItem('mars-theme', theme);
    } catch {
      /* private browsing: the choice is just not remembered */
    }
  }

  function connectButtons() {
    $('playButton').addEventListener('click', () => (state.playing ? pause() : play()));
    $('restartButton').addEventListener('click', () => {
      state.day = 0;
      play();
    });
    $('timeline').addEventListener('input', (event) => {
      state.day = (event.target.value / 1000) * state.days;
      pause();
      paint();
    });
    $('runLength').innerHTML = [1500, 3000, 6000, 12000, 20000, 80000]
      .map((v) => `<option value="${v}">${whole(v)} days</option>`)
      .join('');
    $('runLength').addEventListener('change', (event) => {
      state.days = +event.target.value;
      state.day = 0;
      solve();
    });
    $('playSpeed').addEventListener('change', (event) => (state.speed = +event.target.value));

    $('keepButton').addEventListener('click', () => {
      const { q, start, ev } = state;
      const name = state.edited
        ? `Kept: ${whole(start.P)} people, β ${whole(q.beta)}, c ${q.c.toFixed(1)}`
        : `Kept: ${runName()}`;
      state.kept = [...state.kept, { name, q: { ...q }, start: { ...start }, ev: { ...ev } }].slice(-2);
      solve();
      showButtons();
    });
    $('clearButton').addEventListener('click', () => {
      state.kept = [];
      solve();
      showButtons();
    });
    $('resetButton').addEventListener('click', () => loadScenario(state.scenario, state.day));
    $('csvButton').addEventListener('click', downloadCsv);

    const chooseBifurcation = (name) => () => {
      state.bifurcation = name;
      $('byBeta').setAttribute('aria-pressed', name === 'beta');
      $('byC').setAttribute('aria-pressed', name === 'c');
      drawBifurcation();
    };
    $('byBeta').addEventListener('click', chooseBifurcation('beta'));
    $('byC').addEventListener('click', chooseBifurcation('c'));

    $('themeButton').addEventListener('click', () => {
      setTheme(isDark() ? 'light' : 'dark');
      paint();
    });
  }

  /* ==========================================================================
     13. Presentation mode
     Right arrow or Page Down: next. Left arrow or Page Up: back.
     Space: play or pause. Escape: leave.
     ========================================================================== */

  // view: which sections are shown. They carry the same word in data-view.
  const SLIDES = [
    {
      view: 'sim',
      run: 'settled',
      title: 'Can a Mars settlement keep itself alive?',
      text: 'Oxygen, water and food are one shared stock. People use it up, and people refill it. At 955 people everything balances.',
    },
    {
      view: 'sim',
      run: 'six',
      title: 'Six people are too few',
      text: 'This is the crew size in NASA’s plan. The outlines are the people missing to reach the threshold of 16.35. The group slowly shrinks.',
    },
    {
      view: 'sim',
      run: 'twentyfive',
      title: 'Twenty-five people grow, sixteen shrink',
      text: 'Both start with the same 50,000 kg. The dividing line is 16.35 people, the saddle point E1.',
    },
    {
      view: 'theory',
      run: 'twentyfive',
      title: 'Why there is a threshold',
      text: 'The stock settles onto the blue curve first. Then the population creeps right where the stock is above the dashed line, and left where it is below.',
    },
    {
      view: 'sim',
      run: 'nocontrol',
      title: 'A dust storm empties the stock',
      text: 'Production falls to 30% for 180 days. Without control the stock is empty for 233 days.',
    },
    {
      view: 'sim',
      run: 'rationing',
      title: 'Rationing helps, but not enough',
      text: 'Use is cut by up to 60% when the stock covers fewer than 15 days. The stock is still empty for 15 days.',
    },
    {
      view: 'sim',
      run: 'surge',
      title: 'Rationing plus a production surge works',
      text: 'With both controls the stock never runs out. Its lowest point is 7,317 kg.',
    },
    {
      view: 'storms',
      run: 'surge',
      title: 'All four cases side by side',
      text: 'We judge survival by the stock, because an empty stock means life support has failed.',
    },
    {
      view: 'electrical',
      run: 'surge',
      title: 'The same system as a circuit',
      text: 'Production is a current source, the stock is a capacitor, and people are the load. The controller sheds load and brings in reserve generation.',
    },
    {
      view: 'sim',
      run: 'cargo',
      title: 'Cargo alone does not save six people',
      text: 'A ship brings 50,000 kg every 780 days. Most of it is lost before the next ship lands, so the group still shrinks.',
    },
    {
      view: 'sim',
      run: 'cargopeople',
      title: 'Two more people on each ship do',
      text: 'The crew passes the threshold on day 4,680, about 13 years in. After that it can grow by itself.',
    },
    {
      view: 'needs',
      run: 'settled',
      title: 'People first, then supplies',
      text: 'Below the threshold the settlement shrinks until it is gone. Above it, it survives this storm if rationing and the surge start while there is still stock left.',
    },
  ];

  function showSlide(index) {
    state.slide = clamp(index, 0, SLIDES.length - 1);
    const slide = SLIDES[state.slide];
    document.body.classList.add('presenting');
    document.body.dataset.view = slide.view;
    document.querySelectorAll('main > section').forEach((section) => {
      section.classList.toggle('on', (section.dataset.view || '').split(' ').includes(slide.view));
    });
    $('presenter').hidden = false;
    $('slideTitle').textContent = slide.title;
    $('slideText').textContent = slide.text;
    $('slideCount').textContent = `${state.slide + 1} of ${SLIDES.length}`;
    $('slideBack').disabled = state.slide === 0;
    $('slideNext').disabled = state.slide === SLIDES.length - 1;
    $('slidePlay').hidden = !['sim', 'theory', 'electrical'].includes(slide.view);
    const text = document.querySelector('.presenter-text'); // restart the small entrance animation
    text.style.animation = 'none';
    void text.offsetWidth;
    text.style.animation = '';
    loadScenario(slide.run);
    play();
    redraw();
  }

  function startPresentation() {
    const full = document.documentElement.requestFullscreen?.();
    full?.catch(() => {}); // without full screen the presentation still fills the window
    showSlide(0);
    $('presenter').focus();
  }

  function endPresentation() {
    if (!presenting()) return;
    state.slide = -1;
    document.body.classList.remove('presenting');
    delete document.body.dataset.view;
    $('presenter').hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    pause();
    redraw();
    scrollTo(0, 0);
    $('presentButton').focus();
  }

  function connectPresentation() {
    $('presentButton').addEventListener('click', startPresentation);
    $('slideNext').addEventListener('click', () => showSlide(state.slide + 1));
    $('slideBack').addEventListener('click', () => showSlide(state.slide - 1));
    $('slidePlay').addEventListener('click', () => (state.playing ? pause() : play()));
    $('slideExit').addEventListener('click', endPresentation);
    $('presenter').addEventListener('click', (event) => {
      if (event.detail && presenting()) $('presenter').focus(); // after a mouse click, Space plays or pauses again
    });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) endPresentation(); // Escape leaves full screen and the presentation
    });
    addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (presenting()) {
        const actions = {
          ArrowRight: () => state.slide < SLIDES.length - 1 && showSlide(state.slide + 1),
          ArrowLeft: () => state.slide > 0 && showSlide(state.slide - 1),
          ' ': () => (state.playing ? pause() : play()),
          Escape: endPresentation,
        };
        actions.PageDown = actions.ArrowRight; // most slide clickers send these two
        actions.PageUp = actions.ArrowLeft;
        const onButton = event.key === ' ' && event.target.tagName === 'BUTTON'; // Space presses a focused button
        if (actions[event.key] && !onButton) {
          event.preventDefault();
          actions[event.key]();
        }
      } else if (event.key === ' ' && !['BUTTON', 'SELECT', 'INPUT', 'A'].includes(event.target.tagName)) {
        event.preventDefault();
        state.playing ? pause() : play();
      }
    });
  }

  /* ==========================================================================
     14. Start
     ========================================================================== */

  function redraw() {
    showResult();
    drawTimeCharts();
    drawTheory();
    paint();
  }

  function begin() {
    let theme;
    try {
      theme = localStorage.getItem('mars-theme');
    } catch {
      /* not available */
    }
    setTheme(theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

    makeScenarioButtons();
    makeSliders();
    connectButtons();
    connectPresentation();
    Object.keys(CHARTS).forEach(connectPointer);
    showFixedTables();

    const wanted = location.hash.startsWith('#run-') && scenarioById(location.hash.slice(5));
    if (wanted) loadScenario(wanted.id);
    else loadScenario('nocontrol', 230); // opens in the middle of the storm

    let frame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(redraw);
    });
    ['sceneCanvas', 'chartP', 'chartPhase', 'chartCircuit'].forEach((id) => observer.observe($(id)));
    document.fonts?.ready.then(paint);
  }

  // The model can also be used from the browser console, for example:
  // MarsModel.simulate(MarsModel.REPORT, { P: 25, R: 50000 }, {}, 80000).endP
  window.MarsModel = { REPORT, SCENARIOS, simulate, equilibria, capacity, smallestBeta, largestUse };

  begin();
})();
