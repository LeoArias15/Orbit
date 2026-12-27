// Recorre Orbit como lo haría una persona y mide cada tramo. Lo pone medir.py.
(() => {
  const send = (message) =>
    webkit.messageHandlers.medir.postMessage(JSON.stringify(message));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const screen = () =>
    [...document.querySelectorAll("main")].find(
      (it) => !it.hidden && it.dataset.covered === undefined,
    );
  const find = (selector) => screen().querySelector(selector);
  const section = (index) => document.querySelectorAll(".nav > button")[index].click();

  async function until(ready, ms = 20_000) {
    const start = performance.now();
    while (!ready()) {
      if (performance.now() - start > ms) throw new Error(`no llegó: ${ready}`);
      await wait(30);
    }
  }

  async function scroll(to, ms) {
    const element = screen();
    const from = element.scrollTop;
    const start = performance.now();
    await new Promise((resolve) => {
      const step = () => {
        const done = Math.min(1, (performance.now() - start) / ms);
        element.scrollTop = from + (to - from) * done;
        if (done < 1) requestAnimationFrame(step);
        else resolve();
      };
      step();
    });
  }

  async function measure(name, action) {
    send({ event: "start", name });
    await wait(60);
    const gaps = [];
    let running = true;
    const start = performance.now();
    let last = start;
    const tick = () => {
      const time = performance.now();
      gaps.push(time - last);
      last = time;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    let error;
    try {
      await action();
    } catch (reason) {
      error = String(reason);
    }
    running = false;
    const sorted = gaps.slice(1).sort((a, b) => a - b);
    send({
      event: "end",
      name,
      fps: (sorted.length / (performance.now() - start)) * 1000,
      slow: sorted.filter((gap) => gap > 25).length,
      // Sin ningún cuadro nuevo, la pantalla estuvo quieta todo el tramo.
      p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      max: sorted.at(-1) ?? 0,
      error,
    });
    await wait(200);
    return error === undefined;
  }

  /** Lo que pide medir.py. */
  const { style, short } = globalThis.ORBIT_PRUEBA ?? {};

  async function walk() {
    // El ratón que descansa sobre la ventana cambiaría los números de una vez a otra.
    const sheet = document.createElement("style");
    sheet.textContent = `* { pointer-events: none !important; } ${style ?? ""}`;
    document.head.append(sheet);
    const opened = await measure("abrir", async () => {
      await until(() => screen() && find(".carousel .card img"));
      await wait(3000);
    });
    if (!opened) return;
    await wait(1500);
    await measure("quieto", () => wait(3000));
    await measure("bajar", () => scroll(2200, 2500));
    await measure("subir", () => scroll(0, 2000));
    await measure("barra", async () => {
      for (let turn = 0; turn < 5; turn++) {
        screen().scrollTop = turn % 2 ? 0 : 200;
        await wait(450);
      }
      screen().scrollTop = 0;
    });
    const row = [...document.querySelectorAll(".carousel:not(.waiting)")].at(-1);
    row.scrollIntoView();
    await wait(800);
    await measure("carrusel", async () => {
      for (let turn = 0; turn < 3; turn++) {
        row.querySelector("header .round:last-child").click();
        await wait(700);
      }
    });
    await measure("ver todo", async () => {
      row.querySelector("header .link").click();
      await until(() => find(".grid .card"));
      await wait(1200);
    });
    await measure("bajar todo", () => scroll(2500, 2000));
    if (short) return;
    section(0);
    await wait(2000);
    await measure("ficha", async () => {
      [...screen().querySelectorAll(".carousel .card")].at(-9).click();
      await wait(1800);
    });
    await measure("volver", async () => {
      dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      await wait(1200);
    });
    await measure("secciones", async () => {
      for (const index of [3, 2, 0]) {
        section(index);
        await wait(800);
      }
    });
    const playing = await measure("dar play", async () => {
      find(".started .card").click();
      await until(() => document.querySelector(".player:not([data-loading])"), 40_000);
    });
    if (!playing) return;
    await wait(3000);
    await measure("video con controles", async () => {
      for (let turn = 0; turn < 24; turn++) {
        dispatchEvent(new PointerEvent("pointermove"));
        await wait(250);
      }
    });
    await wait(3500);
    await measure("video solo", () => wait(6000));
  }

  addEventListener("load", () =>
    walk()
      .catch((error) => send({ event: "error", error: String(error) }))
      .finally(() => send({ event: "done" })),
  );
})();
