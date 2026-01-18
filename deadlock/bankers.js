// Deadlock Detection & Solution (Banker's Algorithm - Safety)
// Features:
// - Random generate Allocation/Max/Available
// - Start (auto step) or Step (manual)
// - Detect unsafe/deadlock
// - Solution: regenerate Available (and if needed add minimal resources) until safe

const $ = (id) => document.getElementById(id);

// --------- Animation DOM ---------
function clearAnim(){
  const p = $('pendingLane');
  const d = $('doneLane');
  const s = $('seqBar');
  if(p) p.innerHTML = '';
  if(d) d.innerHTML = '';
  if(s) s.innerHTML = '';
}

function renderProcessCards(){
  const pending = $('pendingLane');
  const done = $('doneLane');
  if(!pending || !done) return;
  pending.innerHTML = '';
  done.innerHTML = '';

  for(let i=0;i<P;i++){
    const card = document.createElement('div');
    card.className = 'proc-card';
    card.id = `proc-${i}`;
    const needStr = need && need[i] ? vecToStr(need[i]) : '—';
    card.innerHTML = `<div class="pname">P${i}</div><div class="pmeta">Need ${needStr}</div>`;
    pending.appendChild(card);
  }
}

function pushSeqChip(label){
  const bar = $('seqBar');
  if(!bar) return;
  const chip = document.createElement('div');
  chip.className = 'seqchip';
  chip.textContent = label;
  bar.appendChild(chip);
}

function animateRunProcess(i){
  const card = $(`proc-${i}`);
  const pending = $('pendingLane');
  const done = $('doneLane');
  if(!card || !pending || !done) return;

  // highlight running
  card.classList.remove('stuck');
  card.classList.add('running');

  // move to completed after a short delay (keeps auto-step feeling)
  const speed = Number($('speed')?.value || 650);
  const delay = Math.max(140, Math.min(320, Math.floor(speed * 0.35)));
  window.setTimeout(() => {
    card.classList.remove('running');
    card.classList.add('done');
    done.appendChild(card);
  }, delay);
}

function markAllStuck(){
  const pending = $('pendingLane');
  if(!pending) return;
  [...pending.children].forEach((el) => el.classList.add('stuck'));
}

// --------- State ---------
let P = 5; // processes
let R = 3; // resources

let allocation = [];
let maxm = [];
let need = [];
let available = [];

// safety check runtime
let work = [];
let finish = [];
let safeSeq = [];
let stepIndex = 0;
let intervalId = null;
let isRunning = false;
let isSolving = false;

// --------- Utils ---------
function randInt(min, max){
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function vecToStr(v){
  return '[' + v.map((x) => String(x)).join(', ') + ']';
}

function clone2D(mat){
  return mat.map((row) => row.slice());
}

function calcNeed(){
  need = allocation.map((row, i) => row.map((a, j) => Math.max(0, maxm[i][j] - a)));
}

function canFinish(i, workVec){
  for(let j=0;j<R;j++){
    if(need[i][j] > workVec[j]) return false;
  }
  return true;
}

function addLog(title, detail, type){
  const div = document.createElement('div');
  div.className = 'log-item' + (type === 'ok' ? ' ok' : type === 'danger' ? ' danger' : '');
  div.innerHTML = `<b>${title}</b><div class="small">${detail}</div>`;
  $('log').prepend(div);
}

function clearLog(){
  $('log').innerHTML = '';
}

function setStatus(text, kind){
  const pill = $('statusPill');
  pill.textContent = `Status: ${text}`;
  pill.style.borderColor = kind === 'ok'
    ? 'rgba(140,255,205,0.45)'
    : kind === 'danger'
      ? 'rgba(255,120,120,0.45)'
      : 'rgba(255,255,255,0.12)';
}

function stopAuto(){
  if(intervalId){
    clearInterval(intervalId);
    intervalId = null;
  }
  isRunning = false;
}

function setControlsEnabled(enabled){
  // Keep Reset always enabled
  const ids = ['btnGenerate','btnStart','btnStep','btnSolution','btnApply','procCount','genMode'];
  ids.forEach((id) => {
    const el = $(id);
    if(!el) return;
    if(el.tagName === 'INPUT' || el.tagName === 'SELECT') el.disabled = !enabled;
    else el.disabled = !enabled;
  });
  const resetBtn = $('btnReset');
  if(resetBtn) resetBtn.disabled = false;
}

function updateBadges(){
  $('pCount').textContent = String(P);
  $('rCount').textContent = String(R);
  $('availBadge').textContent = vecToStr(available);
  $('seqBadge').textContent = safeSeq.length ? safeSeq.join(' → ') : '—';
}

function renderMatrix(containerId, mat, headerTitle){
  const wrap = $(containerId);
  const table = document.createElement('table');

  const thead = document.createElement('thead');
  const hrow = document.createElement('tr');
  const th0 = document.createElement('th');
  th0.textContent = headerTitle;
  hrow.appendChild(th0);
  for(let j=0;j<R;j++){
    const th = document.createElement('th');
    th.textContent = `R${j}`;
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for(let i=0;i<P;i++){
    const tr = document.createElement('tr');
    const td0 = document.createElement('td');
    td0.textContent = `P${i}`;
    tr.appendChild(td0);
    for(let j=0;j<R;j++){
      const td = document.createElement('td');
      td.textContent = String(mat[i][j]);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  wrap.innerHTML = '';
  wrap.appendChild(table);
}

function renderAll(){
  renderMatrix('allocWrap', allocation, 'Alloc');
  renderMatrix('maxWrap', maxm, 'Max');
  renderMatrix('needWrap', need, 'Need');
  renderProcessCards();
  updateBadges();
}

// Run a specific process (used for Solution animation so sequence is deterministic)
function runProcessIndex(i, labelPrefix){
  const before = work.slice();
  if(!canFinish(i, work)){
    addLog('Animation Error', `P${i} cannot run now. Need=${vecToStr(need[i])} > Work=${vecToStr(work)}`, 'danger');
    return false;
  }
  for(let j=0;j<R;j++) work[j] += allocation[i][j];
  finish[i] = true;
  safeSeq.push(`P${i}`);
  pushSeqChip(`P${i}`);
  animateRunProcess(i);
  stepIndex += 1;
  updateBadges();
  addLog(
    `${labelPrefix} ${stepIndex}: Run P${i}`,
    `Work ${vecToStr(before)} → ${vecToStr(work)} (released ${vecToStr(allocation[i])})`,
    'ok'
  );
  return true;
}

async function runSequenceAnimation(seq, labelPrefix='Step'){
  // Fresh runtime state
  stopAuto();
  isSolving = true;
  setControlsEnabled(false);
  clearAnim();
  renderProcessCards();
  work = available.slice();
  finish = Array.from({length: P}, () => false);
  safeSeq = [];
  stepIndex = 0;
  updateBadges();

  setStatus('Animating…', '');
  const speed = () => Number($('speed')?.value || 650);

  for(let k=0; k<seq.length; k++){
    const i = Number(String(seq[k]).replace('P',''));
    runProcessIndex(i, labelPrefix);
    // wait between steps (animation + readability)
    // small extra padding so cards can move
    await new Promise((res) => setTimeout(res, Math.max(180, speed())));
  }

  addLog('SAFE STATE', `Safe sequence: ${seq.join(' → ')}`, 'ok');
  setStatus('Safe', 'ok');
  isSolving = false;
  setControlsEnabled(true);
  // Step is not needed after full animation
  $('btnStep').disabled = true;
}

// --------- Random Generation ---------
function generateRandomState(){
  stopAuto();
  clearLog();

  const mode = ($('genMode')?.value || 'mix');
  const wanted = (res) => {
    if(mode === 'safe') return res.safe;
    if(mode === 'deadlock') return !res.safe;
    return true; // mix
  };

  let lastTotal = null;
  let lastCheck = null;
  const maxTries = 60;
  for(let attempt=1; attempt<=maxTries; attempt++){
    // total resources (so that Available is meaningful)
    const total = Array.from({length: R}, () => randInt(6, 12));
    lastTotal = total;

    // Start with all zero alloc
    allocation = Array.from({length: P}, () => Array.from({length: R}, () => 0));

    // Random allocation not exceeding total
    for(let j=0;j<R;j++){
      let remaining = total[j];
      for(let i=0;i<P;i++){
        const give = (i === P-1) ? randInt(0, remaining) : randInt(0, Math.floor(remaining * 0.7));
        allocation[i][j] = give;
        remaining -= give;
        if(remaining < 0) remaining = 0;
      }
    }

    // Available = total - sum(allocation)
    available = total.map((t, j) => {
      const used = allocation.reduce((s, row) => s + row[j], 0);
      return Math.max(0, t - used);
    });

    // Max >= Allocation
    maxm = allocation.map((row) => row.map((a) => a + randInt(0, 6)));
    calcNeed();

    // Check if matches selected mode
    lastCheck = bankersSafetyCheckOnce(available);
    if(wanted(lastCheck)) break;
  }

  resetRun();
  renderAll();
  const modeLabel = ($('genMode')?.value || 'mix');
  const stateLabel = lastCheck?.safe ? 'SAFE' : 'DEADLOCK/UNSAFE';
  addLog('Random Generated', `Mode: ${modeLabel} | State: ${stateLabel} | Total ≈ ${vecToStr(lastTotal)} | Available = ${vecToStr(available)}`, lastCheck?.safe ? 'ok' : 'danger');
  setStatus('Ready', '');
}

// --------- Safety Check Step-by-step ---------
function resetRun(){
  work = available.slice();
  finish = Array.from({length: P}, () => false);
  safeSeq = [];
  stepIndex = 0;
  clearAnim();
  renderProcessCards();
  updateBadges();
  $('btnStep').disabled = false;
}

function stepOnce(){
  // Find a process that can finish
  let found = -1;
  for(let i=0;i<P;i++){
    if(!finish[i] && canFinish(i, work)){
      found = i;
      break;
    }
  }

  if(found === -1){
    // No progress possible -> unsafe/deadlock
    const stuck = finish.map((f, i) => (!f ? `P${i}` : null)).filter(Boolean);
    markAllStuck();
    addLog('Deadlock / Unsafe Detected', `No process can satisfy Need with Work=${vecToStr(work)}. Stuck: ${stuck.join(', ')}`, 'danger');
    setStatus('Deadlock / Unsafe', 'danger');
    stopAuto();
    $('btnStep').disabled = true;
    return { done: true, safe: false };
  }

  // "Execute" that process, release its allocation to work
  const before = work.slice();
  for(let j=0;j<R;j++) work[j] += allocation[found][j];
  finish[found] = true;
  safeSeq.push(`P${found}`);
  pushSeqChip(`P${found}`);
  animateRunProcess(found);
  stepIndex += 1;
  updateBadges();
  addLog(
    `Step ${stepIndex}: Run P${found}`,
    `Work ${vecToStr(before)} → ${vecToStr(work)} (released ${vecToStr(allocation[found])})`,
    'ok'
  );

  if(safeSeq.length === P){
    addLog('SAFE STATE', `Safe sequence found: ${safeSeq.join(' → ')}`, 'ok');
    setStatus('Safe', 'ok');
    stopAuto();
    $('btnStep').disabled = true;
    return { done: true, safe: true, sequence: safeSeq.slice() };
  }

  return { done: false };
}

function startAuto(){
  if(isRunning) return;
  isRunning = true;
  setStatus('Running…', '');

  const tick = () => {
    const res = stepOnce();
    if(res.done){
      stopAuto();
    }
  };

  const speed = Number($('speed').value);
  intervalId = setInterval(tick, speed);
}

// --------- Solution ---------
function bankersSafetyCheckOnce(availVec){
  const workTmp = availVec.slice();
  const finishTmp = Array.from({length: P}, () => false);
  const seq = [];

  let progressed = true;
  while(progressed){
    progressed = false;
    for(let i=0;i<P;i++){
      if(!finishTmp[i] && canFinish(i, workTmp)){
        for(let j=0;j<R;j++) workTmp[j] += allocation[i][j];
        finishTmp[i] = true;
        seq.push(`P${i}`);
        progressed = true;
      }
    }
  }

  const safe = finishTmp.every(Boolean);
  const stuck = finishTmp.map((f, i) => (!f ? `P${i}` : null)).filter(Boolean);
  return { safe, seq, stuck, workEnd: workTmp };
}

function solution(){
  stopAuto();
  clearLog();
  resetRun();

  // 1) First check current
  const current = bankersSafetyCheckOnce(available);
  if(current.safe){
    addLog('Already Safe', `A safe sequence exists. Running the animation now.`, 'ok');
    setStatus('Safe', 'ok');
    $('btnStep').disabled = true;
    // Animate directly
    runSequenceAnimation(current.seq, 'Solve');
    return;
  }

  addLog('Unsafe Detected', `Current Available ${vecToStr(available)} is unsafe. Stuck: ${current.stuck.join(', ')}`, 'danger');

  // 2) Try regenerating Available randomly a few times
  let candidate = null;
  for(let attempt=1; attempt<=30; attempt++){
    const newAvail = available.map((x) => Math.max(0, x + randInt(-1, 4)));
    const res = bankersSafetyCheckOnce(newAvail);
    if(res.safe){
      candidate = { newAvail, seq: res.seq };
      addLog('Solution Found', `Attempt ${attempt}: New Available = ${vecToStr(newAvail)} ✅`, 'ok');
      break;
    }
  }

  // 3) If still not safe, add minimal resources gradually
  if(!candidate){
    let newAvail = available.slice();
    for(let k=1; k<=25; k++){
      const j = randInt(0, R-1);
      newAvail[j] += 1; // "add" one unit of resource
      const res = bankersSafetyCheckOnce(newAvail);
      if(res.safe){
        candidate = { newAvail, seq: res.seq };
        addLog('Solution Found (Add Resource)', `Added resources gradually → New Available = ${vecToStr(newAvail)} ✅`, 'ok');
        break;
      }
    }
  }

  if(!candidate){
    setStatus('Deadlock / Unsafe', 'danger');
    addLog('No Solution Found', 'Tried multiple Available updates but still unsafe. Click Random Generate and try again.', 'danger');
    markAllStuck();
    return;
  }

  // Apply solution
  available = candidate.newAvail.slice();
  safeSeq = []; // will be filled by animation
  calcNeed();
  renderAll();
  setStatus('Safe', 'ok');
  addLog('Safe Sequence Found', candidate.seq.join(' → '), 'ok');
  $('btnStep').disabled = true;

  // Animate the solution immediately (no need to click Start)
  runSequenceAnimation(candidate.seq, 'Solve');
}

// --------- Wire UI ---------
function resetAll(){
  stopAuto();
  isSolving = false;
  setControlsEnabled(true);
  clearLog();
  safeSeq = [];
  clearAnim();
  $('btnStep').disabled = true;
  $('seqBadge').textContent = '—';
  $('availBadge').textContent = '—';
  $('allocWrap').innerHTML = '';
  $('maxWrap').innerHTML = '';
  $('needWrap').innerHTML = '';
  setStatus('—', '');
}

function init(){
  // speed label
  const sp = $('speed');
  const syncSpeed = () => {
    $('speedLabel').textContent = `${sp.value}ms`;
    if(intervalId){
      // apply new speed from next tick
      clearInterval(intervalId);
      intervalId = null;
      isRunning = false;
      startAuto();
    }
  };
  sp.addEventListener('input', syncSpeed);
  syncSpeed();

  $('btnGenerate').addEventListener('click', generateRandomState);

  // Apply process count
  const applyProc = () => {
    const n = Number($('procCount')?.value || 5);
    P = Math.max(2, Math.min(15, Math.floor(n)));
    $('pCount').textContent = String(P);
    // regenerate for the new P
    generateRandomState();
  };
  $('btnApply').addEventListener('click', applyProc);
  $('btnStart').addEventListener('click', () => {
    if(!allocation.length) generateRandomState();
    startAuto();
  });
  $('btnStep').addEventListener('click', () => {
    if(!allocation.length) return;
    setStatus('Running…', '');
    stepOnce();
  });
  $('btnSolution').addEventListener('click', () => {
    if(!allocation.length) generateRandomState();
    solution();
  });
  $('btnReset').addEventListener('click', () => {
    resetAll();
  });

  resetAll();
}

init();
