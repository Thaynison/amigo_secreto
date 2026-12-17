const toastEl = document.getElementById("toast");
let toastTimer;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

if (!window.IS_ADMIN) {
  const loginForm = document.getElementById("loginForm");
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = document.getElementById("adminPin").value;
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Senha invalida.");
      return;
    }
    window.location.reload();
  });
} else {
  const els = {
    settingsForm: document.getElementById("settingsForm"),
    eventName: document.getElementById("eventName"),
    eventBudget: document.getElementById("eventBudget"),
    eventDate: document.getElementById("eventDate"),
    singleForm: document.getElementById("singleForm"),
    bulkForm: document.getElementById("bulkForm"),
    participantName: document.getElementById("participantName"),
    participantWishlist: document.getElementById("participantWishlist"),
    bulkNames: document.getElementById("bulkNames"),
    participantCount: document.getElementById("participantCount"),
    drawStatusText: document.getElementById("drawStatusText"),
    participantsList: document.getElementById("participantsList"),
    drawHint: document.getElementById("drawHint"),
    startDrawBtn: document.getElementById("startDrawBtn"),
    resetDrawBtn: document.getElementById("resetDrawBtn"),
    copyAppUrlBtn: document.getElementById("copyAppUrlBtn"),
    clearAllBtn: document.getElementById("clearAllBtn"),
    pairsSection: document.getElementById("pairsSection"),
    pairsList: document.getElementById("pairsList"),
    togglePairsBtn: document.getElementById("togglePairsBtn"),
  };

  let adminState = { settings: {}, participants: [], draw_open: false };
  let showPairs = false;

  async function fetchAdminState() {
    const res = await fetch("/api/admin/state");
    if (res.status === 401) {
      window.location.reload();
      return;
    }
    const data = await res.json();
    adminState = data;
    renderAdmin();
  }

  function renderAdmin() {
    const s = adminState.settings || {};
    els.eventName.value = s.event_name || "Amigo Secreto de Natal";
    els.eventBudget.value = s.budget || "";
    els.eventDate.value = s.event_date || "";

    const list = adminState.participants || [];
    const open = Boolean(adminState.draw_open);
    const drawnCount = list.filter((p) => p.drawn).length;

    els.participantCount.textContent = list.length;
    els.drawStatusText.textContent = open
      ? `Sorteio liberado — ${drawnCount} de ${list.length} ja rodaram.`
      : "Sorteio ainda fechado (voce pode adicionar ou remover nomes).";

    if (list.length === 0) {
      els.participantsList.innerHTML =
        '<p class="empty-state">Nenhum participante cadastrado ainda.</p>';
    } else {
      els.participantsList.innerHTML = list
        .map(
          (p) => `
        <div class="participant-item">
          <div>
            <div class="participant-name">${escapeHtml(p.name)}</div>
            ${
              p.wishlist
                ? `<div class="participant-wish">Dica: ${escapeHtml(p.wishlist)}</div>`
                : ""
            }
            ${
              open
                ? `<span class="status-tag ${p.drawn ? "done" : ""}">${
                    p.drawn ? "Ja sorteou" : "Aguardando rodar"
                  }</span>`
                : ""
            }
          </div>
          ${
            !open
              ? `<button class="remove-btn" title="Remover" onclick="deleteParticipant(${p.id})">&times;</button>`
              : ""
          }
        </div>`
        )
        .join("");
    }

    els.startDrawBtn.disabled = list.length < 2 || open;
    if (open) {
      els.drawHint.textContent =
        "Sorteio ativo! Compartilhe o link da pagina inicial para cada pessoa entrar com o nome e rodar.";
      els.startDrawBtn.classList.add("hidden");
      els.resetDrawBtn.classList.remove("hidden");
      els.pairsSection.classList.remove("hidden");
      renderPairs(list);
    } else {
      els.drawHint.textContent =
        list.length >= 2
          ? `Tudo pronto! Clique para gerar o sorteio no Neon e liberar para os ${list.length} participantes.`
          : "Cadastre pelo menos 2 pessoas (ideal: 3 ou mais) para liberar o sorteio.";
      els.startDrawBtn.classList.remove("hidden");
      els.resetDrawBtn.classList.add("hidden");
      els.pairsSection.classList.add("hidden");
      showPairs = false;
      els.pairsList.classList.add("hidden");
      els.togglePairsBtn.textContent = "Mostrar Quem Tirou Quem";
    }
  }

  function renderPairs(list) {
    const withPairs = list.filter((p) => p.receiver_name);
    if (withPairs.length === 0) {
      els.pairsList.innerHTML = '<p class="empty-state">Nenhum par gerado.</p>';
      return;
    }
    els.pairsList.innerHTML = withPairs
      .map(
        (p) => `
      <div class="pair-row">
        <div>
          <div class="pair-names">
            <span class="pair-giver">${escapeHtml(p.name)}</span>
            <span class="pair-arrow">&rarr;</span>
            <span class="pair-receiver">${escapeHtml(p.receiver_name)}</span>
          </div>
          ${
            p.receiver_wishlist
              ? `<div class="pair-wish">Dica de ${escapeHtml(p.receiver_name)}: ${escapeHtml(p.receiver_wishlist)}</div>`
              : ""
          }
        </div>
        <span class="status-tag ${p.drawn ? "done" : ""}">
          ${p.drawn ? "Ja rodou" : "Ainda nao rodou"}
        </span>
      </div>`
      )
      .join("");
  }

  els.togglePairsBtn.addEventListener("click", () => {
    showPairs = !showPairs;
    els.pairsList.classList.toggle("hidden", !showPairs);
    els.togglePairsBtn.textContent = showPairs
      ? "Ocultar Resultado"
      : "Mostrar Quem Tirou Quem";
  });

  window.deleteParticipant = async function (id) {
    const res = await fetch(`/api/admin/participants/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao remover.");
      return;
    }
    showToast("Participante removido.");
    fetchAdminState();
  };

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      els.singleForm.classList.toggle("hidden", tab !== "single");
      els.bulkForm.classList.toggle("hidden", tab !== "bulk");
    });
  });

  els.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_name: els.eventName.value,
        budget: els.eventBudget.value,
        event_date: els.eventDate.value,
      }),
    });
    if (res.ok) {
      showToast("Detalhes salvos!");
      fetchAdminState();
    }
  });

  els.singleForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/api/admin/participants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: els.participantName.value,
        wishlist: els.participantWishlist.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao adicionar.");
      return;
    }
    els.participantName.value = "";
    els.participantWishlist.value = "";
    els.participantName.focus();
    showToast("Participante salvo no PostgreSQL!");
    fetchAdminState();
  });

  els.bulkForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/api/admin/participants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bulk: els.bulkNames.value }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao importar.");
      return;
    }
    els.bulkNames.value = "";
    showToast(
      `${data.added.length} adicionado(s)` +
        (data.skipped.length ? `, ${data.skipped.length} ignorado(s).` : ".")
    );
    fetchAdminState();
  });

  els.startDrawBtn.addEventListener("click", async () => {
    const res = await fetch("/api/admin/draw/start", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao liberar sorteio.");
      return;
    }
    showToast(`Sorteio liberado para ${data.total} participantes!`);
    fetchAdminState();
  });

  els.resetDrawBtn.addEventListener("click", async () => {
    if (!confirm("Resetar o sorteio? Todos os participantes precisarao rodar novamente.")) return;
    const res = await fetch("/api/admin/draw/reset", { method: "POST" });
    if (res.ok) {
      showToast("Sorteio resetado.");
      fetchAdminState();
    }
  });

  els.clearAllBtn.addEventListener("click", async () => {
    if (!confirm("Apagar todos os participantes e o sorteio do banco?")) return;
    const res = await fetch("/api/admin/participants/clear", { method: "POST" });
    if (res.ok) {
      showToast("Banco limpo.");
      fetchAdminState();
    }
  });

  els.copyAppUrlBtn.addEventListener("click", async () => {
    const url = window.location.origin + "/";
    try {
      await navigator.clipboard.writeText(url);
      showToast("Link da tela de sorteio copiado!");
    } catch {
      prompt("Copie o link do app:", url);
    }
  });

  fetchAdminState();
}
