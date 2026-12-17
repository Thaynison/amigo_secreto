const appState = {
  participants: [],
  drawOpen: false,
  spinning: false,
};

const els = {
  eventTitle: document.getElementById("eventTitle"),
  eventMeta: document.getElementById("eventMeta"),
  closedCard: document.getElementById("closedCard"),
  spinCard: document.getElementById("spinCard"),
  progressText: document.getElementById("progressText"),
  progressFill: document.getElementById("progressFill"),
  stepSelect: document.getElementById("stepSelect"),
  stepResult: document.getElementById("stepResult"),
  participantSelect: document.getElementById("participantSelect"),
  alreadyDrawnAlert: document.getElementById("alreadyDrawnAlert"),
  rouletteDisplay: document.getElementById("rouletteDisplay"),
  spinBtn: document.getElementById("spinBtn"),
  resGiver: document.getElementById("resGiver"),
  resReceiver: document.getElementById("resReceiver"),
  resWishlistBox: document.getElementById("resWishlistBox"),
  resWishlist: document.getElementById("resWishlist"),
  hideResultBtn: document.getElementById("hideResultBtn"),
  toast: document.getElementById("toast"),
};

let toastTimer;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 3500);
}

async function loadPublicInfo() {
  const res = await fetch("/api/public/info");
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Erro ao carregar dados.");
    return;
  }

  els.eventTitle.textContent = data.event_name || "Amigo Secreto de Natal";

  const pills = [];
  if (data.budget) pills.push(`<span class="meta-pill">Valor: ${escapeHtml(data.budget)}</span>`);
  if (data.event_date) pills.push(`<span class="meta-pill">Data: ${escapeHtml(data.event_date)}</span>`);
  if (pills.length) {
    els.eventMeta.innerHTML = pills.join("");
    els.eventMeta.classList.remove("hidden");
  } else {
    els.eventMeta.classList.add("hidden");
  }

  appState.drawOpen = Boolean(data.draw_open);
  appState.participants = data.participants || [];

  if (!appState.drawOpen) {
    els.closedCard.classList.remove("hidden");
    els.spinCard.classList.add("hidden");
    return;
  }

  els.closedCard.classList.add("hidden");
  els.spinCard.classList.remove("hidden");

  const total = data.total_participants || 0;
  const drawn = data.drawn_count || 0;
  const pct = total > 0 ? Math.round((drawn / total) * 100) : 0;
  els.progressText.textContent = `${drawn} de ${total} sorteados`;
  els.progressFill.style.width = `${pct}%`;

  const previousValue = els.participantSelect.value;
  els.participantSelect.innerHTML = '<option value="">-- Selecione seu nome --</option>';
  appState.participants.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.name;
    opt.textContent = p.drawn ? `${p.name} (ja sorteou)` : p.name;
    opt.dataset.drawn = p.drawn ? "1" : "0";
    els.participantSelect.appendChild(opt);
  });

  if (previousValue) {
    els.participantSelect.value = previousValue;
  }
  updateSelectionUI();
}

function updateSelectionUI() {
  const selectedName = els.participantSelect.value;
  const participant = appState.participants.find((p) => p.name === selectedName);

  if (!participant) {
    els.alreadyDrawnAlert.classList.add("hidden");
    els.spinBtn.disabled = true;
    els.rouletteDisplay.textContent = "Pronto para sortear";
    return;
  }

  if (participant.drawn) {
    els.alreadyDrawnAlert.classList.remove("hidden");
    els.spinBtn.disabled = true;
    els.rouletteDisplay.textContent = "Sorteio ja realizado";
  } else {
    els.alreadyDrawnAlert.classList.add("hidden");
    els.spinBtn.disabled = false;
    els.rouletteDisplay.textContent = "Clique em Rodar!";
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function runRouletteAnimation(finalName, poolNames) {
  return new Promise((resolve) => {
    const names = poolNames.length > 0 ? poolNames : [finalName];
    els.rouletteDisplay.classList.add("spinning");
    let step = 0;
    const totalSteps = 26;

    function tick() {
      if (step >= totalSteps) {
        els.rouletteDisplay.classList.remove("spinning");
        els.rouletteDisplay.textContent = finalName;
        resolve();
        return;
      }
      const randomName = names[step % names.length];
      els.rouletteDisplay.textContent = randomName;
      step += 1;
      // Desaceleracao progressiva
      const delay = 55 + Math.pow(step, 1.55) * 4;
      setTimeout(tick, delay);
    }

    tick();
  });
}

function launchConfetti() {
  const canvas = document.getElementById("confettiCanvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ["#d4aa2d", "#a81f29", "#113424", "#f6df90", "#ffffff"];
  const pieces = Array.from({ length: 85 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 140,
    w: 7 + Math.random() * 6,
    h: 10 + Math.random() * 8,
    vx: (Math.random() - 0.5) * 3,
    vy: 2.5 + Math.random() * 4,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.16,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));

  let frames = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    frames += 1;
    if (frames < 140) {
      requestAnimationFrame(draw);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  draw();
}

els.participantSelect.addEventListener("change", updateSelectionUI);

els.spinBtn.addEventListener("click", async () => {
  if (appState.spinning) return;
  const selectedName = els.participantSelect.value;
  if (!selectedName) return;

  appState.spinning = true;
  els.spinBtn.disabled = true;
  els.participantSelect.disabled = true;
  els.spinBtn.textContent = "Sorteando...";

  try {
    const res = await fetch("/api/spin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: selectedName }),
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || "Nao foi possivel realizar o sorteio.");
      await loadPublicInfo();
      els.participantSelect.disabled = false;
      els.spinBtn.textContent = "Rodar e Descobrir meu Amigo Secreto";
      appState.spinning = false;
      return;
    }

    const pool = appState.participants
      .map((p) => p.name)
      .filter((n) => n !== selectedName);

    await runRouletteAnimation(data.receiver_name, pool);
    launchConfetti();

    els.resGiver.textContent = data.giver_name;
    els.resReceiver.textContent = data.receiver_name;
    if (data.receiver_wishlist) {
      els.resWishlist.textContent = data.receiver_wishlist;
      els.resWishlistBox.classList.remove("hidden");
    } else {
      els.resWishlistBox.classList.add("hidden");
    }

    els.stepSelect.classList.add("hidden");
    els.stepResult.classList.remove("hidden");
    await loadPublicInfo();
  } catch {
    showToast("Erro de conexao. Tente novamente.");
  } finally {
    els.participantSelect.disabled = false;
    els.spinBtn.textContent = "Rodar e Descobrir meu Amigo Secreto";
    appState.spinning = false;
  }
});

els.hideResultBtn.addEventListener("click", () => {
  els.stepResult.classList.add("hidden");
  els.stepSelect.classList.remove("hidden");
  els.participantSelect.value = "";
  updateSelectionUI();
});

loadPublicInfo();
