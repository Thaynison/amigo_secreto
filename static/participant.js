const appState = {
  activePin: "",
  giverName: "",
  poolNames: [],
  spinning: false,
};

const els = {
  eventTitle: document.getElementById("eventTitle"),
  eventMeta: document.getElementById("eventMeta"),
  progressText: document.getElementById("progressText"),
  progressFill: document.getElementById("progressFill"),
  stepPin: document.getElementById("stepPin"),
  stepWaiting: document.getElementById("stepWaiting"),
  stepSpin: document.getElementById("stepSpin"),
  stepResult: document.getElementById("stepResult"),
  pinForm: document.getElementById("pinForm"),
  pinInput: document.getElementById("pinInput"),
  enterPinBtn: document.getElementById("enterPinBtn"),
  waitGiver: document.getElementById("waitGiver"),
  spinGiver: document.getElementById("spinGiver"),
  rouletteDisplay: document.getElementById("rouletteDisplay"),
  spinBtn: document.getElementById("spinBtn"),
  resGiver: document.getElementById("resGiver"),
  resReceiver: document.getElementById("resReceiver"),
  receiverDetails: document.getElementById("receiverDetails"),
  detailsGrid: document.getElementById("detailsGrid"),
  noDetailsHint: document.getElementById("noDetailsHint"),
  toast: document.getElementById("toast"),
};

let toastTimer;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 3500);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showStep(stepEl) {
  [els.stepPin, els.stepWaiting, els.stepSpin, els.stepResult].forEach((el) =>
    el.classList.add("hidden")
  );
  stepEl.classList.remove("hidden");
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

  const total = data.total_participants || 0;
  const drawn = data.drawn_count || 0;
  const pct = total > 0 ? Math.round((drawn / total) * 100) : 0;
  els.progressText.textContent = data.draw_open
    ? `${drawn} de ${total} sorteados`
    : "Sorteio em preparacao";
  els.progressFill.style.width = `${data.draw_open ? pct : 0}%`;
}

function renderReceiverResult(giverName, receiver) {
  els.resGiver.textContent = giverName;
  els.resReceiver.textContent = receiver.name;

  const fields = [
    { label: "Sugestoes de Presente", value: receiver.wishlist },
    { label: "Tamanhos (Roupa / Calcado)", value: receiver.sizes },
    { label: "Cores / Estilos Favoritos", value: receiver.favorites },
    { label: "O que NAO gosta / Restricoes", value: receiver.dislikes },
    { label: "Informacoes Especificas", value: receiver.notes },
  ].filter((f) => f.value && f.value.trim().length > 0);

  if (fields.length > 0) {
    els.detailsGrid.innerHTML = fields
      .map(
        (f) => `
      <div class="detail-item">
        <span class="detail-label">${escapeHtml(f.label)}</span>
        <span class="detail-value">${escapeHtml(f.value)}</span>
      </div>`
      )
      .join("");
    els.receiverDetails.classList.remove("hidden");
    els.noDetailsHint.classList.add("hidden");
  } else {
    els.receiverDetails.classList.add("hidden");
    els.noDetailsHint.classList.remove("hidden");
  }

  showStep(els.stepResult);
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
      els.rouletteDisplay.textContent = names[step % names.length];
      step += 1;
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

els.pinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const pin = els.pinInput.value.trim();
  if (!pin) return;

  els.enterPinBtn.disabled = true;
  els.enterPinBtn.textContent = "Verificando PIN...";

  try {
    const res = await fetch("/api/profile/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || "PIN invalido.");
      return;
    }

    appState.activePin = pin;
    appState.giverName = data.giver_name;
    appState.poolNames = data.pool_names || [];

    if (!data.draw_open) {
      els.waitGiver.textContent = data.giver_name;
      showStep(els.stepWaiting);
      return;
    }

    if (data.drawn && data.receiver) {
      renderReceiverResult(data.giver_name, data.receiver);
      return;
    }

    els.spinGiver.textContent = data.giver_name;
    els.rouletteDisplay.textContent = "Clique em Rodar!";
    showStep(els.stepSpin);
  } catch {
    showToast("Erro de conexao. Tente novamente.");
  } finally {
    els.enterPinBtn.disabled = false;
    els.enterPinBtn.textContent = "Acessar Meu Perfil";
  }
});

els.spinBtn.addEventListener("click", async () => {
  if (appState.spinning || !appState.activePin) return;

  appState.spinning = true;
  els.spinBtn.disabled = true;
  els.spinBtn.textContent = "Sorteando...";

  try {
    const res = await fetch("/api/spin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: appState.activePin }),
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || "Nao foi possivel realizar o sorteio.");
      return;
    }

    if (!data.already_drawn) {
      await runRouletteAnimation(data.receiver.name, appState.poolNames);
      launchConfetti();
    }

    renderReceiverResult(data.giver_name, data.receiver);
    await loadPublicInfo();
  } catch {
    showToast("Erro de conexao. Tente novamente.");
  } finally {
    els.spinBtn.disabled = false;
    els.spinBtn.textContent = "Rodar e Descobrir meu Amigo Secreto";
    appState.spinning = false;
  }
});

document.querySelectorAll(".exit-profile-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    appState.activePin = "";
    appState.giverName = "";
    appState.poolNames = [];
    els.pinInput.value = "";
    showStep(els.stepPin);
    els.pinInput.focus();
  });
});

loadPublicInfo();
