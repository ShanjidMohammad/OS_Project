/* -------------------------------------------------------
   Common Page Replacement Simulator
   Works for: FIFO, LRU, OPT, CLOCK
   Required HTML ids:
   frameCount, refString, btnGenerate, btnStart, btnReset,
   tableWrap, emptyState (optional),
   hmSteps, hitCount, missCount, faultCount,
   sumFrames, sumLen, sumFaults, sumHits, sumMisses, sumHitRatio, sumMissRatio
-------------------------------------------------------- */

(() => {
  const ALGO = (window.ALGO || "FIFO").toUpperCase(); // FIFO | LRU | OPT | CLOCK

  // --- Elements
  const frameCountEl = document.getElementById("frameCount");
  const refStringEl  = document.getElementById("refString");
  const refLenEl     = document.getElementById("refLen");
  const refLenValueEl = document.getElementById("refLenValue");

  const btnGenerate  = document.getElementById("btnGenerate");
  const btnStart     = document.getElementById("btnStart");
  const btnReset     = document.getElementById("btnReset");

  const tableWrap    = document.getElementById("tableWrap");
  const hmStepsEl    = document.getElementById("hmSteps");
  const stepLogEl    = document.getElementById("stepLog");
  const hmChartCanvas = document.getElementById("hmChart");
  const speedRangeEl = document.getElementById("speedRange");
  const speedValueEl = document.getElementById("speedValue");

  const hitCountEl   = document.getElementById("hitCount");
  const missCountEl  = document.getElementById("missCount");
  const faultCountEl = document.getElementById("faultCount");

  const sumFramesEl    = document.getElementById("sumFrames");
  const sumLenEl       = document.getElementById("sumLen");
  const sumFaultsEl    = document.getElementById("sumFaults");
  const sumHitsEl      = document.getElementById("sumHits");
  const sumMissesEl    = document.getElementById("sumMisses");
  const sumHitRatioEl  = document.getElementById("sumHitRatio");
  const sumMissRatioEl = document.getElementById("sumMissRatio");

  // --- Config
  const REF_LEN_DEFAULT = 15;
  const RAND_MIN = 0;
  const RAND_MAX = 9;
  const STEP_MS_DEFAULT = 650;

  // --- State
  let reference = [];
  let frames = [];
  let step = 0;
  let hits = 0;
  let misses = 0;
  let intervalId = null;
  let stepDelay = STEP_MS_DEFAULT;

  // Graph state (optional; only when hmChart exists + Chart.js loaded)
  let hmChart = null;
  let hmChartData = [];
  let hmChartBg = [];

  // Algo-specific state
  let fifoQueue = [];        // FIFO
  let lastUsed = new Map();  // LRU: page -> last index
  let refBits = [];          // CLOCK: per frame slot
  let hand = 0;              // CLOCK pointer

  // --- Helpers
  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const fmtRef = (arr) => arr.join("  ");

  function stopSimulation() {
    if (intervalId) {
      clearTimeout(intervalId);
      intervalId = null;
    }
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function getRefLen(commit = true) {
    // UX note:
    // While typing, users must be able to clear the input (""), otherwise
    // deleting "1" becomes impossible because we immediately clamp back to 1.
    // So we only clamp+write-back on commit (blur/change/generate).
    if (!refLenEl) return REF_LEN_DEFAULT;

    const rawStr = String(refLenEl.value ?? "").trim();

    // Allow empty during typing. If user commits with empty, fall back to default.
    if (rawStr === "") {
      if (commit) {
        refLenEl.value = String(REF_LEN_DEFAULT);
        if (refLenValueEl) refLenValueEl.textContent = String(REF_LEN_DEFAULT);
        return REF_LEN_DEFAULT;
      }
      if (refLenValueEl) refLenValueEl.textContent = "";
      return null;
    }

    // Keep it flexible, but cap to protect the UI from huge tables.
    const raw = Number(rawStr);
    const len = clamp(Number.isFinite(raw) ? raw : REF_LEN_DEFAULT, 1, 200);
    if (commit) refLenEl.value = String(len);
    if (refLenValueEl) refLenValueEl.textContent = String(len);
    return len;
  }

  function setSpeed(ms) {
    stepDelay = clamp(Number(ms) || STEP_MS_DEFAULT, 50, 5000);
    if (speedValueEl) speedValueEl.textContent = `${stepDelay} ms`;
    if (speedRangeEl) speedRangeEl.value = String(stepDelay);
  }

  function setControlsRunning(isRunning) {
    frameCountEl.disabled = isRunning;
    btnGenerate.disabled = isRunning;
    btnStart.disabled = isRunning;
    // reset enabled when there is reference or running
    btnReset.disabled = !isRunning && reference.length === 0;
  }

  function initAlgoState(frameCount) {
    // Common
    frames = Array.from({ length: frameCount }, () => null);

    // FIFO
    fifoQueue = [];

    // LRU
    lastUsed = new Map();

    // CLOCK
    refBits = Array.from({ length: frameCount }, () => 0);
    hand = 0;
  }

  function resetCountersAndSummary() {
    hits = 0;
    misses = 0;
    step = 0;

    hitCountEl.textContent = "0";
    missCountEl.textContent = "0";
    faultCountEl.textContent = "0";

    hmStepsEl.innerHTML = "—";

    if (stepLogEl) stepLogEl.innerHTML = "";

    // Reset chart (keep labels)
    if (hmChart) {
      hmChartData.fill(null);
      hmChartBg.fill("rgba(148,163,184,0.45)");
      hmChart.update("none");
    }

    // Summary placeholders
    sumFramesEl.textContent = "—";
    sumLenEl.textContent = "—";
    sumFaultsEl.textContent = "—";
    sumHitsEl.textContent = "—";
    sumMissesEl.textContent = "—";
    sumHitRatioEl.textContent = "—";
    sumMissRatioEl.textContent = "—";
  }

  function initHitMissChart(refArr) {
    // Chart is optional
    if (!hmChartCanvas || !window.Chart) return;

    if (hmChart) {
      hmChart.destroy();
      hmChart = null;
    }

    // Show the actual reference number on the X axis (so "hit" spikes near that number)
    const labels = refArr.map((v) => String(v));
    hmChartData = Array.from({ length: refArr.length }, () => null);
    hmChartBg = Array.from({ length: refArr.length }, () => "rgba(148,163,184,0.45)");

    hmChart = new window.Chart(hmChartCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Hit(1) / Miss(0)",
            data: hmChartData,
            borderColor: "rgba(148,163,184,0.65)",
            borderWidth: 2,
            pointBackgroundColor: hmChartBg,
            pointBorderColor: hmChartBg,
            pointRadius: 5,
            pointHoverRadius: 6,
            spanGaps: true,
          },
        ],
      },
      options: {
        responsive: false,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          y: {
            min: 0,
            max: 1,
            ticks: { stepSize: 1 },
            grid: { color: "rgba(255,255,255,0.08)" },
          },
          x: {
            grid: { display: false },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const v = ctx.raw;
                if (v === null || v === undefined) return "Not run yet";
                return v === 1 ? "Hit" : "Miss";
              },
            },
          },
        },
      },
    });
  }

  function syncScrollAndSize() {
    // Keep the chart perfectly aligned with the table columns
    if (!hmChartCanvas) return;
    const chartScrollEl = hmChartCanvas.closest(".chart-canvas");
    const tableEl = tableWrap ? tableWrap.querySelector("table") : null;
    if (!chartScrollEl || !tableEl) return;

    // Match canvas width to the actual table width (so bars/points align with columns)
    const targetW = Math.max(tableEl.scrollWidth, chartScrollEl.clientWidth);
    hmChartCanvas.width = targetW;

    // Height is controlled by CSS container; set a safe canvas height
    hmChartCanvas.height = 160;

    if (hmChart) hmChart.resize();

    // Two-way scroll sync
    let lock = false;
    const sync = (from, to) => {
      if (lock) return;
      lock = true;
      to.scrollLeft = from.scrollLeft;
      lock = false;
    };

    chartScrollEl.onscroll = () => sync(chartScrollEl, tableWrap);
    tableWrap.onscroll = () => sync(tableWrap, chartScrollEl);
  }

  function resetAll(keepReference = true) {
    stopSimulation();
    resetCountersAndSummary();

    initAlgoState(Number(frameCountEl.value));

    if (!keepReference) {
      reference = [];
      refStringEl.textContent = "—";
      tableWrap.innerHTML =
        `<div class="empty-state" id="emptyState">Generate reference string to see the table.</div>`;
      btnStart.disabled = true;
      btnReset.disabled = true;
      return;
    }

    if (reference.length > 0) {
      buildTable(reference, frames.length);
    }
  }

  // --- Table UI
  function buildTable(refArr, frameCount) {
    const cols = refArr.length;

    const table = document.createElement("table");
    // Make the table more compact when there are many reference steps
    const compactClass = cols > 60 ? "compact-2" : (cols > 30 ? "compact-1" : "");
    table.className = `sim-table ${compactClass}`.trim();

    // Header row: Ref
    const thead = document.createElement("thead");
    const trHead = document.createElement("tr");

    const thCorner = document.createElement("th");
    thCorner.className = "corner";
    thCorner.textContent = "Ref";
    trHead.appendChild(thCorner);

    for (let c = 0; c < cols; c++) {
      const th = document.createElement("th");
      th.className = "ref-cell";
      th.id = `ref-${c}`;
      th.textContent = String(refArr[c]);
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    // Body rows: F1..Fn
    const tbody = document.createElement("tbody");

    for (let r = 0; r < frameCount; r++) {
      const tr = document.createElement("tr");

      const th = document.createElement("th");
      th.className = "frame-label";
      th.textContent = `F${r + 1}`;
      tr.appendChild(th);

      for (let c = 0; c < cols; c++) {
        const td = document.createElement("td");
        td.className = "frame-cell";
        td.id = `cell-${r}-${c}`;
        td.textContent = "";
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    // Footer row: H/M
    const trHM = document.createElement("tr");
    const thHM = document.createElement("th");
    thHM.className = "frame-label";
    thHM.textContent = "H/M";
    trHM.appendChild(thHM);

    for (let c = 0; c < cols; c++) {
      const td = document.createElement("td");
      td.className = "hm-cell";
      td.id = `hm-${c}`;
      td.textContent = "";
      trHM.appendChild(td);
    }
    tbody.appendChild(trHM);

    table.appendChild(tbody);

    tableWrap.innerHTML = "";
    tableWrap.appendChild(table);
    hmStepsEl.innerHTML = "";

    if (stepLogEl) stepLogEl.innerHTML = "";
    initHitMissChart(refArr);
    // After table + chart created, align chart width/scroll with the table
    setTimeout(syncScrollAndSize, 0);
  }

  function renderFramesToColumn(colIndex) {
    for (let r = 0; r < frames.length; r++) {
      const td = document.getElementById(`cell-${r}-${colIndex}`);
      if (!td) continue;
      td.textContent = frames[r] === null ? "—" : String(frames[r]);
    }
  }

  function paintColumn(colIndex, isHit) {
    const refTh = document.getElementById(`ref-${colIndex}`);
    if (refTh) {
      refTh.classList.remove("is-hit", "is-miss");
      refTh.classList.add(isHit ? "is-hit" : "is-miss");
    }

    const hmTd = document.getElementById(`hm-${colIndex}`);
    if (hmTd) {
      hmTd.textContent = isHit ? "H" : "M";
      hmTd.classList.remove("hm-hit", "hm-miss");
      hmTd.classList.add(isHit ? "hm-hit" : "hm-miss");
    }

    // badges row
    const badge = document.createElement("span");
    badge.className = `hm-badge ${isHit ? "hm-badge-hit" : "hm-badge-miss"}`;
    badge.textContent = isHit ? "H" : "M";

    if (hmStepsEl.textContent.trim() === "—") hmStepsEl.innerHTML = "";
    hmStepsEl.appendChild(badge);

    // Step details list (optional)
    if (stepLogEl) {
      const li = document.createElement("li");
      li.className = `step-item ${isHit ? "step-hit" : "step-miss"}`;
      li.innerHTML = `
        <span class="hm-badge ${isHit ? "hm-badge-hit" : "hm-badge-miss"} step-pill">${
          isHit ? "H" : "M"
        }</span>
        <span class="step-text"><b>Step ${colIndex + 1}</b>: Page <code>${reference[colIndex]}</code> → ${
          isHit ? "Hit" : "Miss"
        }</span>
      `;
      stepLogEl.appendChild(li);
    }

    // Graph update (optional)
    if (hmChart) {
      hmChartData[colIndex] = isHit ? 1 : 0;
      hmChartBg[colIndex] = isHit ? "rgba(140,255,205,0.70)" : "rgba(255,140,140,0.70)";
      hmChart.update("none");
    }
  }

  function updateCounters() {
    hitCountEl.textContent = String(hits);
    missCountEl.textContent = String(misses);
    faultCountEl.textContent = String(misses); // faults = misses
  }

  function showSummary() {
    const n = reference.length;
    const hitRatio = n === 0 ? 0 : hits / n;
    const missRatio = n === 0 ? 0 : misses / n;

    sumFramesEl.textContent = String(frames.length);
    sumLenEl.textContent = String(n);
    sumFaultsEl.textContent = String(misses);
    sumHitsEl.textContent = String(hits);
    sumMissesEl.textContent = String(misses);
    sumHitRatioEl.textContent = `${hitRatio.toFixed(2)} (${(hitRatio * 100).toFixed(1)}%)`;
    sumMissRatioEl.textContent = `${missRatio.toFixed(2)} (${(missRatio * 100).toFixed(1)}%)`;
  }

  // --- Algorithm core: returns true if hit, false if miss
  function stepFIFO(page) {
    if (frames.includes(page)) {
      hits++;
      return true;
    }
    misses++;

    const empty = frames.indexOf(null);
    if (empty !== -1) {
      frames[empty] = page;
      fifoQueue.push(page);
      return false;
    }

    const victim = fifoQueue.shift();
    const idx = frames.indexOf(victim);
    frames[idx] = page;
    fifoQueue.push(page);
    return false;
  }

  function stepLRU(page, index) {
    if (frames.includes(page)) {
      hits++;
      lastUsed.set(page, index);
      return true;
    }
    misses++;

    const empty = frames.indexOf(null);
    if (empty !== -1) {
      frames[empty] = page;
      lastUsed.set(page, index);
      return false;
    }

    // victim = least recently used (smallest lastUsed)
    let victim = null;
    let minLast = Infinity;
    for (const p of frames) {
      const lu = lastUsed.get(p);
      if (lu < minLast) {
        minLast = lu;
        victim = p;
      }
    }
    const idx = frames.indexOf(victim);
    frames[idx] = page;

    lastUsed.delete(victim);
    lastUsed.set(page, index);
    return false;
  }

  function nextUseIndex(page, fromIndex) {
    for (let i = fromIndex + 1; i < reference.length; i++) {
      if (reference[i] === page) return i;
    }
    return Infinity;
  }

  function stepOPT(page, index) {
    if (frames.includes(page)) {
      hits++;
      return true;
    }
    misses++;

    const empty = frames.indexOf(null);
    if (empty !== -1) {
      frames[empty] = page;
      return false;
    }

    // victim = farthest next use (or never used again)
    let victim = null;
    let farthest = -1;

    for (const p of frames) {
      const nxt = nextUseIndex(p, index);
      if (nxt === Infinity) {
        victim = p;
        farthest = Infinity;
        break;
      }
      if (nxt > farthest) {
        farthest = nxt;
        victim = p;
      }
    }

    const idx = frames.indexOf(victim);
    frames[idx] = page;
    return false;
  }

  function stepCLOCK(page) {
    const hitIndex = frames.indexOf(page);
    if (hitIndex !== -1) {
      hits++;
      refBits[hitIndex] = 1;
      return true;
    }
    misses++;

    const empty = frames.indexOf(null);
    if (empty !== -1) {
      frames[empty] = page;
      refBits[empty] = 1;
      hand = (empty + 1) % frames.length;
      return false;
    }

    while (true) {
      if (refBits[hand] === 0) {
        frames[hand] = page;
        refBits[hand] = 1;
        hand = (hand + 1) % frames.length;
        break;
      } else {
        refBits[hand] = 0;
        hand = (hand + 1) % frames.length;
      }
    }
    return false;
  }

  function runOneStep() {
    const page = reference[step];
    let isHit = false;

    if (ALGO === "FIFO") isHit = stepFIFO(page);
    else if (ALGO === "LRU") isHit = stepLRU(page, step);
    else if (ALGO === "OPT") isHit = stepOPT(page, step);
    else if (ALGO === "CLOCK") isHit = stepCLOCK(page);
    else isHit = stepFIFO(page);

    renderFramesToColumn(step);
    paintColumn(step, isHit);
    updateCounters();

    step++;
  }

  function startSimulation() {
    if (reference.length === 0) return;

    // fresh start (keep reference)
    stopSimulation();
    resetCountersAndSummary();
    initAlgoState(Number(frameCountEl.value));
    buildTable(reference, Number(frameCountEl.value));

    setControlsRunning(true);
    btnReset.disabled = false;

    const tick = () => {
      if (step >= reference.length) {
        stopSimulation();
        setControlsRunning(false);
        btnReset.disabled = false;
        showSummary();
        return;
      }
      runOneStep();
      intervalId = setTimeout(tick, stepDelay);
    };

    tick();
  }

  // --- Events
  btnGenerate.addEventListener("click", () => {
    const len = getRefLen();
    reference = Array.from({ length: len }, () => randInt(RAND_MIN, RAND_MAX));
    refStringEl.textContent = fmtRef(reference);

    initAlgoState(Number(frameCountEl.value));
    buildTable(reference, Number(frameCountEl.value));
    resetCountersAndSummary();

    btnStart.disabled = false;
    btnReset.disabled = false;
  });

  btnStart.addEventListener("click", startSimulation);

  btnReset.addEventListener("click", () => {
    resetAll(true);
    if (reference.length > 0) {
      btnStart.disabled = false;
    }
  });

  frameCountEl.addEventListener("change", () => {
    if (reference.length > 0) {
      // rebuild table with new frame count
      initAlgoState(Number(frameCountEl.value));
      resetCountersAndSummary();
      buildTable(reference, Number(frameCountEl.value));
      btnStart.disabled = false;
      btnReset.disabled = false;
    } else {
      resetAll(false);
    }
  });

  // Speed slider (optional)
  if (speedRangeEl) {
    setSpeed(speedRangeEl.value || STEP_MS_DEFAULT);
    speedRangeEl.addEventListener("input", (e) => {
      setSpeed(e.target.value);
    });
  } else {
    setSpeed(STEP_MS_DEFAULT);
  }

  // Reference length (optional)
  // - input: live update label only (no clamping/write-back)
  // - blur/change: commit (clamp + write-back)
  if (refLenEl) {
    getRefLen(true); // sync label
    refLenEl.addEventListener("input", () => getRefLen(false));
    refLenEl.addEventListener("change", () => getRefLen(true));
    refLenEl.addEventListener("blur", () => getRefLen(true));
  }

  // --- init
  btnStart.disabled = true;
  btnReset.disabled = true;
  resetAll(false);

  // (refLen handlers are set above)

  // Optional: show algo in console
  console.log("Simulator loaded for:", ALGO);
})();
