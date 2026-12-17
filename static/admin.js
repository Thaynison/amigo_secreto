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
    // Aba Informacoes das Pessoas
    profilesEmpty: document.getElementById("profilesEmpty"),
    profilesEditor: document.getElementById("profilesEditor"),
    profilePersonSelect: document.getElementById("profilePersonSelect"),
    profileForm: document.getElementById("profileForm"),
    profWishlist: document.getElementById("profWishlist"),
    profSizes: document.getElementById("profSizes"),
    profFavorites: document.getElementById("profFavorites"),
    profDislikes: document.getElementById("profDislikes"),
    profNotes: document.getElementById("profNotes"),
    // Aba Resultados
    resultsClosedHint: document.getElementById("resultsClosedHint"),
    pairsList: document.getElementById("pairsList"),
    togglePairsBtn: document.getElementById("togglePairsBtn"),
  };

  let adminState = { settings: {}, participants: [], draw_open: false };
  let showPairs = false;
  let selectedProfileId = null;

  // Navegacao entre abas principais do Admin
  document.querySelectorAll(".admin-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".admin-tab-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.adminTab}`).classList.remove("hidden");
    });
  });

  function hasExtraInfo(p) {
    return Boolean(p.wishlist || p.sizes || p.favorites || p.dislikes || p.notes);
  }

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
          <div class="participant-top">
            <div class="participant-name">${escapeHtml(p.name)}</div>
            ${
              !open
                ? `<button class="remove-btn" title="Remover" onclick="deleteParticipant(${p.id})">&times;</button>`
                : ""
            }
          </div>

          <div class="participant-pin-row">
            <div>
              <span class="small-muted">PIN: </span>
              <span class="pin-code">${escapeHtml(p.access_pin || "------")}</span>
            </div>
            <div class="pin-actions">
              <button type="button" class="btn btn-ghost btn-sm" onclick="copyPin('${escapeHtml(p.name)}', '${escapeHtml(p.access_pin || "")}')">Copiar</button>
              <button type="button" class="btn btn-ghost btn-sm" title="Gerar novo PIN" onclick="regenPin(${p.id}, '${escapeHtml(p.name)}')">Novo</button>
            </div>
          </div>

          <div class="participant-badges">
            ${
              open
                ? `<span class="status-tag ${p.drawn ? "done" : ""}">${
                    p.drawn ? "Ja rodou" : "Aguardando rodar"
                  }</span>`
                : ""
            }
            <span class="status-tag ${hasExtraInfo(p) ? "info-ok" : ""}">
              ${hasExtraInfo(p) ? "Info preenchida" : "Sem info extra"}
            </span>
            <button type="button" class="btn btn-ghost btn-sm" onclick="openProfileEditor(${p.id})">Editar Info</button>
          </div>
        </div>`
        )
        .join("");
    }

    els.startDrawBtn.disabled = list.length < 2 || open;
    if (open) {
      els.drawHint.textContent =
        "Sorteio ativo! Entregue o link do app e o PIN individual de cada pessoa.";
      els.startDrawBtn.classList.add("hidden");
      els.resetDrawBtn.classList.remove("hidden");
      els.resultsClosedHint.classList.add("hidden");
      els.togglePairsBtn.classList.remove("hidden");
      renderPairs(list);
    } else {
      els.drawHint.textContent =
        list.length >= 2
          ? `Tudo pronto! Clique para gerar o sorteio no Neon e liberar para os ${list.length} participantes.`
          : "Cadastre pelo menos 2 pessoas (ideal: 3 ou mais) para liberar o sorteio.";
      els.startDrawBtn.classList.remove("hidden");
      els.resetDrawBtn.classList.add("hidden");
      els.resultsClosedHint.classList.remove("hidden");
      els.togglePairsBtn.classList.add("hidden");
      showPairs = false;
      els.pairsList.classList.add("hidden");
      els.togglePairsBtn.textContent = "Mostrar Quem Tirou Quem";
    }

    renderProfilesTab(list);
  }

  function renderProfilesTab(list) {
    if (list.length === 0) {
      els.profilesEmpty.classList.remove("hidden");
      els.profilesEditor.classList.add("hidden");
      return;
    }

    els.profilesEmpty.classList.add("hidden");
    els.profilesEditor.classList.remove("hidden");

    els.profilePersonSelect.innerHTML = list
      .map(
        (p) =>
          `<option value="${p.id}">${escapeHtml(p.name)} (PIN: ${escapeHtml(p.access_pin || "")})</option>`
      )
      .join("");

    if (!selectedProfileId || !list.some((p) => p.id === Number(selectedProfileId))) {
      selectedProfileId = list[0].id;
    }
    els.profilePersonSelect.value = String(selectedProfileId);
    fillProfileForm(Number(selectedProfileId));
  }

  function fillProfileForm(id) {
    const p = (adminState.participants || []).find((item) => item.id === id);
    if (!p) return;
    selectedProfileId = id;
    els.profWishlist.value = p.wishlist || "";
    els.profSizes.value = p.sizes || "";
    els.profFavorites.value = p.favorites || "";
    els.profDislikes.value = p.dislikes || "";
    els.profNotes.value = p.notes || "";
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

  window.openProfileEditor = function (id) {
    selectedProfileId = id;
    document.querySelector('[data-admin-tab="profiles"]').click();
    els.profilePersonSelect.value = String(id);
    fillProfileForm(id);
  };

  window.copyPin = async function (name, pin) {
    const text = `Ola ${name}! Acesse ${window.location.origin}/ e use seu PIN secreto: ${pin}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`PIN de ${name} copiado!`);
    } catch {
      prompt(`PIN de ${name}:`, text);
    }
  };

  window.regenPin = async function (id, name) {
    if (!confirm(`Gerar um novo PIN para ${name}? O PIN antigo deixara de funcionar.`)) return;
    const res = await fetch(`/api/admin/participants/${id}/regenerate-pin`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao gerar novo PIN.");
      return;
    }
    showToast(`Novo PIN de ${name}: ${data.access_pin}`);
    fetchAdminState();
  };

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

  els.profilePersonSelect.addEventListener("change", () => {
    fillProfileForm(Number(els.profilePersonSelect.value));
  });

  els.profileForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = Number(els.profilePersonSelect.value);
    const res = await fetch(`/api/admin/participants/${id}/details`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        wishlist: els.profWishlist.value,
        sizes: els.profSizes.value,
        favorites: els.profFavorites.value,
        dislikes: els.profDislikes.value,
        notes: els.profNotes.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao salvar informacoes.");
      return;
    }
    showToast("Informacoes da pessoa salvas no PostgreSQL!");
    fetchAdminState();
  });

  els.togglePairsBtn.addEventListener("click", () => {
    showPairs = !showPairs;
    els.pairsList.classList.toggle("hidden", !showPairs);
    els.togglePairsBtn.textContent = showPairs
      ? "Ocultar Resultado"
      : "Mostrar Quem Tirou Quem";
  });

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
    showToast("Participante salvo e PIN gerado!");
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
      `${data.added.length} adicionado(s) com PIN` +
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
