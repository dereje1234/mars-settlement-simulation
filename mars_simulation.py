"""Mars settlement simulation, MATH 2010 final project, Group 7.

Solves the report's three equations, prints every table, and saves the figures.

    dP/dt = P (r R/(H+R) - d)              population
    dR/dt = B - c P - m R                  resource stock (oxygen, water, food)
    dB/dt = (beta P/(K+P) - B) / tau       production rate

Run:  pip install numpy matplotlib   then   python mars_simulation.py
"""
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

# Section 2: parameters
r, d, H = 3e-4, 1e-4, 1e5          # birth rate, death rate (1/day), half-saturation stock (kg)
c, m = 3.2, 0.005                  # use (kg/person/day), loss rate of the stock (1/day)
beta, K, tau = 4000.0, 200.0, 60.0 # max production (kg/day), half-capacity workforce, delay (days)
SHIP_DAYS = 780                    # Earth-Mars launch window


def g(P):
    """Production that P workers can run (kg/day)."""
    return beta * P / (K + P)


def rates(t, y, storm=False, ration=0.0, surge=0.0):
    """Right-hand side of the model. Controls act only when stock < 15 days of use."""
    P, R, B = y
    R = max(R, 0.0)
    need = 15 * c * P
    short = min(1.0, max(0.0, (need - R) / need)) if need > 0 else 0.0
    use = c * (1 - ration * short)
    capacity = beta * (1 + surge * short)
    if storm and 100 <= t < 280:
        capacity *= 0.3
    dR = B - use * P - m * R
    if R <= 0 and dR < 0:          # an empty stock cannot go below zero
        dR = 0.0
    return np.array([P * (r * R / (H + R) - d), dR, (capacity * P / (K + P) - B) / tau])


def simulate(start, days, h=0.5, cargo=0.0, crew=0, **events):
    """Fourth-order Runge-Kutta with step h (days). Returns t and an array of P, R, B."""
    n = int(round(days / h))
    y = np.array(start, float)
    out = np.empty((n + 1, 3))
    out[0] = y
    for i in range(n):
        t = i * h
        k1 = rates(t, y, **events)
        k2 = rates(t + h / 2, y + h / 2 * k1, **events)
        k3 = rates(t + h / 2, y + h / 2 * k2, **events)
        k4 = rates(t + h, y + h * k3, **events)
        y = y + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
        y[1] = max(y[1], 0.0)
        if (cargo or crew) and (i + 1) * h % SHIP_DAYS == 0:   # a supply ship lands
            y += [crew, cargo, 0]
        out[i + 1] = y
    return np.arange(n + 1) * h, out


def jacobian(P, R):
    slope = beta * K / (K + P) ** 2
    return np.array([[r * R / (H + R) - d, P * r * H / (H + R) ** 2, 0],
                     [-c, -m, 1],
                     [slope / tau, 0, -1 / tau]])


# Section 3: equilibria
Rs = d * H / (r - d)
P1, P2 = sorted(np.roots([c, c * K + m * Rs - beta, m * Rs * K]).real)
E2 = np.array([P2, Rs, g(P2)])


def tables():
    print(f"R* = {Rs:,.0f} kg   E1 = {P1:.2f} people   E2 = {P2:.1f} people")
    print(f"Smallest capacity beta = {(np.sqrt(c*K) + np.sqrt(m*Rs))**2:,.0f} kg/day")
    print(f"Largest consumption c  = {(np.sqrt(beta) - np.sqrt(m*Rs))**2 / K:.2f} kg/person/day\n")

    print("Section 4: eigenvalues (1/day)")
    for name, P, R in (("E0", 0, 0), ("E1", P1, Rs), ("E2", P2, Rs)):
        ev = np.sort(np.linalg.eigvals(jacobian(P, R)).real)[::-1]
        print(f"  {name}  " + "  ".join(f"{v:+.2e}" for v in ev), "  stable" if ev.max() < 0 else "  unstable")

    print("\nSection 5: sudden loss, as a fraction of E2")
    for name, factor in (("population -20%", [.8, 1, 1]), ("stock -50%", [1, .5, 1]), ("production -50%", [1, 1, .5])):
        t, y = simulate(E2 * factor, 3000)
        empty = (y[:, 1] <= 0).sum() * .5
        for day in (1500, 3000):
            print(f"  {name:16} day {day}: P {y[day*2,0]/P2:.2f}  R {y[day*2,1]/Rs:.2f}  B {y[day*2,2]/E2[2]:.2f}")
        print(f"  {'':16} days with an empty stock: {empty:.0f}")

    print("\nSection 6: starting population, stock 50,000 kg")
    for P0 in (6, 12, 16, 25, 60, 200):
        t, y = simulate([P0, 5e4, g(P0)], 80000, h=4)
        hit = np.argmax(y[:, 0] >= .9 * P2)
        print(f"  {P0:4} people: " + (f"reaches 90% of E2 on day {t[hit]:,.0f}" if hit else f"{y[-1,0]:.1f} people left after 80,000 days"))

    print("\nSection 7: 180-day dust storm")
    for name, kw in STORMS:
        t, y = simulate(E2, 1500, h=.25, **kw)
        print(f"  {name:20} lowest stock {y[:,1].min():7,.0f} kg   empty {(y[1:,1]<=0).sum()*.25:4.0f} days   "
              f"lowest P {y[:,0].min():.1f}   P on day 1,500 {y[-1,0]:.1f}")

    print("\nExtra: 6 people with a supply ship every 780 days, 12,000 days")
    for cargo, crew in SHIPS:
        t, y = simulate([6, 5e4, g(6)], 12000, h=1, cargo=cargo, crew=crew)
        hit = np.argmax(y[:, 0] >= P1)
        print(f"  {cargo:7,.0f} kg + {crew} people: " + (f"passes {P1:.2f} people on day {t[hit]:,.0f}" if hit else "never passes the threshold")
              + f", {y[-1,0]:.1f} people at the end")


STORMS = (("no storm", {}), ("no control", dict(storm=True)), ("rationing", dict(storm=True, ration=.6)),
          ("rationing + surge", dict(storm=True, ration=.6, surge=.6)))
SHIPS = ((0, 0), (50000, 0), (150000, 0), (0, 2), (50000, 2))


def figures():
    ink, col = "#35130b", ["#8a6d62", "#d4441c", "#1f78d1", "#00936f"]
    plt.rcParams.update({"axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": "#c9ada0",
                         "text.color": ink, "axes.labelcolor": ink, "xtick.color": ink, "ytick.color": ink,
                         "axes.titleweight": "bold", "axes.titlelocation": "left", "lines.linewidth": 2, "legend.frameon": False})

    fig, ax = plt.subplots(1, 2, figsize=(11, 4), layout="constrained")
    for (name, kw), k in zip(STORMS, col):
        t, y = simulate(E2, 1500, h=.5, **kw)
        ax[0].plot(t, y[:, 1], color=k, label=name)
        ax[1].plot(t, y[:, 0], color=k)
    for a, title in zip(ax, ("Resource stock, kg", "Population, people")):
        a.axvspan(100, 280, color="#f3c79f", alpha=.5, lw=0); a.set_title(title); a.set_xlabel("days")
    ax[0].legend(loc="lower right")
    fig.savefig("fig_dust_storm.png", dpi=200)

    fig, a = plt.subplots(figsize=(7.5, 5), layout="constrained")
    for i, P0 in enumerate((2, 5, 10, 14, 20, 32, 70, 180, 450, 1400)):
        for R0 in ((3.3e5,) if i % 2 else (5e3, 2.6e5)):
            _, y = simulate([P0, R0, g(P0)], 60000, h=4)
            a.plot(y[:, 0], y[:, 1], color="#c9ada0", lw=1)
    P = np.logspace(0, np.log10(1100), 400)
    a.plot(P, (g(P) - c * P) / m, color=col[2], lw=2.5, label="stock balanced (dR/dt = 0)")
    a.axhline(Rs, color=ink, ls="--", lw=1.3, label="births = deaths (dP/dt = 0)")
    a.plot(P1, Rs, "o", ms=9, mfc="white", mec=ink, mew=2); a.annotate(f"E1, saddle\n{P1:.2f} people", (P1, Rs), (P1 * 1.15, 8e3))
    a.plot(P2, Rs, "o", ms=9, color=ink); a.annotate(f"E2, stable\n{P2:.1f} people", (P2, Rs), (P2 / 1.15, 8e3), ha="right")
    a.set(xscale="log", xlim=(1, 3000), ylim=(0, 3.4e5), xlabel="population, people", ylabel="stock, kg", title="Every run falls onto the curve, then creeps along it")
    a.legend(loc="upper left")
    fig.savefig("fig_phase_portrait.png", dpi=200)

    fig, a = plt.subplots(figsize=(7.5, 4.2), layout="constrained")
    for (cargo, crew), k, name in zip(((0, 0), (50000, 0), (50000, 2)), (col[0], col[2], col[1]), ("no ships", "50,000 kg per ship", "50,000 kg + 2 people per ship")):
        t, y = simulate([6, 5e4, g(6)], 12000, h=1, cargo=cargo, crew=crew)
        a.plot(t, y[:, 0], color=k, label=name)
    a.axhline(P1, color=ink, ls="--", lw=1.3); a.text(100, P1 + .8, f"threshold {P1:.2f}")
    a.set(ylim=(0, None), xlabel="days", ylabel="people", title="A crew of 6 with a supply ship every 780 days"); a.legend(loc="upper left")
    fig.savefig("fig_supply_ships.png", dpi=200)
    print("\nSaved fig_dust_storm.png, fig_phase_portrait.png, fig_supply_ships.png")


if __name__ == "__main__":
    tables()
    figures()
