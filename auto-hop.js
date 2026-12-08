(() => {
  "use strict";
  if (location.port !== "1234" || document.getElementById("hop-auto-toggle")) return;
  const practice = document.querySelector('a[href$="/crystal-hop/practice.html"], a[href="practice.html"]');
  if (practice && new URL(practice.href).pathname !== location.pathname) {
    const link = document.createElement("a");
    link.id = "hop-auto-toggle";
    link.href = practice.href;
    link.textContent = "进入自动跳练习";
    link.style.cssText = "position:fixed;right:4%;bottom:4%;z-index:99999;background:#25291e;color:white;border-radius:24px;padding:10px 18px;font:600 14px system-ui";
    document.body.append(link);
    return;
  }
  const canvas = document.getElementById("scene");
  const engines = [window.HopEventsGame, window.HopGame]
    .map(engine => engine?.prototype)
    .filter(proto => proto && Object.hasOwn(proto, "tick"));
  if (!canvas || !engines.length) return;

  const button = document.createElement("button");
  button.id = "hop-auto-toggle";
  button.type = "button";
  button.style.cssText = "background:#25291e;color:white;border:0;border-radius:24px;padding:10px 18px;font:600 14px system-ui;cursor:pointer";
  const panel = document.createElement("div");
  panel.style.cssText = "position:fixed;right:4%;bottom:4%;z-index:99999;display:flex;align-items:center;gap:8px;background:#f6f6ed;color:#25291e;padding:5px 5px 5px 14px;border-radius:26px;font:600 14px system-ui";
  const label = document.createElement("label");
  label.textContent = "速度 ";
  const input = document.createElement("input");
  input.type = "number";
  input.min = "1";
  input.step = "any";
  input.style.width = "4em";
  input.title = "输入 1 倍或更高倍率，支持小数";
  const stored = Number(localStorage.getItem("hop-auto-speed"));
  let speed = Number.isFinite(stored) && stored >= 1 ? stored : 1;
  input.value = String(speed);
  input.oninput = () => {
    if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
      speed = input.valueAsNumber;
      localStorage.setItem("hop-auto-speed", String(speed));
    }
  };
  input.onchange = input.onblur = () => { input.value = String(speed); };
  label.append(input, " 倍");
  panel.append(label, button);
  document.body.append(panel);

  let enabled = false;
  let game = null;
  let holding = false;
  let goalSeconds = 0;
  const nativeFrame = window.requestAnimationFrame.bind(window);
  const realHidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden").get;
  const isHidden = () => realHidden.call(document);
  let gameFrame = null;
  let pending = 0;
  let timer = 0;
  let lastTime = performance.now();

  let simulationTime = lastTime;
  let runningFrame = false;

  function runFrame(now) {
    pending = 0;
    if (!enabled || !gameFrame) return;
    let remaining = Math.min(1500, Math.max(0, now - lastTime)) * speed;
    lastTime = now;
    // Yield regularly so even extreme multipliers leave the controls responsive.
    const deadline = performance.now() + 10;
    runningFrame = true;
    try {
      while (remaining > 0 && gameFrame && enabled) {
        const delta = Math.min(32, remaining);
        remaining -= delta;
        simulationTime += delta;
        const callback = gameFrame;
        gameFrame = null;
        callback(simulationTime);
        step();
        if (performance.now() >= deadline) break;
      }
    } finally {
      runningFrame = false;
      if (enabled && gameFrame && !isHidden()) pending = nativeFrame(runFrame);
    }
  }

  function schedule(callback) {
    if (callback.name !== "frame" || !String(callback).includes("requestAnimationFrame(frame)")) {
      return nativeFrame(callback);
    }
    gameFrame = callback;
    if (!runningFrame && !isHidden()) pending = nativeFrame(runFrame);
    return pending;
  }

  function backgroundFrame() {
    if (!enabled || !isHidden() || !gameFrame) return;
    cancelAnimationFrame(pending);
    runFrame(performance.now());
  }

  function resumeAfterFocusLoss() {
    const primary = document.getElementById("primary");
    if (enabled && primary?.textContent === "继续游戏" && primary.getClientRects().length) primary.click();
  }

  function visibilityChanged() {
    if (!enabled) return;
    if (isHidden()) {
      resumeAfterFocusLoss();
      backgroundFrame();
    }
    else if (gameFrame) {
      cancelAnimationFrame(pending);
      pending = nativeFrame(runFrame);
    }
  }

  function keepPlaying(event) {
    if (enabled && (event.target === window || event.target === document)) {
      event.stopImmediatePropagation();
      queueMicrotask(resumeAfterFocusLoss);
    }
  }
  window.addEventListener("blur", keepPlaying, true);
  document.addEventListener("visibilitychange", visibilityChanged, true);
  const observers = engines.map(proto => {
    const tick = proto.tick;
    function observeTick(dt) {
      // Ready-state ticks belong to the live game, including a newly started run.
      if (runningFrame && this.phase === "ready" && dt >= 0 && dt <= 0.05) game = this;
      return tick.call(this, dt);
    }
    return {proto, tick, observeTick};
  });

  function space(type) {
    canvas.dispatchEvent(new KeyboardEvent(type, {code:"Space", key:" ", bubbles:true, cancelable:true}));
  }

  function step() {
    if (!enabled) return;
    const play = !document.hidden && canvas.tabIndex === 0;
    if (holding && (!play || game?.phase !== "charging")) holding = false;
    if (play && game?.phase === "ready") {
      const distance = Math.hypot(game.target.x - game.player.x, game.target.y - game.player.y);
      goalSeconds = (distance - 14) / 295;
      if (Number.isFinite(goalSeconds) && goalSeconds >= 0 && goalSeconds <= 1.2) {
        space("keydown");
        holding = game.phase === "charging";
        button.title = "目标距离 " + distance.toFixed(1) + "，预计蓄力 " + Math.round(goalSeconds * 1000) + " 毫秒";
      }
    } else if (holding && game.holdTime >= goalSeconds) {
      holding = false;
      space("keyup");
    } else if (!play && !document.hidden) {
      const primary = document.getElementById("primary");
      if (primary?.getClientRects().length && !primary.disabled && primary.textContent === "再跳一次") primary.click();
    }
  }

  function setEnabled(value) {
    enabled = value;
    button.textContent = enabled ? "关闭自动跳" : "开启自动跳";
    button.setAttribute("aria-pressed", String(enabled));
    if (enabled) {
      for (const {proto, observeTick} of observers) proto.tick = observeTick;
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      window.requestAnimationFrame = schedule;
      simulationTime = lastTime = performance.now();
      timer = setInterval(backgroundFrame, 50);
    } else {
      clearInterval(timer);
      if (window.requestAnimationFrame === schedule) {
        window.requestAnimationFrame = nativeFrame;
        // Reset the game's previous timestamp before returning to real time.
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
        if (gameFrame) {
          cancelAnimationFrame(pending);
          nativeFrame(gameFrame);
          gameFrame = null;
        }
      }
      for (const {proto, tick, observeTick} of observers) {
        if (proto.tick === observeTick) proto.tick = tick;
      }
      // Pausing through the game's own control cancels a partially charged jump.
      if (holding && game?.phase === "charging") document.getElementById("pause")?.click();
      holding = false;
    }
  }
  button.onclick = () => setEnabled(!enabled);
  setEnabled(false);
})();
