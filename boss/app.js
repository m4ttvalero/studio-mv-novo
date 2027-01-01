/* Studio MV · Painel administrativo (/boss)
 * Todos os dados são lidos e gravados no Supabase. As regras de acesso ficam no banco (RLS).
 */

/* ===================== Configuração ===================== */
const SUPABASE_URL = "https://gndnnjjxzmarwnvkeaba.supabase.co";
const SUPABASE_KEY = "sb_publishable_L_58cKj5-Zc9_bsMSsc3Hg_jTmaOEwH";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PAY = ["Pix", "Dinheiro", "Transferência", "Cartão", "Outra"];
const MSG_STATUS = [
  "Nova",
  "Em análise",
  "Respondida",
  "Convertida em cliente",
  "Arquivada",
];
const PROJ_STATUS = [
  "Aguardando início",
  "Em andamento",
  "Aguardando aprovação do cliente",
  "Em ajustes",
  "Concluído",
  "Entregue",
  "Cancelado",
];
const CONTRACT_STATUS = [
  "Em elaboração",
  "Aguardando assinatura",
  "Ativo",
  "Concluído",
  "Cancelado",
  "Vencido",
];
const BILLING = ["Único", "Mensal", "Trimestral", "Anual"];
const EXP_CAT = [
  "Ferramentas",
  "Plataformas",
  "Domínios",
  "Marketing",
  "Operacional",
  "Outros",
];
const RECURR = ["Nenhuma", "Mensal", "Anual"];
const SERVICES = [
  "Landing page",
  "Site institucional",
  "Funcionalidade personalizada",
  "Ainda não sei",
];
const PORTFOLIO_TYPES = [
  "Landing Page",
  "Site Institucional",
  "Funcionalidade Personalizada",
];
const TABLE_LABEL = {
  clients: "Cliente",
  projects: "Projeto",
  project_stages: "Etapa",
  waitlist: "Fila de espera",
  messages: "Solicitação",
  contracts: "Contrato",
  contract_files: "Anexo",
  receivables: "Cobrança",
  payments: "Pagamento",
  expenses: "Despesa",
  expense_payments: "Pagamento de despesa",
  portfolio: "Portfólio",
};
const ACTION_LABEL = {
  insert: "Criado",
  update: "Atualizado",
  delete: "Excluído",
};

/* Cache dos dados de apoio (clientes, projetos, contratos) e financeiro */
const DB = { clients: [], projects: [], contracts: [] };
let FIN = {
  receivables: [],
  payments: [],
  expenses: [],
  expensePayments: [],
};
let MEMBER_CONTEXT = { isAdmin: false, profile: null };
let NOTIFICATIONS = [];
let NOTIFICATION_CHANNEL = null;
let NOTIFICATION_STORAGE_KEY = null;
let MESSAGE_CHECKPOINT_KEY = null;
let NOTIFICATION_SOUND_PENDING = false;
const MESSAGE_SOUND_NOTIFIED = new Set();
let REALTIME_REFRESH_TIMER = null;
let REALTIME_REFRESH_PENDING = false;
let NOTIFICATION_AUDIO = null;
const NOTIFIED_TASK_COMPLETIONS = new Set();
let NOTIFICATION_SOUND_ENABLED =
  localStorage.getItem("boss-notification-sound") === "true";
const CACHE = {
  clients: () => DB.clients,
  projects: () => DB.projects,
  contracts: () => DB.contracts,
};

/* Registros de ações por atributo data-act, data-change, data-input e data-submit */
const GACT = {}; /* ações globais (botões) */
let CHG = {}; /* alterações de campos, por view */
let INP = {}; /* digitação em campos de busca, por view */
let SUB = {}; /* envio de formulários embutidos, por view */

/* ===================== Utilitários ===================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MAIN = $("#main");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const brl = (v) =>
  (Number(v) || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
const pad = (n) => String(n).padStart(2, "0");
const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const monthOf = (iso) => String(iso).slice(0, 7);
const fmtDate = (d) =>
  d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—";
const fmtDateTime = (d) =>
  new Date(d).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const sum = (arr) => arr.reduce((t, x) => t + Number(x || 0), 0);
const cname = (id) => (DB.clients.find((c) => c.id === id) || {}).name || "—";
const hit = (q, fields) => {
  const t = (q || "").trim().toLowerCase();
  return (
    !t ||
    fields.some((f) =>
      String(f ?? "")
        .toLowerCase()
        .includes(t),
    )
  );
};

/* Campo de busca compartilhado — mesmo visual em todas as telas do painel (/boss) */
const searchInput = (name, placeholder, ariaLabel) =>
  `<input class="search-input" type="search" data-input="${esc(name)}" placeholder="${esc(placeholder)}" aria-label="${esc(ariaLabel)}">`;

const safeName = (n) =>
  n
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
const numCSV = (v) =>
  Number(v || 0)
    .toFixed(2)
    .replace(".", ",");

function parseMoney(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/R\$/gi, "").replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function friendly(e) {
  const code = e && e.code;
  if (code === "PGRST116") {
    return isMissingRecordError(e)
      ? "Este registro não foi encontrado. Ele pode ter sido removido ou seu acesso pode ter mudado; atualize a tela e tente novamente."
      : "A consulta encontrou mais de um registro quando esperava apenas um. Atualize a tela e, se o erro continuar, avise o administrador.";
  }
  if (code === "23505")
    return "Já existe um registro com estes dados (por exemplo, um cliente com o mesmo e-mail).";
  if (code === "23503")
    return 'Este registro possui dados vinculados que impedem a exclusão. Remova os registros dependentes ou arquive o registro, quando disponível.';
  if (code === "23514")
    return "Algum valor não respeita as regras (datas, valores ou campos obrigatórios).";
  if (code === "42501")
    return "Você não tem permissão para esta ação. Confirme se entrou com a conta administradora.";
  if (e && e.message) return e.message;
  return "Não foi possível concluir a ação. Tente novamente.";
}

function toast(msg, ok = true) {
  const t = document.createElement("div");
  t.className = "toast " + (ok ? "ok" : "bad");
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 3800);
}

function renderNotifications() {
  const list = $("#notifications-list");
  const count = $("#notifications-count");
  const unread = NOTIFICATIONS.filter((notification) => !notification.read).length;
  count.textContent = unread > 99 ? "99+" : String(unread);
  count.hidden = unread === 0;
  list.innerHTML = NOTIFICATIONS.length
    ? NOTIFICATIONS.map(
        (notification) => `<li>
          <button class="notification-item ${notification.read ? "" : "unread"}" type="button" data-notification-id="${notification.id}">
            <strong>${esc(notification.title)}</strong>
            <span>${esc(notification.body)}</span>
            <time>${fmtDateTime(notification.createdAt)}</time>
          </button>
        </li>`,
      ).join("")
    : '<li class="notification-empty">Nenhuma notificação por enquanto.</li>';
}

function loadStoredNotifications(userId) {
  NOTIFICATION_STORAGE_KEY = `boss-notifications-${userId}`;
  MESSAGE_CHECKPOINT_KEY = `boss-message-checkpoint-${userId}`;
  const stored = localStorage.getItem(NOTIFICATION_STORAGE_KEY);
  if (!stored) {
    NOTIFICATIONS = [];
    return;
  }
  try {
    const parsed = JSON.parse(stored);
    NOTIFICATIONS = Array.isArray(parsed)
      ? parsed.filter(
          (item) =>
            item &&
            typeof item.id === "string" &&
            typeof item.title === "string" &&
            typeof item.body === "string" &&
            typeof item.createdAt === "string",
        ).slice(0, 30)
      : [];
  } catch (error) {
    toast("Não foi possível recuperar as notificações salvas neste navegador.", false);
    NOTIFICATIONS = [];
  }
}

function persistNotifications() {
  if (!NOTIFICATION_STORAGE_KEY) return;
  localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(NOTIFICATIONS));
}

function markMessageNotificationsRead(messageId) {
  let changed = false;
  NOTIFICATIONS.forEach((notification) => {
    if (notification.entityId === messageId && !notification.read) {
      notification.read = true;
      changed = true;
    }
  });
  if (changed) {
    persistNotifications();
    renderNotifications();
  }
}

function removeMessageNotification(messageId) {
  const notificationId = `message:${messageId}`;
  const remaining = NOTIFICATIONS.filter(
    (notification) =>
      notification.id !== notificationId &&
      notification.entityId !== messageId,
  );
  if (remaining.length === NOTIFICATIONS.length) return;
  NOTIFICATIONS = remaining;
  MESSAGE_SOUND_NOTIFIED.delete(notificationId);
  persistNotifications();
  renderNotifications();
}

function isMissingRecordError(error) {
  if (error?.code !== "PGRST116") return false;
  const details = String(error.details || "").toLowerCase();
  return details.includes("0 rows") || details.includes("zero rows");
}

function handleMissingMessage(messageId, error) {
  if (!isMissingRecordError(error)) {
    toast(friendly(error), false);
    return;
  }
  removeMessageNotification(messageId);
  if (location.hash === `#/mensagens/${messageId}`) {
    location.hash = "#/mensagens";
  }
  toast("Esta solicitação não está mais disponível. A notificação antiga foi removida.", false);
}

function playNotificationSound() {
  if (!NOTIFICATION_SOUND_ENABLED) return;
  if (!NOTIFICATION_AUDIO || NOTIFICATION_AUDIO.state !== "running") {
    NOTIFICATION_SOUND_PENDING = true;
    return;
  }
  NOTIFICATION_SOUND_PENDING = false;
  const start = NOTIFICATION_AUDIO.currentTime;
  [880, 660].forEach((frequency, index) => {
    const time = start + index * 0.16;
    const oscillator = NOTIFICATION_AUDIO.createOscillator();
    const volume = NOTIFICATION_AUDIO.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, time);
    volume.gain.setValueAtTime(0.0001, time);
    volume.gain.exponentialRampToValueAtTime(0.12, time + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
    oscillator.connect(volume);
    volume.connect(NOTIFICATION_AUDIO.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.14);
  });
}

function resumeNotificationAudioFromGesture() {
  if (!NOTIFICATION_SOUND_ENABLED) return Promise.resolve();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return Promise.resolve();
  if (!NOTIFICATION_AUDIO) NOTIFICATION_AUDIO = new AudioContextClass();
  const resume =
    NOTIFICATION_AUDIO.state === "suspended"
      ? NOTIFICATION_AUDIO.resume()
      : Promise.resolve();
  return resume.then(() => {
    if (NOTIFICATION_SOUND_PENDING) playNotificationSound();
  });
}

function playUnreadMessageSound(messageIds) {
  const pendingIds = [...new Set(messageIds)].filter(
    (id) => !MESSAGE_SOUND_NOTIFIED.has(id),
  );
  if (!pendingIds.length || !NOTIFICATION_SOUND_ENABLED) return;
  pendingIds.forEach((id) => MESSAGE_SOUND_NOTIFIED.add(id));
  playNotificationSound();
}

function notifyUser(title, body, route, options = {}) {
  const notificationId = options.id || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (NOTIFICATIONS.some((notification) => notification.id === notificationId)) {
    return false;
  }
  const notification = {
    id: notificationId,
    title,
    body,
    route,
    read: false,
    entityId: options.entityId || null,
    createdAt: options.createdAt || new Date().toISOString(),
  };
  NOTIFICATIONS.unshift(notification);
  NOTIFICATIONS = NOTIFICATIONS.slice(0, 30);
  persistNotifications();
  renderNotifications();
  if (options.playSound !== false) {
    if (
      NOTIFICATION_SOUND_ENABLED &&
      notification.entityId &&
      notification.id.startsWith("message:")
    ) {
      MESSAGE_SOUND_NOTIFIED.add(notification.id);
    }
    playNotificationSound();
  }
  if (
    options.showDesktop !== false &&
    NOTIFICATION_SOUND_ENABLED &&
    document.hidden &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    const desktop = new Notification(title, {
      body,
      icon: "../img/logo.png",
      tag: notification.id,
    });
    desktop.onclick = () => {
      window.focus();
      if (route) location.hash = route;
      desktop.close();
    };
  }
  return true;
}

async function loadMissedMessageNotifications() {
  const checkpoint = localStorage.getItem(MESSAGE_CHECKPOINT_KEY);
  const cutoff = new Date().toISOString();
  const messages = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    let query = sb
      .from("messages")
      .select("id,name,company,created_at")
      .lte("created_at", cutoff)
      .order("created_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (checkpoint) {
      query = query.gt("created_at", checkpoint);
    } else {
      query = query.eq("status", "Nova");
    }
    const { data, error } = await query;
    if (error) throw error;
    messages.push(...data);
    if (data.length < pageSize) break;
  }

  let added = 0;
  const unreadMessageIds = [];
  messages.forEach((message) => {
    const notificationId = `message:${message.id}`;
    const existing = NOTIFICATIONS.find(
      (notification) => notification.id === notificationId,
    );
    if (existing) {
      if (!existing.read) unreadMessageIds.push(notificationId);
      return;
    }
    if (
      notifyUser(
        "Nova solicitação",
        `${message.name}${message.company ? ` · ${message.company}` : ""}`,
        `#/mensagens/${message.id}`,
        {
          id: notificationId,
          entityId: message.id,
          createdAt: message.created_at,
          playSound: false,
          showDesktop: false,
        },
      )
    ) {
      added += 1;
      unreadMessageIds.push(notificationId);
    }
  });
  localStorage.setItem(MESSAGE_CHECKPOINT_KEY, cutoff);
  playUnreadMessageSound(unreadMessageIds);
  if (added) {
    if (
      NOTIFICATION_SOUND_ENABLED &&
      document.hidden &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const desktop = new Notification(
        added === 1 ? "Nova solicitação" : `${added} novas solicitações`,
        {
          body:
            added === 1
              ? "Abra o painel para conferir a mensagem recebida."
              : "Abra o painel para conferir as mensagens recebidas.",
          icon: "../img/logo.png",
          tag: `missed-messages-${Date.now()}`,
        },
      );
      desktop.onclick = () => {
        window.focus();
        location.hash = "#/mensagens";
        desktop.close();
      };
    }
  }
}

async function enableNotificationSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("Este navegador não oferece suporte a áudio.");
  const permissionRequest =
    "Notification" in window && Notification.permission === "default"
      ? Notification.requestPermission()
      : null;
  if (!NOTIFICATION_AUDIO) NOTIFICATION_AUDIO = new AudioContextClass();
  await NOTIFICATION_AUDIO.resume();
  NOTIFICATION_SOUND_ENABLED = true;
  localStorage.setItem("boss-notification-sound", "true");
  updateNotificationControls();
  playNotificationSound();
  if (permissionRequest) await permissionRequest;
  updateNotificationControls();
}

function updateNotificationControls() {
  const button = $("#notification-sound-toggle");
  const enabled = NOTIFICATION_SOUND_ENABLED;
  button.textContent = enabled
    ? !("Notification" in window)
      ? "Som ativado · alertas indisponíveis"
      : Notification.permission === "denied"
        ? "Som ativado · alertas bloqueados"
        : Notification.permission === "default"
          ? "Som ativado · permita alertas"
          : "Som e alertas ativados"
    : "Ativar som e alertas";
  button.setAttribute("aria-pressed", String(enabled));
}

function scheduleRealtimeRefresh() {
  if ($("#screen-app").hidden) return;
  REALTIME_REFRESH_PENDING = true;
  if (document.hidden || document.activeElement?.closest("form")) return;
  clearTimeout(REALTIME_REFRESH_TIMER);
  REALTIME_REFRESH_TIMER = setTimeout(() => {
    if (document.hidden || document.activeElement?.closest("form")) return;
    REALTIME_REFRESH_PENDING = false;
    route();
  }, 180);
}

function startRealtimeNotifications(userId) {
  if (NOTIFICATION_CHANNEL) {
    sb.removeChannel(NOTIFICATION_CHANNEL);
    NOTIFICATION_CHANNEL = null;
  }
  loadStoredNotifications(userId);
  renderNotifications();
  if (MEMBER_CONTEXT.isAdmin) {
    playUnreadMessageSound(
      NOTIFICATIONS.filter(
        (notification) => notification.entityId && !notification.read,
      ).map((notification) => notification.id),
    );
  }
  const channel = sb.channel(`boss-notifications-${userId}`);
  const realtimeTables = [
    ["clients", "clients", false],
    ["projects", "projects", false],
    ["project_stages", "projects", false],
    ["waitlist", "waitlist", false],
    ["messages", "messages", false],
    ["contracts", "contracts", false],
    ["contract_files", "contracts", false],
    ["receivables", "finance", false],
    ["payments", "finance", false],
    ["expenses", "finance", false],
    ["expense_payments", "finance", false],
    ["portfolio", "portfolio", false],
    ["members", null, true],
    ["settings", null, true],
    ["member_tasks", null, false],
    ["activity_log", null, true],
  ];
  realtimeTables.forEach(([table, module, adminOnly]) => {
    if (module && !hasModuleAccess(module)) return;
    if (adminOnly && !MEMBER_CONTEXT.isAdmin) return;
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table },
      scheduleRealtimeRefresh,
    );
  });
  if (!MEMBER_CONTEXT.isAdmin) {
    channel.on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "members",
        filter: `user_id=eq.${userId}`,
      },
      ({ new: profile }) => {
        MEMBER_CONTEXT.profile = profile;
        updateNavigation();
        scheduleRealtimeRefresh();
      },
    );
  }
  let catchupInProgress = false;
  let catchupRequested = false;
  const loadMissedMessages = async () => {
    if (catchupInProgress) {
      catchupRequested = true;
      return;
    }
    catchupInProgress = true;
    do {
      catchupRequested = false;
      try {
        await loadMissedMessageNotifications();
      } catch (error) {
        toast(friendly(error), false);
        break;
      }
    } while (catchupRequested);
    catchupInProgress = false;
  };
  if (MEMBER_CONTEXT.isAdmin) {
    channel.on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      ({ new: message }) => {
        if (message.status !== "Nova") return;
        notifyUser(
          "Nova solicitação",
          `${message.name} · ${message.company}`,
          `#/mensagens/${message.id}`,
          {
            id: `message:${message.id}`,
            entityId: message.id,
            createdAt: message.created_at,
          },
        );
      },
    );
    channel.on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "member_tasks" },
      async ({ new: task, old }) => {
        if (
          task.status !== "completed" ||
          old.status === "completed" ||
          NOTIFIED_TASK_COMPLETIONS.has(task.id)
        )
          return;
        NOTIFIED_TASK_COMPLETIONS.add(task.id);
        const { data: member, error } = await sb
          .from("members")
          .select("name")
          .eq("user_id", task.member_id)
          .single();
        if (error) {
          toast(friendly(error), false);
          return;
        }
        notifyUser(
          "Tarefa concluída",
          `${member.name} concluiu: ${task.title}`,
          `#/membro/${task.member_id}`,
        );
      },
    );
  } else {
    channel.on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "member_tasks",
        filter: `member_id=eq.${userId}`,
      },
      ({ new: task }) => {
        notifyUser(
          "Nova tarefa recebida",
          task.title,
          "#/tarefas",
        );
      },
    );
  }
  NOTIFICATION_CHANNEL = channel.subscribe((status, error) => {
    if (status === "SUBSCRIBED" && MEMBER_CONTEXT.isAdmin) {
      loadMissedMessages();
    }
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      toast(friendly(error || new Error("Não foi possível conectar às notificações em tempo real.")), false);
    }
  });
  if (MEMBER_CONTEXT.isAdmin) loadMissedMessages();
}

// Keep the fixed panel outside the transformed mobile drawer to prevent clipping.
document.body.append($("#notifications-panel"));

$("#notifications-toggle").addEventListener("click", () => {
  const panel = $("#notifications-panel");
  panel.hidden = !panel.hidden;
  $("#notifications-toggle").setAttribute("aria-expanded", String(!panel.hidden));
});

document.addEventListener("pointerdown", (event) => {
  const panel = $("#notifications-panel");
  if (
    panel.hidden ||
    panel.contains(event.target) ||
    $("#notifications-toggle").contains(event.target)
  )
    return;
  panel.hidden = true;
  $("#notifications-toggle").setAttribute("aria-expanded", "false");
});

$("#notification-sound-toggle").addEventListener("click", async () => {
  if (NOTIFICATION_SOUND_ENABLED) {
    NOTIFICATION_SOUND_ENABLED = false;
    localStorage.setItem("boss-notification-sound", "false");
    updateNotificationControls();
    return;
  }
  try {
    await enableNotificationSound();
    toast(
      !("Notification" in window)
        ? "Som ativado; este navegador não oferece alertas de desktop."
        : Notification.permission === "denied"
          ? "Som ativado. Alertas do navegador estão bloqueados nas configurações."
          : "Som e alertas ativados.",
    );
  } catch (error) {
    toast(friendly(error), false);
  }
});

$("#notifications-read-all").addEventListener("click", () => {
  NOTIFICATIONS.forEach((notification) => {
    notification.read = true;
  });
  persistNotifications();
  renderNotifications();
});

$("#notifications-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-notification-id]");
  if (!button) return;
  const notification = NOTIFICATIONS.find((item) => item.id === button.dataset.notificationId);
  if (!notification) return;
  notification.read = true;
  persistNotifications();
  renderNotifications();
  $("#notifications-panel").hidden = true;
  $("#notifications-toggle").setAttribute("aria-expanded", "false");
  if (notification.route) location.hash = notification.route;
});

document.addEventListener("pointerdown", () => {
  resumeNotificationAudioFromGesture().catch((error) => toast(friendly(error), false));
});

document.addEventListener("focusout", () => {
  if (!REALTIME_REFRESH_PENDING) return;
  setTimeout(() => {
    if (REALTIME_REFRESH_PENDING && !document.activeElement?.closest("form")) {
      scheduleRealtimeRefresh();
    }
  }, 0);
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && REALTIME_REFRESH_PENDING) scheduleRealtimeRefresh();
});

async function q(builder) {
  const { data, error } = await builder;
  if (error) throw error;
  return data;
}

async function run(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
    await route();
  } catch (e) {
    toast(friendly(e), false);
  }
}

const DELETE_DEPENDENCIES = {
  clients: [
    { table: "contracts", foreignKey: "client_id" },
    { table: "receivables", foreignKey: "client_id" },
    { table: "payments", foreignKey: "client_id" },
    { table: "projects", foreignKey: "client_id" },
    { table: "waitlist", foreignKey: "client_id" },
  ],
  contracts: [
    { table: "contract_files", foreignKey: "contract_id" },
    { table: "receivables", foreignKey: "contract_id" },
  ],
  receivables: [{ table: "payments", foreignKey: "receivable_id" }],
  projects: [{ table: "project_stages", foreignKey: "project_id" }],
  expenses: [{ table: "expense_payments", foreignKey: "expense_id" }],
};

async function cleanupStorageObjects(bucket, paths, warning, cleanupWarnings) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  for (let i = 0; i < uniquePaths.length; i += 100) {
    try {
      const { error } = await sb.storage
        .from(bucket)
        .remove(uniquePaths.slice(i, i + 100));
      if (error) throw error;
    } catch (error) {
      console.error(`Falha ao limpar arquivos do bucket ${bucket}.`, error);
      if (!cleanupWarnings.includes(warning)) cleanupWarnings.push(warning);
    }
  }
}

async function deleteRecordsCascade(
  table,
  ids,
  root = false,
  cleanupWarnings = [],
) {
  const recordIds = [...new Set(ids.filter(Boolean))];
  if (!recordIds.length) return 0;

  const fields = {
    contract_files: "id,storage_path",
    expenses: "id,receipt_path",
    portfolio: "id,image_url",
  }[table] || "id";
  const records = await q(sb.from(table).select(fields).in("id", recordIds));
  const existingIds = records.map((record) => record.id);
  if (root && existingIds.length !== recordIds.length) {
    throw new Error("O registro não existe mais ou você não tem permissão para excluí-lo.");
  }
  if (!existingIds.length) return 0;

  for (const dependency of DELETE_DEPENDENCIES[table] || []) {
    const children = await q(
      sb
        .from(dependency.table)
        .select("id")
        .in(dependency.foreignKey, existingIds),
    );
    await deleteRecordsCascade(
      dependency.table,
      children.map((child) => child.id),
      false,
      cleanupWarnings,
    );
  }

  for (let i = 0; i < existingIds.length; i += 100) {
    const { error } = await sb
      .from(table)
      .delete()
      .in("id", existingIds.slice(i, i + 100));
    if (error) throw error;
  }

  if (table === "contract_files") {
    await cleanupStorageObjects(
      "contract-files",
      records.map((record) => record.storage_path),
      "Alguns anexos foram excluídos do painel, mas não puderam ser removidos do armazenamento.",
      cleanupWarnings,
    );
  } else if (table === "expenses") {
    await cleanupStorageObjects(
      "expense-receipts",
      records.map((record) => record.receipt_path),
      "A despesa foi excluída, mas algum comprovante não pôde ser removido do armazenamento.",
      cleanupWarnings,
    );
  } else if (table === "portfolio") {
    const marker = "/portfolio-images/";
    const paths = records
      .map((record) => {
        if (!record.image_url?.includes(marker)) return null;
        try {
          return decodeURIComponent(
            record.image_url.split(marker)[1].split("?")[0],
          );
        } catch (error) {
          console.error("Falha ao identificar a imagem do portfólio.", error);
          if (
            !cleanupWarnings.includes(
              "O item foi excluído, mas sua imagem não pôde ser identificada para remoção.",
            )
          ) {
            cleanupWarnings.push(
              "O item foi excluído, mas sua imagem não pôde ser identificada para remoção.",
            );
          }
          return null;
        }
      })
      .filter(Boolean);
    await cleanupStorageObjects(
      "portfolio-images",
      paths,
      "O item foi excluído, mas a imagem não pôde ser removida do armazenamento.",
      cleanupWarnings,
    );
  }
  return existingIds.length;
}

async function removeRecord(table, id, msg, okMsg = "Registro excluído.") {
  if (!confirm(msg)) return;
  const cleanupWarnings = [];
  try {
    await deleteRecordsCascade(table, [id], true, cleanupWarnings);
    if (cleanupWarnings.length) {
      toast(`${okMsg} ${cleanupWarnings.join(" ")}`, false);
    } else {
      toast(okMsg);
    }
    await route();
  } catch (error) {
    toast(friendly(error), false);
  }
}

async function toggleArchive(table, id) {
  const row = CACHE[table]().find((x) => x.id === id);
  await run(
    () => saveEntity(table, { archived: !row.archived }, id),
    row.archived ? "Restaurado." : "Arquivado.",
  );
}

async function saveEntity(table, payload, id) {
  const req = id
    ? sb.from(table).update(payload).eq("id", id).select("id").single()
    : sb.from(table).insert(payload).select("id").single();
  const { data, error } = await req;
  if (error) throw error;
  return data;
}

/* Troca a posição de um item com o vizinho (dir = -1 sobe, 1 desce) e renumera a sequência. */
async function swapOrder(table, field, id, dir, filter) {
  let qb = sb
    .from(table)
    .select(`id,${field}`)
    .order(field, { ascending: true });
  if (filter) qb = qb.eq(filter[0], filter[1]);
  const data = await q(qb);
  const i = data.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= data.length) return;
  const arr = [...data];
  const [moved] = arr.splice(i, 1);
  arr.splice(j, 0, moved);
  for (let k = 0; k < arr.length; k++) {
    if (arr[k][field] !== k + 1) {
      const { error } = await sb
        .from(table)
        .update({ [field]: k + 1 })
        .eq("id", arr[k].id);
      if (error) throw error;
    }
  }
}

/* ===================== Carregamento de dados ===================== */
async function loadRefs() {
  const [clients, projects, contracts] = await Promise.all([
    hasModuleAccess("clients")
      ? q(sb.from("clients").select("*").order("name"))
      : [],
    hasModuleAccess("projects")
      ? q(sb.from("projects").select("*").order("created_at", { ascending: false }))
      : [],
    hasModuleAccess("contracts")
      ? q(sb.from("contracts").select("*").order("created_at", { ascending: false }))
      : [],
  ]);
  DB.clients = clients;
  DB.projects = projects;
  DB.contracts = contracts;
}

async function loadFinance() {
  if (!hasModuleAccess("finance")) {
    FIN = {
      receivables: [],
      payments: [],
      expenses: [],
      expensePayments: [],
    };
    return;
  }
  const [rec, pay, exp, expPay] = await Promise.all([
    q(
      sb.from("receivables").select("*").order("due_date", { ascending: true }),
    ),
    q(sb.from("payments").select("*").order("paid_on", { ascending: false })),
    q(sb.from("expenses").select("*").order("spent_on", { ascending: false })),
    q(
      sb
        .from("expense_payments")
        .select("*")
        .order("paid_on", { ascending: false }),
    ),
  ]);
  const paid = {};
  for (const p of pay)
    paid[p.receivable_id] = (paid[p.receivable_id] || 0) + Number(p.amount);
  const today = isoToday();
  for (const r of rec) {
    r.paid = paid[r.id] || 0;
    r.remaining = Math.max(0, Number(r.amount) - r.paid);
    r.status =
      r.remaining < 0.005
        ? "Recebido"
        : r.due_date < today
          ? "Vencido"
          : r.paid > 0
            ? "Parcial"
            : "A receber";
  }
  const expensePaid = {};
  for (const p of expPay)
    expensePaid[p.expense_id] =
      (expensePaid[p.expense_id] || 0) + Number(p.amount);
  for (const e of exp) {
    e.paid = expensePaid[e.id] || 0;
    e.remaining = Math.max(0, Number(e.amount) - e.paid);
    e.status =
      e.remaining < 0.005 ? "Pago" : e.paid > 0 ? "Parcial" : "Pendente";
  }
  FIN = {
    receivables: rec,
    payments: pay,
    expenses: exp,
    expensePayments: expPay,
  };
}

/* Meses (AAAA-MM) desde o início da manutenção até o mês atual, com o dia de vencimento. */
function competencesUntil(startISO) {
  const [Y, M, D] = String(startISO).slice(0, 10).split("-").map(Number);
  const now = new Date();
  const last = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const out = [];
  let y = Y,
    m = M;
  while (true) {
    const key = `${y}-${pad(m)}`;
    if (key > last) break;
    const days = new Date(y, m, 0).getDate();
    out.push({ key, due: `${key}-${pad(Math.min(D, days))}` });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/* Gera as mensalidades que faltam. O banco impede duplicidade (contrato + competência). */
async function ensureMaintenance() {
  const contracts = await q(
    sb
      .from("contracts")
      .select("id,client_id,project_id,maintenance_value,maintenance_start")
      .eq("status", "Ativo")
      .gt("maintenance_value", 0)
      .not("maintenance_start", "is", null),
  );
  const rows = [];
  for (const c of contracts) {
    for (const m of competencesUntil(c.maintenance_start)) {
      rows.push({
        client_id: c.client_id,
        contract_id: c.id,
        project_id: c.project_id,
        description: `Mensalidade de manutenção · ${m.key.split("-").reverse().join("/")}`,
        amount: c.maintenance_value,
        due_date: m.due,
        competence: m.key,
        kind: "Mensalidade",
      });
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb
      .from("receivables")
      .upsert(rows.slice(i, i + 500), {
        onConflict: "contract_id,competence",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }
}

function contractFin(c) {
  const recs = FIN.receivables.filter((r) => r.contract_id === c.id);
  const received = recs
    .filter((r) => r.kind === "Pontual")
    .reduce((t, r) => t + r.paid, 0);
  return {
    received,
    balance: Math.max(0, Number(c.total_value) - received),
    charges: recs,
  };
}

/* ===================== Componentes de interface ===================== */
function badge(s) {
  const cls =
    /Recebido|Pago|Ativo|Concluíd[oa]|Entregue|Publicado|Convertida|Movido/.test(s)
      ? "ok"
      : /Vencido|Cancelado|Arquivada/.test(s)
        ? "bad"
        : /Parcial|Pendente|A receber|Aguardando|Nova|Em /.test(s)
          ? "warn"
          : "";
  return `<span class="badge ${cls}">${esc(s)}</span>`;
}

function kpi(label, value, neg = false) {
  return `<div class="card kpi ${neg ? "neg" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div></div>`;
}

function section(title, body) {
  return `<div class="section"><div class="section-head"><h2>${esc(title)}</h2></div>${body}</div>`;
}

function shell(main, title, actions, body) {
  main.innerHTML = `<div class="page-head"><h1>${esc(title)}</h1><div class="page-actions">${actions || ""}</div></div>${body}`;
}

function notFound(main, what) {
  main.innerHTML = `<div class="notice bad">${esc(what)} não encontrado. Ele pode ter sido removido.</div>`;
}

function table(cols, rows, actionsFn) {
  if (!rows.length)
    return '<div class="empty">Nenhum registro encontrado.</div>';
  return `<div class="table-wrap"><table>
    <thead><tr>${cols.map((c) => `<th>${c.l}</th>`).join("")}<th class="actions-col"></th></tr></thead>
    <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${c.f(r)}</td>`).join("")}<td class="actions-col">${actionsFn ? actionsFn(r) : ""}</td></tr>`).join("")}</tbody>
  </table></div>`;
}

function waLink(num) {
  const d = String(num || "").replace(/\D/g, "");
  if (d.length < 10) return esc(num || "—");
  const full = d.startsWith("55") ? d : "55" + d;
  return `<a href="https://wa.me/${full}" target="_blank" rel="noopener noreferrer">${esc(num)}</a>`;
}

function lineChart(points) {
  const W = 640,
    H = 238,
    left = 64,
    right = 12,
    top = 14,
    bottom = 205,
    max = 10000;
  const x = (i) => left + (i * (W - left - right)) / Math.max(1, points.length - 1);
  const y = (value) => bottom - (Math.min(Math.max(0, value), max) / max) * (bottom - top);
  const grid = Array.from({ length: 10 }, (_, i) => {
    const value = (i + 1) * 1000;
    const yy = y(value);
    return `<line class="grid-line" x1="${left}" y1="${yy}" x2="${W - right}" y2="${yy}"/>
      <text class="axis-label" x="${left - 8}" y="${yy + 4}" text-anchor="end">${value.toLocaleString("pt-BR")}</text>`;
  }).join("");
  const line = (values, cls, label) => {
    const path = values.map((value, i) => `${i ? "L" : "M"}${x(i)},${y(value)}`).join(" ");
    const markers = values.map((value, i) =>
      `<circle class="chart-point ${cls}" cx="${x(i)}" cy="${y(value)}" r="2.5"><title>${esc(label)} · ${esc(points[i].tooltip)}: ${brl(value)}</title></circle>`,
    ).join("");
    return `<path class="chart-line ${cls}" d="${path}"/>${markers}`;
  };
  const received = points.map((point) => point.received);
  const expenses = points.map((point) => point.expenses);
  const dateLabels = Array.from({ length: Math.min(6, points.length) }, (_, tick) => {
    const count = Math.min(6, points.length);
    const i = Math.round((tick * (points.length - 1)) / (count - 1 || 1));
    const anchor = tick === 0 ? "start" : tick === count - 1 ? "end" : "middle";
    return `<text class="axis-label" x="${x(i)}" y="${H - 10}" text-anchor="${anchor}">${fmtDate(points[i].start)}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Receitas e despesas por período; escala de R$ 1.000 a R$ 10.000">${grid}${dateLabels}${line(received, "line-in", "Recebido")}${line(expenses, "line-out", "Despesas")}</svg>
    <div class="legend"><span><span class="sw in"></span>Recebido</span><span><span class="sw out"></span>Despesas</span></div>`;
}

/* ===================== Modal e formulários ===================== */
function openModal(title, html, onMount) {
  const wrap = document.createElement("div");
  wrap.className = "modal-bg";
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-h"><h2 id="modal-title">${esc(title)}</h2><button class="icon" type="button" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b">${html}</div></div>`;
  document.body.append(wrap);
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  const close = () => {
    wrap.remove();
    document.removeEventListener("keydown", onKey);
  };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || e.target.closest("[data-close]")) close();
  });
  if (onMount) onMount(wrap, close);
  const first = wrap.querySelector("input,select,textarea,button");
  if (first) first.focus();
  return close;
}

function fieldInput(f, values) {
  const id = "f-" + f.k;
  let v = values[f.k];
  if (v === undefined || v === null) v = f.def ?? "";
  const req = f.req ? " <em>*</em>" : "";
  if (f.t === "bool") {
    return `<div class="field check ${f.full ? "full" : ""}"><input type="checkbox" id="${id}" name="${f.k}" ${v ? "checked" : ""}><label for="${id}">${esc(f.l)}</label></div>`;
  }
  const label = `<label for="${id}">${esc(f.l)}${req}</label>`;
  if (f.t === "file") {
    const current = values[f.k + "_name"]
      ? `<small class="hint">Atual: ${esc(values[f.k + "_name"])}</small>`
      : "";
    return `<div class="field ${f.full ? "full" : ""}">${label}<input type="file" id="${id}" name="${f.k}" accept="${esc(f.accept || "")}">${current}</div>`;
  }
  let control;
  if (f.t === "textarea") {
    control = `<textarea id="${id}" name="${f.k}" rows="3">${esc(v)}</textarea>`;
  } else if (f.t === "select" || f.t === "ref") {
    const opts =
      f.t === "ref"
        ? DB[f.ref].map((r) => [r.id, r.name || r.title || "—"])
        : (f.opts || []).map((o) => (Array.isArray(o) ? o : [o, o]));
    const head =
      f.t === "ref" || f.empty
        ? `<option value="">${esc(f.empty || "Selecione")}</option>`
        : "";
    control = `<select id="${id}" name="${f.k}">${head}${opts
      .map(
        ([val, lab]) =>
          `<option value="${esc(val)}" ${String(v) === String(val) ? "selected" : ""}>${esc(lab)}</option>`,
      )
      .join("")}</select>`;
  } else if (f.t === "tiles") {
    const opts = f.opts || [];
    const tilesHtml = opts
      .map(
        (opt) => `
      <label class="btn-ghost tile-btn" style="display:flex;width:100%;padding:13px 24px;border-radius:999px;border:1px solid var(--line);color:var(--white);background:transparent;font:inherit;font-weight:600;cursor:pointer;transition:all 0.25s;text-align:center;margin-bottom:10px;${String(v) === opt ? "border-color:var(--blue-2);box-shadow:0 0 0 3px rgba(31,107,255,0.18)" : ""}">
        <input type="radio" name="${f.k}" value="${esc(opt)}" ${String(v) === opt ? "checked" : ""} style="display:none">
        ${esc(opt)}
      </label>`,
      )
      .join("");
    control = `<div style="display:flex;flex-direction:column;gap:10px">${tilesHtml}</div>`;
  } else if (f.t === "money") {
    const shown = typeof v === "number" ? v.toFixed(2).replace(".", ",") : v;
    control = `<input id="${id}" name="${f.k}" inputmode="decimal" placeholder="0,00" value="${esc(shown)}">`;
  } else {
    const type =
      {
        date: "date",
        email: "email",
        tel: "tel",
        number: "number",
        url: "url",
      }[f.t] || "text";
    const shown = f.t === "date" ? String(v || "").slice(0, 10) : v;
    const extra =
      f.t === "number" ? ` min="${f.min}" max="${f.max}" step="1"` : "";
    control = `<input id="${id}" type="${type}" name="${f.k}" value="${esc(shown)}"${extra}>`;
  }
  return `<div class="field ${f.full ? "full" : ""}">${label}${control}${f.hint ? `<small class="hint">${esc(f.hint)}</small>` : ""}</div>`;
}

function readFields(form, fields) {
  const out = {},
    errs = [];
  for (const f of fields) {
    const el = form.elements[f.k];
    if (f.t === "file") {
      out[f.k] = (el.files && el.files[0]) || null;
      continue;
    }
    if (f.t === "bool") {
      out[f.k] = el.checked;
      continue;
    }
    if (f.t === "tiles") {
      const checked = form.querySelector(`input[name="${f.k}"]:checked`);
      const v = checked ? checked.value : "";
      if (f.req && !v) {
        errs.push(`Preencha: ${f.l}.`);
        continue;
      }
      out[f.k] = v || null;
      continue;
    }
    const v = (el.value || "").trim();
    if (f.req && !v) {
      errs.push(`Preencha: ${f.l}.`);
      continue;
    }
    if (!v) {
      out[f.k] = null;
      continue;
    }
    if (f.t === "email" && !EMAIL_RE.test(v)) {
      errs.push(`${f.l}: e-mail inválido.`);
      continue;
    }
    if (f.t === "url" && !/^https:\/\//.test(v)) {
      errs.push(`${f.l}: use um endereço que comece com https://`);
      continue;
    }
    if (f.t === "money") {
      const n = parseMoney(v);
      if (!Number.isFinite(n) || n < 0) {
        errs.push(`${f.l}: valor inválido.`);
        continue;
      }
      out[f.k] = n;
      continue;
    }
    if (f.t === "number") {
      const n = Number(v);
      if (!Number.isInteger(n) || n < f.min || n > f.max) {
        errs.push(`${f.l}: use um número inteiro entre ${f.min} e ${f.max}.`);
        continue;
      }
      out[f.k] = n;
      continue;
    }
    if (f.t === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      errs.push(`${f.l}: data inválida.`);
      continue;
    }
    out[f.k] = v;
  }
  return { out, errs };
}

function formModal(title, fields, values, onSave) {
  const html = `<form class="form" novalidate>${fields.map((f) => fieldInput(f, values || {})).join("")}
    <div class="form-msg" role="alert"></div>
    <div class="form-actions"><button type="button" class="ghost" data-close>Cancelar</button><button type="submit" class="btn-primary">Salvar</button></div></form>`;
  openModal(title, html, (wrap, close) => {
    const form = $("form", wrap),
      msg = $(".form-msg", wrap),
      submit = $("button[type=submit]", wrap);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { out, errs } = readFields(form, fields);
      if (errs.length) {
        msg.textContent = errs.join(" ");
        return;
      }
      submit.disabled = true;
      submit.textContent = "Salvando…";
      try {
        await onSave(out, close);
      } catch (err) {
        msg.textContent = friendly(err);
        submit.disabled = false;
        submit.textContent = "Salvar";
      }
    });
  });
}

/* ===================== Autenticação ===================== */
const SCREENS = {
  login: $("#screen-login"),
  forgot: $("#screen-forgot"),
  reset: $("#screen-reset"),
  app: $("#screen-app"),
};
function showScreen(name) {
  Object.entries(SCREENS).forEach(([k, el]) => {
    el.hidden = k !== name;
  });
}
function authMsg(id, text, ok = false) {
  const el = $("#" + id);
  el.textContent = text;
  el.className = "notice " + (ok ? "ok" : "bad");
  el.hidden = !text;
}

async function enterApp() {
  const {
    data: { session },
  } = await sb.auth.getSession();
  if (!session) {
    showScreen("login");
    return;
  }
  const { data: isAdmin, error: adminError } = await sb.rpc("is_admin");
  if (adminError) {
    showScreen("login");
    authMsg("login-msg", friendly(adminError));
    return;
  }
  if (isAdmin) {
    MEMBER_CONTEXT = { isAdmin: true, profile: null };
  } else {
    const { data: isMember, error: memberError } =
      await sb.rpc("is_active_member");
    if (memberError || !isMember) {
      await sb.auth.signOut();
      showScreen("login");
      authMsg("login-msg", "Esta conta não tem acesso ao painel.");
      return;
    }
    const { data: profile, error: profileError } = await sb
      .from("members")
      .select("user_id,email,name,job_title,permissions")
      .eq("user_id", session.user.id)
      .single();
    if (profileError) {
      showScreen("login");
      authMsg("login-msg", friendly(profileError));
      return;
    }
    MEMBER_CONTEXT = { isAdmin: false, profile };
  }
  if (!isAdmin && !MEMBER_CONTEXT.profile) {
    await sb.auth.signOut();
    showScreen("login");
    authMsg("login-msg", "Esta conta não tem acesso ao painel.");
    return;
  }
  $("#user-email").textContent = session.user.email;
  updateNotificationControls();
  startRealtimeNotifications(session.user.id);
  updateNavigation();
  showScreen("app");
  await route();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  resumeNotificationAudioFromGesture().catch((error) => toast(friendly(error), false));
  const email = $("#login-email").value.trim(),
    pass = $("#login-pass").value;
  if (!EMAIL_RE.test(email) || !pass) {
    authMsg("login-msg", "Informe e-mail e senha.");
    return;
  }
  const btn = $("button", e.target);
  btn.disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email, password: pass });
  btn.disabled = false;
  if (error) {
    authMsg("login-msg", "E-mail ou senha inválidos.");
    return;
  }
  $("#login-pass").value = "";
  await enterApp();
});

$("#show-forgot").addEventListener("click", (e) => {
  e.preventDefault();
  showScreen("forgot");
});
$("#back-login").addEventListener("click", (e) => {
  e.preventDefault();
  showScreen("login");
});

$("#forgot-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#forgot-email").value.trim();
  if (!EMAIL_RE.test(email)) {
    authMsg("forgot-msg", "Informe um e-mail válido.");
    return;
  }
  await sb.auth.resetPasswordForEmail(email, {
    redirectTo: location.origin + "/boss/",
  });
  authMsg(
    "forgot-msg",
    "Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha.",
    true,
  );
});

$("#reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p1 = $("#reset-pass").value,
    p2 = $("#reset-pass2").value;
  if (p1.length < 10) {
    authMsg("reset-msg", "Use pelo menos 10 caracteres.");
    return;
  }
  if (p1 !== p2) {
    authMsg("reset-msg", "As senhas não coincidem.");
    return;
  }
  const { error } = await sb.auth.updateUser({ password: p1 });
  if (error) {
    authMsg("reset-msg", friendly(error));
    return;
  }
  await sb.auth.signOut();
  history.replaceState(null, "", "/boss/");
  showScreen("login");
  authMsg("login-msg", "Senha atualizada. Entre com a nova senha.", true);
});

$("#logout").addEventListener("click", async () => {
  closeMobileSidebar();
  await sb.auth.signOut();
  showScreen("login");
});

/* ===================== Navegação Móvel (Gaveta/Drawer) ===================== */
const SIDEBAR = $("#sidebar");
const SIDEBAR_BACKDROP = $("#sidebar-backdrop");
const MENU_TOGGLE = $("#menu-toggle");
const SIDEBAR_CLOSE = $("#sidebar-close");
const MOBILE_PAGE_TITLE = $("#mobile-page-title");

const PAGE_TITLES = {
  "visao-geral": "Visão geral",
  projetos: "Projetos",
  projeto: "Projeto",
  fila: "Fila de espera",
  clientes: "Clientes",
  cliente: "Cliente",
  contratos: "Contratos",
  contrato: "Contrato",
  financeiro: "Financeiro",
  mensagens: "Mensagens",
  portfolio: "Portfólio",
  configuracoes: "Configurações",
  membros: "Add. Membro",
  membro: "Perfil do membro",
  tarefas: "Minhas tarefas",
};

function openMobileSidebar() {
  if (!SIDEBAR) return;
  SIDEBAR.classList.add("open");
  SIDEBAR_BACKDROP?.classList.add("open");
  MENU_TOGGLE?.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function closeMobileSidebar() {
  if (!SIDEBAR) return;
  SIDEBAR.classList.remove("open");
  SIDEBAR_BACKDROP?.classList.remove("open");
  MENU_TOGGLE?.setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
}

MENU_TOGGLE?.addEventListener("click", () => {
  if (SIDEBAR?.classList.contains("open")) {
    closeMobileSidebar();
  } else {
    openMobileSidebar();
  }
});

SIDEBAR_CLOSE?.addEventListener("click", closeMobileSidebar);
SIDEBAR_BACKDROP?.addEventListener("click", closeMobileSidebar);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && SIDEBAR?.classList.contains("open")) {
    closeMobileSidebar();
  }
});

SIDEBAR?.addEventListener("click", (e) => {
  if (e.target.closest("a")) {
    closeMobileSidebar();
  }
});

/* ===================== Rotas ===================== */
const VIEWS = {
  "visao-geral": viewOverview,
  projetos: viewProjects,
  projeto: viewProject,
  fila: viewWaitlist,
  clientes: viewClients,
  cliente: viewClient,
  contratos: viewContracts,
  contrato: viewContract,
  financeiro: viewFinance,
  mensagens: viewMessages,
  portfolio: viewPortfolio,
  configuracoes: viewSettings,
  membros: viewMembers,
  membro: viewMember,
  tarefas: viewTasks,
};
let ROUTE_TOKEN = 0;

const PAGE_PERMISSIONS = {
  projetos: "projects",
  projeto: "projects",
  fila: "waitlist",
  clientes: "clients",
  cliente: "clients",
  contratos: "contracts",
  contrato: "contracts",
  financeiro: "finance",
  mensagens: "messages",
  portfolio: "portfolio",
};

const WRITE_ACTIONS = {
  projects: ["proj-new", "proj-edit", "proj-arch", "proj-del", "stage-del"],
  waitlist: ["wl-new", "wl-edit", "wl-del", "wl-up", "wl-down", "wl-move"],
  clients: ["cli-new", "cli-edit", "cli-arch", "cli-del"],
  contracts: ["con-new", "con-edit", "con-arch", "con-del", "file-del"],
  finance: [
    "rec-new",
    "rec-edit",
    "rec-del",
    "rec-pay",
    "exp-new",
    "exp-edit",
    "exp-del",
    "file-del",
  ],
  messages: ["msg-del"],
  portfolio: ["pf-new", "pf-edit", "pf-del", "pf-up", "pf-down", "pf-pub"],
};

function hasModuleAccess(module, level = "read") {
  if (MEMBER_CONTEXT.isAdmin) return true;
  const permission = MEMBER_CONTEXT.profile?.permissions?.[module];
  return Boolean(permission && (permission[level] || (level === "read" && permission.write)));
}

function canOpenPage(page) {
  if (MEMBER_CONTEXT.isAdmin) return page !== "tarefas";
  if (page === "tarefas") return true;
  if (page === "membros" || page === "membro" || page === "visao-geral" || page === "configuracoes") {
    return false;
  }
  const module = PAGE_PERMISSIONS[page];
  return Boolean(module && hasModuleAccess(module));
}

function updateNavigation() {
  $$("[data-admin-only]").forEach((el) => {
    el.hidden = !MEMBER_CONTEXT.isAdmin;
  });
  $$("[data-member-only]").forEach((el) => {
    el.hidden = MEMBER_CONTEXT.isAdmin;
  });
  $$("[data-permission]").forEach((el) => {
    el.hidden = !MEMBER_CONTEXT.isAdmin && !hasModuleAccess(el.dataset.permission);
  });
}

function enforceModuleControls(page) {
  const module = PAGE_PERMISSIONS[page];
  if (!module) return;
  if (module === "waitlist" && !hasModuleAccess("projects", "write")) {
    $$('[data-act="wl-move"]', MAIN).forEach((button) => {
      button.hidden = true;
    });
  }
  if (hasModuleAccess(module, "write")) return;
  const actions = WRITE_ACTIONS[module] || [];
  $$("[data-act]", MAIN).forEach((button) => {
    if (actions.includes(button.dataset.act)) button.hidden = true;
  });
  if (module === "projects") {
    $$('[data-submit="stage-add"]', MAIN).forEach((form) => {
      form.hidden = true;
    });
  }
}

async function route() {
  if ($("#screen-app").hidden) return;
  closeMobileSidebar();
  const parts = location.hash
    .replace(/^#\/?/, "")
    .split("/")
    .map(decodeURIComponent);
  let page = VIEWS[parts[0]] ? parts[0] : "visao-geral";
  if (!canOpenPage(page)) {
    page = MEMBER_CONTEXT.isAdmin ? "visao-geral" : "tarefas";
    history.replaceState(null, "", `#/` + page);
  }
  const id = parts[1] || "";
  if (MOBILE_PAGE_TITLE) {
    MOBILE_PAGE_TITLE.textContent = PAGE_TITLES[page] || "Painel";
  }
  $$("[data-nav]").forEach((a) =>
    a.classList.toggle("on", a.dataset.nav === page),
  );
  CHG = {};
  INP = {};
  SUB = {};
  MAIN.innerHTML = '<div class="loading">Carregando…</div>';
  const token = ++ROUTE_TOKEN;
  try {
    await loadRefs();
    if (
      MEMBER_CONTEXT.isAdmin &&
      (page === "visao-geral" ||
        (page === "financeiro" && id === "mensalidades"))
    )
      await ensureMaintenance();
    await loadFinance();
    if (token !== ROUTE_TOKEN) return;
    await VIEWS[page](MAIN, id, parts[2] || "");
    enforceModuleControls(page);
  } catch (e) {
    if (token === ROUTE_TOKEN)
      MAIN.innerHTML = `<div class="notice bad">${esc(friendly(e))}</div>`;
  }
}

/* Delegação de eventos (uma única vez, no painel inteiro) */
MAIN.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const fn = GACT[b.dataset.act];
  if (fn) {
    e.preventDefault();
    fn(b.dataset.id, b);
  }
});
MAIN.addEventListener("change", (e) => {
  const el = e.target.closest("[data-change]");
  if (el && CHG[el.dataset.change]) CHG[el.dataset.change](el.value, el);
});
MAIN.addEventListener("input", (e) => {
  const el = e.target.closest("[data-input]");
  if (el && INP[el.dataset.input]) INP[el.dataset.input](el.value, el);
});
MAIN.addEventListener("submit", (e) => {
  const f = e.target;
  if (f.dataset && f.dataset.submit && SUB[f.dataset.submit]) {
    e.preventDefault();
    SUB[f.dataset.submit](f);
  }
});
window.addEventListener("hashchange", route);

function overviewChartPoints(period, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dailyTotals = new Map();
  FIN.payments.forEach((payment) => {
    const totals = dailyTotals.get(payment.paid_on) || { received: 0, expenses: 0 };
    totals.received += Number(payment.amount);
    dailyTotals.set(payment.paid_on, totals);
  });
  FIN.expensePayments.forEach((payment) => {
    const totals = dailyTotals.get(payment.paid_on) || { received: 0, expenses: 0 };
    totals.expenses += Number(payment.amount);
    dailyTotals.set(payment.paid_on, totals);
  });

  const buckets = new Map();
  for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
    const iso = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    let key = iso;
    if (period === "week") {
      const monday = new Date(date);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      key = `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
    } else if (period === "month") {
      key = iso.slice(0, 7);
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        start: iso,
        end: iso,
        received: 0,
        expenses: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.end = iso;
    const totals = dailyTotals.get(iso);
    if (totals) {
      bucket.received += totals.received;
      bucket.expenses += totals.expenses;
    }
  }

  return [...buckets.values()].map((bucket) => ({
    ...bucket,
    tooltip:
      bucket.start === bucket.end
        ? fmtDate(bucket.start)
        : `${fmtDate(bucket.start)} a ${fmtDate(bucket.end)}`,
  }));
}

/* ===================== Visão geral ===================== */
async function viewOverview(main) {
  const today = isoToday(),
    ym = monthOf(today),
    yr = today.slice(0, 4);
  const payMonth = sum(
    FIN.payments.filter((p) => p.paid_on.startsWith(ym)).map((p) => p.amount),
  );
  const payYear = sum(
    FIN.payments.filter((p) => p.paid_on.startsWith(yr)).map((p) => p.amount),
  );
  const expMonth = sum(
    FIN.expensePayments
      .filter((p) => p.paid_on.startsWith(ym))
      .map((p) => p.amount),
  );
  const expYear = sum(
    FIN.expensePayments
      .filter((p) => p.paid_on.startsWith(yr))
      .map((p) => p.amount),
  );
  const pending = sum(FIN.receivables.map((r) => r.remaining));
  const late = FIN.receivables.filter(
    (r) => r.remaining > 0.005 && r.due_date < today,
  );
  const mrr = sum(
    DB.contracts
      .filter((c) => c.status === "Ativo")
      .map((c) => c.maintenance_value),
  );
  const inProgress = DB.projects.filter(
    (p) => p.status === "Em andamento" && !p.archived,
  ).length;
  const activeClients = DB.clients.filter((c) => !c.archived).length;
  const queue = (
    await q(sb.from("waitlist").select("id").eq("state", "Na fila"))
  ).length;
  const newMsgs = (
    await q(sb.from("messages").select("id").eq("status", "Nova"))
  ).length;
  const acts = await q(
    sb
      .from("activity_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(8),
  );

  const chartPeriod = "week";
  const dues = FIN.receivables.filter((r) => r.remaining > 0.005).slice(0, 6);

  shell(
    main,
    "Visão geral",
    "",
    `
    <div class="card-grid overview-kpis">
      ${kpi("Projetos em andamento", inProgress)}
      ${kpi("Itens na fila de espera", queue)}
      ${kpi("Clientes ativos", activeClients)}
      ${kpi("Solicitações novas", newMsgs)}
      ${kpi("Recebido no mês", brl(payMonth))}
      ${kpi("Recebido no ano", brl(payYear))}
      ${kpi("Valores pendentes", brl(pending))}
      ${kpi("Mensalidades em atraso", late.length)}
      ${kpi("Despesas do mês", brl(expMonth))}
      ${kpi("Saldo do mês", brl(payMonth - expMonth), payMonth - expMonth < 0)}
      ${kpi("Saldo do ano", brl(payYear - expYear), payYear - expYear < 0)}
      ${kpi("Receita mensal recorrente", brl(mrr))}
    </div>
    <div class="two-col">
      <div class="card">
        <div class="chart-head">
          <h2>Receitas e despesas · últimos 6 meses</h2>
          <label class="chart-filter">Exibir por
            <select id="overview-chart-period" aria-label="Agrupar gráfico por período">
              <option value="day">Dia</option>
              <option value="week" selected>Semana</option>
              <option value="month">Mês</option>
            </select>
          </label>
        </div>
        <div id="overview-chart">${lineChart(overviewChartPoints(chartPeriod))}</div>
      </div>
      <div class="card"><h2>Próximos vencimentos</h2>
        ${
          dues.length
            ? `<ul class="feed">${dues
                .map(
                  (r) => `<li><strong>${esc(cname(r.client_id))}</strong>
          <span class="muted small">${esc(r.description)} · vence ${fmtDate(r.due_date)} · saldo ${brl(r.remaining)}</span></li>`,
                )
                .join("")}</ul>`
            : '<p class="muted">Nenhum valor em aberto.</p>'
        }
      </div>
    </div>
    <div class="section card"><h2>Atividade recente</h2>
      ${
        acts.length
          ? `<ul class="feed">${acts.map((a) => `<li><span>${esc(ACTION_LABEL[a.action] || a.action)} · ${esc(TABLE_LABEL[a.table_name] || a.table_name)}${a.label ? " · " + esc(a.label) : ""}</span><time>${fmtDateTime(a.created_at)}</time></li>`).join("")}</ul>`
          : '<p class="muted">Nenhuma atividade registrada ainda.</p>'
      }
    </div>`,
  );
  const chartFilter = $("#overview-chart-period", main);
  chartFilter.addEventListener("change", () => {
    $("#overview-chart", main).innerHTML = lineChart(
      overviewChartPoints(chartFilter.value),
    );
  });
}

/* ===================== Projetos ===================== */
const PROJECT_FIELDS = [
  { k: "name", l: "Nome do projeto", req: 1, full: 1 },
  { k: "client_id", l: "Cliente", t: "ref", ref: "clients", req: 1 },
  {
    k: "service",
    l: "Tipo de serviço",
    t: "select",
    opts: SERVICES,
    empty: "—",
  },
  { k: "agreed_value", l: "Valor acordado (R$)", t: "money" },
  { k: "start_date", l: "Data de entrada", t: "date" },
  { k: "due_date", l: "Prazo previsto", t: "date" },
  {
    k: "status",
    l: "Status",
    t: "select",
    opts: PROJ_STATUS,
    def: "Aguardando início",
    req: 1,
  },
  { k: "progress", l: "Progresso (%)", t: "number", min: 0, max: 100, def: 0 },
  { k: "description", l: "Descrição", t: "textarea", full: 1 },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function projectForm(p) {
  formModal(
    p ? "Editar projeto" : "Novo projeto",
    PROJECT_FIELDS,
    p,
    async (out, close) => {
      if (out.start_date && out.due_date && out.due_date < out.start_date) {
        throw new Error("O prazo não pode ser anterior à data de entrada.");
      }
      const payload = {
        ...out,
        agreed_value: out.agreed_value ?? 0,
        progress: out.progress ?? 0,
      };
      await saveEntity("projects", payload, p && p.id);
      close();
      toast("Projeto salvo.");
      await route();
    },
  );
}

async function viewProjects(main) {
  const st = { q: "", status: "", archived: false };
  shell(
    main,
    "Projetos",
    '<button class="btn-primary" data-act="proj-new">+ Novo projeto</button>',
    `
    <div class="toolbar">
      ${searchInput("proj-q", "Pesquisar por nome, cliente ou serviço", "Pesquisar projetos")}
      <select data-change="proj-status" aria-label="Filtrar por situação"><option value="">Todos os status</option>${PROJ_STATUS.map((s) => `<option>${esc(s)}</option>`).join("")}</select>
      <label class="check"><input type="checkbox" data-change="proj-showarch"> Mostrar arquivados</label>
    </div>
    <div id="list"></div>`,
  );
  const draw = () => {
    const rows = DB.projects.filter(
      (p) =>
        p.archived === st.archived &&
        (!st.status || p.status === st.status) &&
        hit(st.q, [p.name, cname(p.client_id), p.service, p.status]),
    );
    $("#list", main).innerHTML = table(
      [
        {
          l: "Projeto",
          f: (r) => `<a href="#/projeto/${r.id}">${esc(r.name)}</a>`,
        },
        { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
        { l: "Status", f: (r) => badge(r.status) },
        { l: "Prazo", f: (r) => fmtDate(r.due_date) },
        {
          l: "Valor",
          f: (r) => `<span class="money">${brl(r.agreed_value)}</span>`,
        },
      ],
      rows,
      (
        r,
      ) => `<button class="ghost sm" data-act="proj-edit" data-id="${r.id}">Editar</button>
      <button class="ghost sm" data-act="proj-arch" data-id="${r.id}">${r.archived ? "Restaurar" : "Arquivar"}</button>
      <button class="danger sm" data-act="proj-del" data-id="${r.id}">Excluir</button>`,
    );
  };
  INP["proj-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["proj-status"] = (v) => {
    st.status = v;
    draw();
  };
  CHG["proj-showarch"] = (v, el) => {
    st.archived = el.checked;
    draw();
  };
  draw();
}

async function viewProject(main, id) {
  const p = DB.projects.find((x) => x.id === id);
  if (!p) return notFound(main, "Projeto");
  const [stages, hist] = await Promise.all([
    q(
      sb
        .from("project_stages")
        .select("*")
        .eq("project_id", id)
        .order("position"),
    ),
    q(
      sb
        .from("activity_log")
        .select("*")
        .eq("table_name", "projects")
        .eq("record_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ),
  ]);
  const done = stages.filter((s) => s.done).length;
  const recs = FIN.receivables.filter((r) => r.project_id === id);

  CHG["stage-toggle"] = async (_v, el) => {
    await run(async () => {
      const { error } = await sb
        .from("project_stages")
        .update({ done: el.checked })
        .eq("id", el.dataset.id);
      if (error) throw error;
    });
  };
  SUB["stage-add"] = async (form) => {
    const title = form.elements.title.value.trim();
    if (!title) {
      toast("Informe o nome da etapa.", false);
      return;
    }
    await run(async () => {
      const { error } = await sb
        .from("project_stages")
        .insert({ project_id: id, title, position: stages.length + 1 });
      if (error) throw error;
    }, "Etapa adicionada.");
  };

  shell(
    main,
    p.name,
    `
      <button class="ghost" data-act="proj-edit" data-id="${id}">Editar</button>
      <a class="ghost btn sm" href="#/projetos">Voltar</a>`,
    `
    <div class="two-col">
      <div class="card">
        <h2>Dados do projeto</h2>
        <dl class="dl">
          <dt>Cliente</dt><dd>${esc(cname(p.client_id))}</dd>
          <dt>Serviço</dt><dd>${esc(p.service || "—")}</dd>
          <dt>Situação</dt><dd>${badge(p.status)}</dd>
          <dt>Entrada</dt><dd>${fmtDate(p.start_date)}</dd>
          <dt>Prazo previsto</dt><dd>${fmtDate(p.due_date)}</dd>
          <dt>Valor acordado</dt><dd class="money">${brl(p.agreed_value)}</dd>
        </dl>
        ${p.description ? `<h3 style="margin-top:16px">Descrição</h3><div class="detail-text">${esc(p.description)}</div>` : ""}
        ${p.notes ? `<h3>Observações</h3><div class="detail-text">${esc(p.notes)}</div>` : ""}
      </div>
      <div class="card">
        <h2>Progresso</h2>
        <div class="progress" role="progressbar" aria-valuenow="${p.progress}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p.progress}%"></span></div>
        <p class="muted small" style="margin-top:8px">${p.progress}% · ${done} de ${stages.length} etapas concluídas</p>
        <h2 style="margin-top:18px">Etapas</h2>
        ${
          stages.length
            ? stages
                .map(
                  (s) => `<div class="stage ${s.done ? "done" : ""}">
            <label class="check"><input type="checkbox" data-change="stage-toggle" data-id="${s.id}" ${s.done ? "checked" : ""}> <span>${esc(s.title)}</span></label>
            <button class="danger sm" data-act="stage-del" data-id="${s.id}">Remover</button></div>`,
                )
                .join("")
            : '<p class="muted">Nenhuma etapa cadastrada.</p>'
        }
        <form class="stage-add" data-submit="stage-add" novalidate>
          <input name="title" maxlength="160" placeholder="Nova etapa" aria-label="Nome da nova etapa">
          <button class="ghost" type="submit">Adicionar</button>
        </form>
      </div>
    </div>
    ${section(
      "Cobranças deste projeto",
      recs.length
        ? table(
            [
              { l: "Vencimento", f: (r) => fmtDate(r.due_date) },
              { l: "Descrição", f: (r) => esc(r.description) },
              {
                l: "Valor",
                f: (r) => `<span class="money">${brl(r.amount)}</span>`,
              },
              {
                l: "Saldo",
                f: (r) => `<span class="money">${brl(r.remaining)}</span>`,
              },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            recs,
          )
        : '<div class="empty">Nenhuma cobrança vinculada a este projeto.</div>',
    )}
    ${section("Histórico de alterações", hist.length ? `<ul class="feed">${hist.map((a) => `<li><span>${esc(ACTION_LABEL[a.action] || a.action)}${a.label ? " · " + esc(a.label) : ""}</span><time>${fmtDateTime(a.created_at)}</time></li>`).join("")}</ul>` : '<p class="muted">Sem alterações registradas.</p>')}`,
  );
}

/* ===================== Fila de espera ===================== */
const WAIT_FIELDS = [
  { k: "client_id", l: "Cliente", t: "ref", ref: "clients", req: 1, full: 1 },
  {
    k: "service",
    l: "Serviço desejado",
    t: "select",
    opts: SERVICES,
    empty: "—",
  },
  { k: "estimated_value", l: "Valor estimado (R$)", t: "money" },
  { k: "entry_date", l: "Data de entrada", t: "date", req: 1, def: isoToday() },
  { k: "expected_start", l: "Previsão de início", t: "date" },
  { k: "description", l: "Descrição", t: "textarea", full: 1 },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function waitForm(item) {
  formModal(
    item ? "Editar item da fila" : "Novo item na fila",
    WAIT_FIELDS,
    item,
    async (out, close) => {
      const payload = { ...out };
      if (!item) {
        const { data, error } = await sb
          .from("waitlist")
          .select("priority")
          .order("priority", { ascending: false })
          .limit(1);
        if (error) throw error;
        payload.priority = ((data && data[0] && data[0].priority) || 0) + 1;
      }
      await saveEntity("waitlist", payload, item && item.id);
      close();
      toast("Item da fila salvo.");
      await route();
    },
  );
}

async function viewWaitlist(main) {
  const st = { q: "", state: "Na fila" };
  const items = await q(
    sb.from("waitlist").select("*").order("priority", { ascending: true }),
  );
  shell(
    main,
    "Fila de espera",
    '<button class="btn-primary" data-act="wl-new">+ Novo item</button>',
    `
    <p class="muted">Ordem de atendimento. Use as setas para reorganizar os itens que estão na fila.</p>
    <div class="toolbar">
      ${searchInput("wl-q", "Pesquisar por cliente ou serviço", "Pesquisar na fila")}
      <select data-change="wl-state" aria-label="Filtrar por estado">
        <option value="Na fila">Na fila</option><option value="">Todos</option><option value="Movido para projeto">Movidos para projeto</option>
      </select>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = items.filter(
      (w) =>
        (!st.state || w.state === st.state) &&
        hit(st.q, [cname(w.client_id), w.service, w.description]),
    );
    const queueNumber = new Map(
      items.filter((w) => w.state === "Na fila").map((w, i) => [w.id, i + 1]),
    );
    $("#list", main).innerHTML = table(
      [
        {
          l: "Ordem",
          f: (r) =>
            r.state === "Na fila"
              ? `<strong>${queueNumber.get(r.id)}º</strong>`
              : "—",
        },
        { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
        { l: "Serviço", f: (r) => esc(r.service || "—") },
        {
          l: "Valor estimado",
          f: (r) =>
            `<span class="money">${r.estimated_value != null ? brl(r.estimated_value) : "—"}</span>`,
        },
        { l: "Entrada", f: (r) => fmtDate(r.entry_date) },
        { l: "Previsão", f: (r) => fmtDate(r.expected_start) },
        { l: "Estado", f: (r) => badge(r.state) },
      ],
      rows,
      (r) =>
        r.state === "Na fila"
          ? `<button class="ghost sm" data-act="wl-up" data-id="${r.id}" aria-label="Subir na fila">↑</button>
         <button class="ghost sm" data-act="wl-down" data-id="${r.id}" aria-label="Descer na fila">↓</button>
         <button class="ghost sm" data-act="wl-edit" data-id="${r.id}">Editar</button>
         <button class="btn-primary sm" data-act="wl-move" data-id="${r.id}">Mover para projeto</button>
         <button class="danger sm" data-act="wl-del" data-id="${r.id}">Excluir</button>`
          : `<span class="muted small">Projeto criado</span>`,
    );
  };
  INP["wl-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["wl-state"] = (v) => {
    st.state = v;
    draw();
  };
  draw();
}

/* ===================== Clientes ===================== */
const CLIENT_FIELDS = [
  { k: "name", l: "Responsável", req: 1 },
  { k: "company", l: "Empresa" },
  { k: "email", l: "E-mail", t: "email" },
  { k: "phone", l: "Telefone" },
  { k: "whatsapp", l: "WhatsApp" },
  { k: "address", l: "Endereço (opcional)", full: 1 },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function clientForm(c) {
  formModal(
    c ? "Editar cliente" : "Novo cliente",
    CLIENT_FIELDS,
    c,
    async (out, close) => {
      if (
        out.email &&
        DB.clients.some(
          (x) =>
            x.id !== (c && c.id) &&
            (x.email || "").toLowerCase() === out.email.toLowerCase(),
        )
      ) {
        throw new Error("Já existe um cliente com este e-mail.");
      }
      await saveEntity("clients", out, c && c.id);
      close();
      toast("Cliente salvo.");
      await route();
    },
  );
}

async function viewClients(main) {
  const st = { q: "", archived: false };
  shell(
    main,
    "Clientes",
    '<button class="btn-primary" data-act="cli-new">+ Novo cliente</button>',
    `
    <div class="toolbar">
      ${searchInput("cli-q", "Pesquisar por nome, empresa, e-mail ou telefone", "Pesquisar clientes")}
      <label class="check"><input type="checkbox" data-change="cli-showarch"> Mostrar arquivados</label>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = DB.clients.filter(
      (c) =>
        c.archived === st.archived &&
        hit(st.q, [c.name, c.company, c.email, c.phone, c.whatsapp]),
    );
    $("#list", main).innerHTML = table(
      [
        {
          l: "Responsável",
          f: (r) => `<a href="#/cliente/${r.id}">${esc(r.name)}</a>`,
        },
        { l: "Empresa", f: (r) => esc(r.company || "—") },
        { l: "E-mail", f: (r) => esc(r.email || "—") },
        { l: "Telefone", f: (r) => esc(r.phone || r.whatsapp || "—") },
        { l: "Cadastro", f: (r) => fmtDate(r.created_at) },
      ],
      rows,
      (
        r,
      ) => `<button class="ghost sm" data-act="cli-edit" data-id="${r.id}">Editar</button>
      <button class="ghost sm" data-act="cli-arch" data-id="${r.id}">${r.archived ? "Restaurar" : "Arquivar"}</button>
      <button class="danger sm" data-act="cli-del" data-id="${r.id}">Excluir</button>`,
    );
  };
  INP["cli-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["cli-showarch"] = (v, el) => {
    st.archived = el.checked;
    draw();
  };
  draw();
}

async function viewClient(main, id) {
  const c = DB.clients.find((x) => x.id === id);
  if (!c) return notFound(main, "Cliente");
  const [msgs, wl, hist] = await Promise.all([
    q(
      sb
        .from("messages")
        .select("id,type,status,created_at")
        .eq("converted_client_id", id)
        .order("created_at", { ascending: false }),
    ),
    q(sb.from("waitlist").select("*").eq("client_id", id).order("priority")),
    q(
      sb
        .from("activity_log")
        .select("*")
        .eq("table_name", "clients")
        .eq("record_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ),
  ]);
  const projects = DB.projects.filter((p) => p.client_id === id);
  const contracts = DB.contracts.filter((x) => x.client_id === id);
  const charges = FIN.receivables.filter((r) => r.client_id === id);

  shell(
    main,
    c.name,
    `
      <button class="ghost" data-act="cli-edit" data-id="${id}">Editar</button>
      <a class="ghost btn sm" href="#/clientes">Voltar</a>`,
    `
    <div class="two-col">
      <div class="card">
        <h2>Dados</h2>
        <dl class="dl">
          <dt>Empresa</dt><dd>${esc(c.company || "—")}</dd>
          <dt>E-mail</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "—"}</dd>
          <dt>Telefone</dt><dd>${esc(c.phone || "—")}</dd>
          <dt>WhatsApp</dt><dd>${waLink(c.whatsapp)}</dd>
          <dt>Endereço</dt><dd>${esc(c.address || "—")}</dd>
          <dt>Cadastro</dt><dd>${fmtDate(c.created_at)}</dd>
        </dl>
        ${c.notes ? `<h3 style="margin-top:16px">Observações</h3><div class="detail-text">${esc(c.notes)}</div>` : ""}
      </div>
      <div class="card">
        <h2>Resumo</h2>
        <dl class="dl">
          <dt>Projetos</dt><dd>${projects.length}</dd>
          <dt>Contratos</dt><dd>${contracts.length}</dd>
          <dt>Em aberto</dt><dd class="money">${brl(sum(charges.map((r) => r.remaining)))}</dd>
          <dt>Recebido</dt><dd class="money">${brl(sum(charges.map((r) => r.paid)))}</dd>
          <dt>Fila de espera</dt><dd>${wl.filter((w) => w.state === "Na fila").length}</dd>
        </dl>
      </div>
    </div>
    ${section(
      "Projetos",
      projects.length
        ? table(
            [
              {
                l: "Projeto",
                f: (r) => `<a href="#/projeto/${r.id}">${esc(r.name)}</a>`,
              },
              { l: "Status", f: (r) => badge(r.status) },
              { l: "Prazo", f: (r) => fmtDate(r.due_date) },
            ],
            projects,
          )
        : '<div class="empty">Nenhum projeto.</div>',
    )}
    ${section(
      "Contratos",
      contracts.length
        ? table(
            [
              {
                l: "Contrato",
                f: (r) => `<a href="#/contrato/${r.id}">${esc(r.title)}</a>`,
              },
              {
                l: "Valor total",
                f: (r) => `<span class="money">${brl(r.total_value)}</span>`,
              },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            contracts,
          )
        : '<div class="empty">Nenhum contrato.</div>',
    )}
    ${section(
      "Cobranças e pagamentos",
      charges.length
        ? table(
            [
              { l: "Vencimento", f: (r) => fmtDate(r.due_date) },
              { l: "Descrição", f: (r) => esc(r.description) },
              {
                l: "Valor",
                f: (r) => `<span class="money">${brl(r.amount)}</span>`,
              },
              {
                l: "Saldo",
                f: (r) => `<span class="money">${brl(r.remaining)}</span>`,
              },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            charges,
          )
        : '<div class="empty">Nenhuma cobrança.</div>',
    )}
    ${section(
      "Solicitações que originaram este cliente",
      msgs.length
        ? table(
            [
              { l: "Recebida em", f: (r) => fmtDateTime(r.created_at) },
              { l: "Serviço", f: (r) => esc(r.type) },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            msgs,
          )
        : '<div class="empty">Nenhuma solicitação vinculada.</div>',
    )}
    ${section(
      "Fila de espera",
      wl.length
        ? table(
            [
              { l: "Serviço", f: (r) => esc(r.service || "—") },
              { l: "Entrada", f: (r) => fmtDate(r.entry_date) },
              { l: "Estado", f: (r) => badge(r.state) },
            ],
            wl,
          )
        : '<div class="empty">Nenhum item na fila.</div>',
    )}
    ${section("Histórico de relacionamento", hist.length ? `<ul class="feed">${hist.map((a) => `<li><span>${esc(ACTION_LABEL[a.action] || a.action)}${a.label ? " · " + esc(a.label) : ""}</span><time>${fmtDateTime(a.created_at)}</time></li>`).join("")}</ul>` : '<p class="muted">Sem registros.</p>')}`,
  );
}

/* ===================== Contratos ===================== */
const CONTRACT_FIELDS = [
  { k: "title", l: "Título do contrato", req: 1, full: 1 },
  { k: "client_id", l: "Cliente", t: "ref", ref: "clients", req: 1 },
  { k: "project_id", l: "Projeto relacionado", t: "ref", ref: "projects" },
  {
    k: "service",
    l: "Tipo de serviço",
    t: "select",
    opts: SERVICES,
    empty: "—",
  },
  { k: "total_value", l: "Valor total (R$)", t: "money", req: 1 },
  { k: "start_date", l: "Data de início", t: "date", req: 1 },
  { k: "end_date", l: "Término (opcional)", t: "date" },
  {
    k: "billing_period",
    l: "Periodicidade de cobrança",
    t: "select",
    opts: BILLING,
    def: "Único",
  },
  { k: "maintenance_value", l: "Manutenção mensal (R$)", t: "money" },
  {
    k: "maintenance_start",
    l: "Início da manutenção",
    t: "date",
    hint: "A mensalidade só começa nesta data.",
  },
  {
    k: "status",
    l: "Situação",
    t: "select",
    opts: CONTRACT_STATUS,
    def: "Em elaboração",
    req: 1,
  },
  { k: "conditions", l: "Condições", t: "textarea", full: 1 },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function contractForm(c) {
  formModal(
    c ? "Editar contrato" : "Novo contrato",
    CONTRACT_FIELDS,
    c,
    async (out, close) => {
      const payload = {
        ...out,
        total_value: out.total_value ?? 0,
        maintenance_value: out.maintenance_value ?? 0,
      };
      if (payload.end_date && payload.end_date < payload.start_date)
        throw new Error("O término não pode ser anterior ao início.");
      if (payload.maintenance_value > 0 && !payload.maintenance_start)
        throw new Error("Informe o início da manutenção mensal.");
      await saveEntity("contracts", payload, c && c.id);
      close();
      toast("Contrato salvo.");
      await route();
    },
  );
}

async function viewContracts(main) {
  const st = { q: "", status: "", archived: false };
  shell(
    main,
    "Contratos",
    '<button class="btn-primary" data-act="con-new">+ Novo contrato</button>',
    `
    <div class="toolbar">
      ${searchInput("con-q", "Pesquisar por título ou cliente", "Pesquisar contratos")}
      <select data-change="con-status" aria-label="Filtrar por situação"><option value="">Todas as situações</option>${CONTRACT_STATUS.map((s) => `<option>${esc(s)}</option>`).join("")}</select>
      <label class="check"><input type="checkbox" data-change="con-showarch"> Mostrar arquivados</label>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = DB.contracts.filter(
      (c) =>
        c.archived === st.archived &&
        (!st.status || c.status === st.status) &&
        hit(st.q, [c.title, cname(c.client_id), c.service]),
    );
    $("#list", main).innerHTML = table(
      [
        {
          l: "Contrato",
          f: (r) => `<a href="#/contrato/${r.id}">${esc(r.title)}</a>`,
        },
        { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
        {
          l: "Valor total",
          f: (r) => `<span class="money">${brl(r.total_value)}</span>`,
        },
        {
          l: "Recebido",
          f: (r) =>
            `<span class="money">${brl(contractFin(r).received)}</span>`,
        },
        {
          l: "Saldo",
          f: (r) => `<span class="money">${brl(contractFin(r).balance)}</span>`,
        },
        { l: "Situação", f: (r) => badge(r.status) },
      ],
      rows,
      (
        r,
      ) => `<button class="ghost sm" data-act="con-edit" data-id="${r.id}">Editar</button>
      <button class="ghost sm" data-act="con-arch" data-id="${r.id}">${r.archived ? "Restaurar" : "Arquivar"}</button>
      <button class="danger sm" data-act="con-del" data-id="${r.id}">Excluir</button>`,
    );
  };
  INP["con-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["con-status"] = (v) => {
    st.status = v;
    draw();
  };
  CHG["con-showarch"] = (v, el) => {
    st.archived = el.checked;
    draw();
  };
  draw();
}

async function viewContract(main, id) {
  const c = DB.contracts.find((x) => x.id === id);
  if (!c) return notFound(main, "Contrato");
  const fin = contractFin(c);
  const [files, hist] = await Promise.all([
    q(
      sb
        .from("contract_files")
        .select("*")
        .eq("contract_id", id)
        .order("created_at", { ascending: false }),
    ),
    q(
      sb
        .from("activity_log")
        .select("*")
        .eq("table_name", "contracts")
        .eq("record_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ),
  ]);

  CHG["con-upload"] = async (_v, el) => {
    const file = el.files && el.files[0];
    el.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast("O arquivo passa de 20 MB.", false);
      return;
    }
    const path = `${id}/${Date.now()}-${safeName(file.name)}`;
    try {
      const { error: e1 } = await sb.storage
        .from("contract-files")
        .upload(path, file);
      if (e1) throw e1;
      const { error: e2 } = await sb
        .from("contract_files")
        .insert({
          contract_id: id,
          file_name: file.name,
          storage_path: path,
          size_bytes: file.size,
        });
      if (e2) {
        await sb.storage.from("contract-files").remove([path]);
        throw e2;
      }
      toast("Anexo enviado.");
      await route();
    } catch (err) {
      toast(friendly(err), false);
    }
  };

  shell(
    main,
    c.title,
    `
      <button class="ghost" data-act="con-edit" data-id="${id}">Editar</button>
      <a class="ghost btn sm" href="#/contratos">Voltar</a>`,
    `
    <div class="card-grid">
      ${kpi("Valor total", brl(c.total_value))}
      ${kpi("Recebido (pontual)", brl(fin.received))}
      ${kpi("Saldo pendente", brl(fin.balance), fin.balance > 0)}
      ${kpi("Manutenção mensal", brl(c.maintenance_value))}
    </div>
    <div class="two-col">
      <div class="card">
        <h2>Dados do contrato</h2>
        <dl class="dl">
          <dt>Cliente</dt><dd><a href="#/cliente/${c.client_id}">${esc(cname(c.client_id))}</a></dd>
          <dt>Projeto</dt><dd>${c.project_id ? `<a href="#/projeto/${c.project_id}">${esc((DB.projects.find((p) => p.id === c.project_id) || {}).name || "—")}</a>` : "—"}</dd>
          <dt>Serviço</dt><dd>${esc(c.service || "—")}</dd>
          <dt>Situação</dt><dd>${badge(c.status)}</dd>
          <dt>Início</dt><dd>${fmtDate(c.start_date)}</dd>
          <dt>Término</dt><dd>${fmtDate(c.end_date)}</dd>
          <dt>Periodicidade</dt><dd>${esc(c.billing_period)}</dd>
          <dt>Início da manutenção</dt><dd>${fmtDate(c.maintenance_start)}</dd>
        </dl>
        ${c.conditions ? `<h3 style="margin-top:16px">Condições</h3><div class="detail-text">${esc(c.conditions)}</div>` : ""}
        ${c.notes ? `<h3>Observações</h3><div class="detail-text">${esc(c.notes)}</div>` : ""}
      </div>
      <div class="card">
        <h2>Anexos</h2>
        <div class="field"><label for="con-file">Enviar documento (até 20 MB)</label>
          <input type="file" id="con-file" data-change="con-upload" data-id="${id}" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"></div>
        ${
          files.length
            ? `<ul class="feed">${files
                .map(
                  (f) => `<li>
            <span>${esc(f.file_name)}</span>
            <span class="row-actions" style="margin:0">
              <button class="ghost sm" data-act="file-open" data-bucket="contract-files" data-path="${esc(f.storage_path)}">Abrir</button>
              <button class="danger sm" data-act="file-del" data-id="${f.id}" data-bucket="contract-files" data-path="${esc(f.storage_path)}" data-table="contract_files">Remover</button>
            </span></li>`,
                )
                .join("")}</ul>`
            : '<p class="muted">Nenhum anexo enviado.</p>'
        }
      </div>
    </div>
    ${section(
      "Cobranças deste contrato",
      fin.charges.length
        ? table(
            [
              { l: "Vencimento", f: (r) => fmtDate(r.due_date) },
              {
                l: "Descrição",
                f: (r) =>
                  esc(r.description) +
                  (r.kind === "Mensalidade"
                    ? ' <span class="badge info">mensalidade</span>'
                    : ""),
              },
              {
                l: "Valor",
                f: (r) => `<span class="money">${brl(r.amount)}</span>`,
              },
              {
                l: "Recebido",
                f: (r) => `<span class="money">${brl(r.paid)}</span>`,
              },
              {
                l: "Saldo",
                f: (r) => `<span class="money">${brl(r.remaining)}</span>`,
              },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            fin.charges,
            (r) =>
              r.remaining > 0.005
                ? `<button class="btn-primary sm" data-act="rec-pay" data-id="${r.id}">Registrar pagamento</button>`
                : "",
          )
        : '<div class="empty">Nenhuma cobrança vinculada. Crie cobranças pelo módulo Financeiro.</div>',
    )}
    ${section("Histórico de alterações", hist.length ? `<ul class="feed">${hist.map((a) => `<li><span>${esc(ACTION_LABEL[a.action] || a.action)}${a.label ? " · " + esc(a.label) : ""}</span><time>${fmtDateTime(a.created_at)}</time></li>`).join("")}</ul>` : '<p class="muted">Sem alterações registradas.</p>')}`,
  );
}

/* ===================== Financeiro ===================== */
const RECEIVABLE_FIELDS = [
  { k: "client_id", l: "Cliente", t: "ref", ref: "clients", req: 1 },
  { k: "contract_id", l: "Contrato (opcional)", t: "ref", ref: "contracts" },
  { k: "project_id", l: "Projeto (opcional)", t: "ref", ref: "projects" },
  { k: "description", l: "Descrição", req: 1, full: 1 },
  { k: "amount", l: "Valor (R$)", t: "money", req: 1 },
  { k: "due_date", l: "Vencimento", t: "date", req: 1 },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function receivableForm(r) {
  formModal(
    r ? "Editar cobrança" : "Nova cobrança",
    RECEIVABLE_FIELDS,
    r,
    async (out, close) => {
      if (r && out.amount < r.paid - 0.005)
        throw new Error(
          `O valor não pode ser menor que o já recebido (${brl(r.paid)}).`,
        );
      const payload = { ...out };
      if (!r) payload.kind = "Pontual";
      await saveEntity("receivables", payload, r && r.id);
      close();
      toast("Cobrança salva.");
      await route();
    },
  );
}

function paymentForm(r) {
  formModal(
    "Registrar pagamento",
    [
      {
        k: "amount",
        l: `Valor recebido · saldo ${brl(r.remaining)}`,
        t: "money",
        req: 1,
      },
      {
        k: "paid_on",
        l: "Data do recebimento",
        t: "date",
        req: 1,
        def: isoToday(),
      },
      {
        k: "method",
        l: "Forma de pagamento",
        t: "select",
        opts: PAY,
        req: 1,
        def: "Pix",
      },
      { k: "notes", l: "Observações", t: "textarea", full: 1 },
    ],
    { amount: r.remaining.toFixed(2).replace(".", ",") },
    async (out, close) => {
      if (out.amount > r.remaining + 0.005)
        throw new Error(`O valor excede o saldo de ${brl(r.remaining)}.`);
      await saveEntity(
        "payments",
        {
          receivable_id: r.id,
          client_id: r.client_id,
          amount: out.amount,
          paid_on: out.paid_on,
          method: out.method,
          notes: out.notes,
        },
        null,
      );
      close();
      toast("Pagamento registrado.");
      await route();
    },
  );
}

const EXPENSE_FIELDS = [
  { k: "description", l: "Descrição", req: 1, full: 1 },
  {
    k: "category",
    l: "Categoria",
    t: "select",
    opts: EXP_CAT,
    def: "Outros",
    req: 1,
  },
  { k: "amount", l: "Valor (R$)", t: "money", req: 1 },
  { k: "spent_on", l: "Data", t: "date", req: 1, def: isoToday() },
  {
    k: "recurrence",
    l: "Recorrência",
    t: "select",
    opts: RECURR,
    def: "Nenhuma",
  },
  {
    k: "receipt",
    l: "Comprovante (PDF ou imagem)",
    t: "file",
    accept: ".pdf,.jpg,.jpeg,.png,.webp",
    full: 1,
  },
  { k: "notes", l: "Observações", t: "textarea", full: 1 },
];

function expenseForm(e) {
  const values = e
    ? {
        ...e,
        receipt_name: e.receipt_path ? e.receipt_path.split("/").pop() : "",
      }
    : {};
  formModal(
    e ? "Editar despesa" : "Nova despesa",
    EXPENSE_FIELDS,
    values,
    async (out, close) => {
      const file = out.receipt;
      delete out.receipt;
      if (e && out.amount < e.paid - 0.005)
        throw new Error(
          `O valor não pode ser menor que o já pago (${brl(e.paid)}).`,
        );
      const saved = await saveEntity("expenses", out, e && e.id);
      if (file) {
        const path = `${saved.id}/${Date.now()}-${safeName(file.name)}`;
        const { error: e1 } = await sb.storage
          .from("expense-receipts")
          .upload(path, file);
        if (e1) throw e1;
        const { error: e2 } = await sb
          .from("expenses")
          .update({ receipt_path: path })
          .eq("id", saved.id);
        if (e2) throw e2;
      }
      close();
      toast("Despesa salva.");
      await route();
    },
  );
}

function expensePaymentForm(expense) {
  formModal(
    "Registrar pagamento",
    [
      {
        k: "amount",
        l: `Valor pago · saldo ${brl(expense.remaining)}`,
        t: "money",
        req: 1,
      },
      {
        k: "paid_on",
        l: "Data do pagamento",
        t: "date",
        req: 1,
        def: isoToday(),
      },
      {
        k: "method",
        l: "Forma de pagamento",
        t: "select",
        opts: PAY,
        req: 1,
        def: "Pix",
      },
      { k: "notes", l: "Observações", t: "textarea", full: 1 },
    ],
    { amount: expense.remaining.toFixed(2).replace(".", ",") },
    async (out, close) => {
      if (out.amount > expense.remaining + 0.005)
        throw new Error(`O valor excede o saldo de ${brl(expense.remaining)}.`);
      await saveEntity(
        "expense_payments",
        {
          expense_id: expense.id,
          amount: out.amount,
          paid_on: out.paid_on,
          method: out.method,
          notes: out.notes,
        },
        null,
      );
      close();
      toast("Pagamento da despesa registrado.");
      await route();
    },
  );
}

function reportData(de, ate, cli, proj) {
  const inR = (d) => d && d >= de && d <= ate;
  const byId = Object.fromEntries(FIN.receivables.map((r) => [r.id, r]));
  const okR = (r) =>
    (!cli || r.client_id === cli) && (!proj || r.project_id === proj);
  const recs = FIN.receivables.filter((r) => inR(r.due_date) && okR(r));
  const pays = FIN.payments.filter(
    (p) =>
      inR(p.paid_on) && byId[p.receivable_id] && okR(byId[p.receivable_id]),
  );
  const exps = FIN.expensePayments.filter((p) => inR(p.paid_on));
  const recebido = sum(pays.map((p) => p.amount));
  const despesas = sum(exps.map((e) => e.amount));
  return {
    recs,
    pays,
    exps,
    byId,
    byExpense: Object.fromEntries(FIN.expenses.map((e) => [e.id, e])),
    contratado: sum(recs.map((r) => r.amount)),
    recebido,
    pendente: sum(recs.map((r) => r.remaining)),
    despesas,
    resultado: recebido - despesas,
  };
}

function buildCSV(d) {
  const rows = [
    ...d.recs.map((r) => [
      "Cobrança",
      fmtDate(r.due_date),
      cname(r.client_id),
      r.description,
      numCSV(r.amount),
      numCSV(r.paid),
      numCSV(r.remaining),
      r.status,
      "",
    ]),
    ...d.pays.map((p) => [
      "Pagamento",
      fmtDate(p.paid_on),
      cname(p.client_id),
      (d.byId[p.receivable_id] || {}).description || "",
      numCSV(p.amount),
      "",
      "",
      "",
      p.method,
    ]),
    ...d.exps.map((p) => {
      const e = d.byExpense[p.expense_id] || {};
      return [
        "Despesa",
        fmtDate(p.paid_on),
        e.category,
        e.description,
        numCSV(p.amount),
        "",
        "",
        "",
        p.method || "",
      ];
    }),
  ];
  const head = [
    "Tipo",
    "Data",
    "Cliente / Categoria",
    "Descrição",
    "Valor",
    "Recebido",
    "Saldo",
    "Situação",
    "Forma",
  ];
  const line = (cols) =>
    cols.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";");
  return "\ufeff" + [line(head), ...rows.map(line)].join("\r\n");
}

function downloadCSV(name, text) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function financeTabs(tab) {
  const tabs = [
    ["recebimentos", "Recebimentos"],
    ["despesas", "Despesas"],
    ["mensalidades", "Mensalidades"],
    ["relatorios", "Relatórios"],
  ];
  return `<div class="tabs">${tabs.map(([k, l]) => `<a href="#/financeiro/${k}" class="${k === tab ? "on" : ""}">${l}</a>`).join("")}</div>`;
}

async function viewFinance(main, tab) {
  tab = tab || "recebimentos";
  if (tab === "despesas") return financeExpenses(main);
  if (tab === "mensalidades") return financeMaintenance(main);
  if (tab === "relatorios") return financeReports(main);
  return financeReceivables(main);
}

function financeReceivables(main) {
  const st = { q: "", status: "" };
  shell(
    main,
    "Financeiro",
    '<button class="btn-primary" data-act="rec-new">+ Nova cobrança</button>',
    `
    ${financeTabs("recebimentos")}
    <div class="toolbar">
      ${searchInput("rec-q", "Pesquisar por cliente ou descrição", "Pesquisar cobranças")}
      <select data-change="rec-status" aria-label="Filtrar por situação"><option value="">Todas as situações</option>${["A receber", "Parcial", "Vencido", "Recebido"].map((s) => `<option>${s}</option>`).join("")}</select>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = FIN.receivables.filter(
      (r) =>
        (!st.status || r.status === st.status) &&
        hit(st.q, [cname(r.client_id), r.description, r.status]),
    );
    $("#list", main).innerHTML = table(
      [
        { l: "Vencimento", f: (r) => fmtDate(r.due_date) },
        { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
        {
          l: "Descrição",
          f: (r) =>
            esc(r.description) +
            (r.kind === "Mensalidade"
              ? ' <span class="badge info">mensalidade</span>'
              : ""),
        },
        { l: "Valor", f: (r) => `<span class="money">${brl(r.amount)}</span>` },
        {
          l: "Recebido",
          f: (r) => `<span class="money">${brl(r.paid)}</span>`,
        },
        {
          l: "Saldo",
          f: (r) => `<span class="money">${brl(r.remaining)}</span>`,
        },
        { l: "Situação", f: (r) => badge(r.status) },
      ],
      rows,
      (
        r,
      ) => `${r.remaining > 0.005 ? `<button class="btn-primary sm" data-act="rec-pay" data-id="${r.id}">Registrar pagamento</button> ` : ""}
      <button class="ghost sm" data-act="rec-hist" data-id="${r.id}">Pagamentos</button>
      <button class="ghost sm" data-act="rec-edit" data-id="${r.id}">Editar</button>
      ${r.paid === 0 ? `<button class="danger sm" data-act="rec-del" data-id="${r.id}">Excluir</button>` : ""}`,
    );
  };
  INP["rec-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["rec-status"] = (v) => {
    st.status = v;
    draw();
  };
  draw();
}

function financeExpenses(main) {
  const st = { q: "", cat: "" };
  shell(
    main,
    "Financeiro",
    '<button class="btn-primary" data-act="exp-new">+ Nova despesa</button>',
    `
    ${financeTabs("despesas")}
    <div class="toolbar">
      ${searchInput("exp-q", "Pesquisar por descrição", "Pesquisar despesas")}
      <select data-change="exp-cat" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option>${EXP_CAT.map((c) => `<option>${c}</option>`).join("")}</select>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = FIN.expenses.filter(
      (e) =>
        (!st.cat || e.category === st.cat) &&
        hit(st.q, [e.description, e.category]),
    );
    $("#list", main).innerHTML = table(
      [
        { l: "Data", f: (r) => fmtDate(r.spent_on) },
        {
          l: "Descrição",
          f: (r) =>
            esc(r.description) +
            (r.recurrence && r.recurrence !== "Nenhuma"
              ? ` <span class="badge info">${esc(r.recurrence)}</span>`
              : ""),
        },
        { l: "Categoria", f: (r) => esc(r.category) },
        { l: "Valor", f: (r) => `<span class="money">${brl(r.amount)}</span>` },
        { l: "Pago", f: (r) => `<span class="money">${brl(r.paid)}</span>` },
        { l: "Saldo", f: (r) => `<span class="money">${brl(r.remaining)}</span>` },
        { l: "Situação", f: (r) => badge(r.status) },
      ],
      rows,
      (
        r,
      ) => `${r.remaining > 0.005 ? `<button class="btn-primary sm" data-act="exp-pay" data-id="${r.id}">Registrar pagamento</button> ` : ""}
      <button class="ghost sm" data-act="exp-hist" data-id="${r.id}">Pagamentos</button>
      <button class="ghost sm" data-act="exp-edit" data-id="${r.id}">Editar</button>
      ${r.receipt_path ? `<button class="ghost sm" data-act="file-open" data-bucket="expense-receipts" data-path="${esc(r.receipt_path)}">Comprovante</button> ` : ""}
      <button class="danger sm" data-act="exp-del" data-id="${r.id}">Excluir</button>`,
    );
  };
  INP["exp-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["exp-cat"] = (v) => {
    st.cat = v;
    draw();
  };
  draw();
}

async function financeMaintenance(main) {
  const active = DB.contracts.filter(
    (c) => c.status === "Ativo" && Number(c.maintenance_value) > 0,
  );
  const rows = FIN.receivables.filter((r) => r.kind === "Mensalidade");
  const open = rows
    .filter((r) => r.remaining > 0.005)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const nextDue = (contractId) =>
    (open.find((r) => r.contract_id === contractId) || {}).due_date;
  const openSum = (contractId) =>
    sum(
      open.filter((r) => r.contract_id === contractId).map((r) => r.remaining),
    );
  shell(
    main,
    "Financeiro",
    "",
    `
    ${financeTabs("mensalidades")}
    <p class="muted">As mensalidades são geradas automaticamente a partir do mês de início da manutenção de cada contrato ativo, uma por mês, sem duplicar. Elas só aparecem como recebidas quando você registra o pagamento.</p>
    ${section(
      "Contratos de manutenção ativos",
      active.length
        ? table(
            [
              { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
              {
                l: "Contrato",
                f: (r) => `<a href="#/contrato/${r.id}">${esc(r.title)}</a>`,
              },
              {
                l: "Valor mensal",
                f: (r) =>
                  `<span class="money">${brl(r.maintenance_value)}</span>`,
              },
              { l: "Início", f: (r) => fmtDate(r.maintenance_start) },
              { l: "Próximo vencimento", f: (r) => fmtDate(nextDue(r.id)) },
              {
                l: "Em aberto",
                f: (r) => `<span class="money">${brl(openSum(r.id))}</span>`,
              },
            ],
            active,
          )
        : '<div class="empty">Nenhum contrato ativo com manutenção mensal.</div>',
    )}
    ${section(
      "Mensalidades",
      rows.length
        ? table(
            [
              { l: "Vencimento", f: (r) => fmtDate(r.due_date) },
              { l: "Cliente", f: (r) => esc(cname(r.client_id)) },
              { l: "Descrição", f: (r) => esc(r.description) },
              {
                l: "Valor",
                f: (r) => `<span class="money">${brl(r.amount)}</span>`,
              },
              {
                l: "Recebido",
                f: (r) => `<span class="money">${brl(r.paid)}</span>`,
              },
              { l: "Situação", f: (r) => badge(r.status) },
            ],
            rows,
            (r) =>
              r.remaining > 0.005
                ? `<button class="btn-primary sm" data-act="rec-pay" data-id="${r.id}">Registrar pagamento</button>`
                : "",
          )
        : '<div class="empty">Nenhuma mensalidade gerada ainda.</div>',
    )}`,
  );
}

function financeReports(main) {
  const st = {
    de: isoToday().slice(0, 8) + "01",
    ate: isoToday(),
    cli: "",
    proj: "",
  };
  shell(
    main,
    "Financeiro",
    '<button class="ghost" data-act="rep-csv">Exportar CSV</button>',
    `
    ${financeTabs("relatorios")}
    <div class="toolbar">
      <div class="field" style="margin:0"><label for="rep-de">De</label><input type="date" id="rep-de" data-change="rep-de" value="${st.de}"></div>
      <div class="field" style="margin:0"><label for="rep-ate">Até</label><input type="date" id="rep-ate" data-change="rep-ate" value="${st.ate}"></div>
      <div class="field" style="margin:0"><label for="rep-cli">Cliente</label><select id="rep-cli" data-change="rep-cli"><option value="">Todos</option>${DB.clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field" style="margin:0"><label for="rep-proj">Projeto</label><select id="rep-proj" data-change="rep-proj"><option value="">Todos</option>${DB.projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
    </div>
    <div id="report"></div>`,
  );
  const draw = () => {
    const d = reportData(st.de, st.ate, st.cli, st.proj);
    $("#report", main).innerHTML = `
      <div class="card-grid">
        ${kpi("Cobranças com vencimento no período", brl(d.contratado))}
        ${kpi("Recebido no período", brl(d.recebido))}
        ${kpi("Pendente das cobranças do período", brl(d.pendente))}
        ${kpi("Despesas no período", brl(d.despesas))}
        ${kpi("Resultado (recebido − despesas)", brl(d.resultado), d.resultado < 0)}
      </div>
      <p class="muted small">Cobranças são contadas pela data de vencimento. Recebido, pela data do pagamento. Despesas não são vinculadas a cliente ou projeto, então aparecem sempre no total.</p>`;
  };
  CHG["rep-de"] = (v) => {
    st.de = v || st.de;
    draw();
  };
  CHG["rep-ate"] = (v) => {
    st.ate = v || st.ate;
    draw();
  };
  CHG["rep-cli"] = (v) => {
    st.cli = v;
    draw();
  };
  CHG["rep-proj"] = (v) => {
    st.proj = v;
    draw();
  };
  GACT["rep-csv"] = () => {
    const d = reportData(st.de, st.ate, st.cli, st.proj);
    downloadCSV(`studio-mv-financeiro-${st.de}_${st.ate}.csv`, buildCSV(d));
  };
  draw();
}

/* ===================== Mensagens ===================== */
async function viewMessages(main, openId) {
  const st = { q: "", status: "" };
  const msgs = await q(
    sb
      .from("messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500),
  );
  shell(
    main,
    "Mensagens",
    "",
    `
    <div class="toolbar">
      ${searchInput("msg-q", "Pesquisar por nome, empresa, e-mail ou serviço", "Pesquisar solicitações")}
      <select data-change="msg-status" aria-label="Filtrar por situação"><option value="">Todas as situações</option>${MSG_STATUS.map((s) => `<option>${esc(s)}</option>`).join("")}</select>
    </div><div id="list"></div>`,
  );
  const draw = () => {
    const rows = msgs.filter(
      (m) =>
        (!st.status || m.status === st.status) &&
        hit(st.q, [m.name, m.company, m.email, m.type, m.status]),
    );
    $("#list", main).innerHTML = table(
      [
        { l: "Recebida em", f: (r) => fmtDateTime(r.created_at) },
        {
          l: "Nome",
          f: (r) =>
            `<button class="link-btn" data-act="msg-open" data-id="${r.id}">${esc(r.name)}</button>`,
        },
        { l: "Empresa", f: (r) => esc(r.company) },
        { l: "Serviço", f: (r) => esc(r.type) },
        { l: "Situação", f: (r) => badge(r.status) },
      ],
      rows,
      (r) =>
        `<div class="row-actions" style="margin:0">
          <button class="ghost sm" data-act="msg-open" data-id="${r.id}">Abrir</button>
          ${hasModuleAccess("messages", "write") ? `<button class="danger sm" data-act="msg-del" data-id="${r.id}">Excluir</button>` : ""}
        </div>`,
    );
  };
  INP["msg-q"] = (v) => {
    st.q = v;
    draw();
  };
  CHG["msg-status"] = (v) => {
    st.status = v;
    draw();
  };
  draw();
  if (openId) {
    const target = msgs.find((m) => m.id === openId);
    if (target) {
      openMessage(target);
    } else {
      q(sb.from("messages").select("*").eq("id", openId).single())
        .then(openMessage)
        .catch((e) => handleMissingMessage(openId, e));
    }
  }
}

function openMessage(m) {
  markMessageNotificationsRead(m.id);
  const canEdit = hasModuleAccess("messages", "write");
  const canConvert =
    canEdit && hasModuleAccess("clients", "write");
  const digits = String(m.phone || "").replace(/\D/g, "");
  const wa =
    digits.length >= 10
      ? `https://wa.me/${digits.startsWith("55") ? digits : "55" + digits}`
      : "";
  const isUndecided = m.type?.trim().toLowerCase() === "ainda não sei";
  const contactMessage = isUndecided
    ? `Olá, ${m.name}! Tudo bem? Recebi sua solicitação pelo site e vi que você ainda não sabe qual serviço é o ideal para o seu projeto. Sem problema: podemos conversar por aqui, entender melhor o que você precisa e esclarecer suas dúvidas para encontrar a solução mais adequada.`
    : `Olá, ${m.name}! Tudo bem? Recebi sua solicitação pelo site e vi que você tem interesse em ${m.type}. Obrigado por compartilhar seu projeto. Podemos conversar por aqui para esclarecer suas dúvidas e alinhar os próximos passos.`;
  const emailSubject = isUndecided
    ? "Vamos encontrar a melhor solução para seu projeto"
    : `Vamos conversar sobre ${m.type}`;
  const emailSignature = [
    "",
    "",
    "Atenciosamente,",
    "Equipe Studio MV",
    "Sites e Sistemas",
    "Site oficial: https://studiomvonline.com.br/",
    "E-mail oficial: studiomvcontato@gmail.com",
  ].join("\n");
  const emailBody = `${contactMessage}${emailSignature}`;
  const gmailComposeUrl = `https://mail.google.com/mail/?authuser=studiomvcontato%40gmail.com&view=cm&fs=1&to=${encodeURIComponent(m.email)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  const emailLink = `https://accounts.google.com/AccountChooser?Email=studiomvcontato%40gmail.com&continue=${encodeURIComponent(gmailComposeUrl)}`;
  const whatsappLink = wa
    ? `${wa}?text=${encodeURIComponent(contactMessage)}`
    : "";
  const html = `
    <dl class="dl">
      <dt>Nome</dt><dd>${esc(m.name)}</dd>
      <dt>Empresa</dt><dd>${esc(m.company)}</dd>
      <dt>E-mail</dt><dd>${esc(m.email)}</dd>
      <dt>Telefone</dt><dd>${esc(m.phone)}</dd>
      <dt>Serviço</dt><dd>${esc(m.type)}</dd>
      <dt>Recebida em</dt><dd>${fmtDateTime(m.created_at)}</dd>
    </dl>
    <h3 style="margin-top:16px">Descrição</h3>
    <div class="detail-text">${esc(m.description)}</div>
    <div class="row-actions">
      <button class="ghost sm" type="button" data-copy="${esc(m.email)}">Copiar e-mail</button>
      <button class="ghost sm" type="button" data-copy="${esc(m.phone)}">Copiar telefone</button>
      ${whatsappLink ? `<a class="btn sm" href="${whatsappLink}" target="_blank" rel="noopener noreferrer">Conversar pelo WhatsApp</a>` : ""}
      ${m.email ? `<a class="btn sm" href="${emailLink}" target="_blank" rel="noopener noreferrer">Enviar pelo Gmail</a>` : ""}
    </div>
    ${canEdit ? `<form class="form" id="msg-form" novalidate>
      <div class="field full"><label for="m-status">Situação</label>
        <select id="m-status" name="status">${MSG_STATUS.map((s) => `<option ${s === m.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      <div class="field full"><label for="m-notes">Anotações internas</label>
        <textarea id="m-notes" name="notes" rows="3">${esc(m.internal_notes || "")}</textarea></div>
      <div class="form-msg" role="alert"></div>
      <div class="form-actions" style="justify-content:space-between">
        <button type="submit" class="ghost">Salvar</button>
        <button type="button" class="danger" data-del-msg="${m.id}">Excluir mensagem</button>
      </div>
    </form>` : `<dl class="dl"><dt>Situação</dt><dd>${badge(m.status)}</dd><dt>Anotações internas</dt><dd>${esc(m.internal_notes || "—")}</dd></dl>`}
    <div style="margin-top:18px">
      <h3>Converter em cliente</h3>
      ${
        m.converted_client_id
          ? `<p class="muted">Esta solicitação já foi convertida. <a href="#/cliente/${m.converted_client_id}">Abrir cliente</a></p>`
          : canConvert ? `<div class="row-actions">
             <select id="m-dest" style="width:auto">
               <option value="Nenhum">Somente cliente</option>
               ${hasModuleAccess("waitlist", "write") ? '<option value="Fila de espera">Cliente + item na fila de espera</option>' : ""}
               ${hasModuleAccess("projects", "write") ? '<option value="Projeto">Cliente + projeto</option>' : ""}
             </select>
             <button class="btn-primary" type="button" data-convert>Converter</button>
           </div>
           <p class="hint">Se já existir um cliente com o mesmo e-mail, ele será reaproveitado.</p>`
          : '<p class="muted">Você não tem permissão para converter solicitações em clientes.</p>'
      }
    </div>`;
  openModal(`Solicitação de ${m.name}`, html, (wrap, close) => {
    wrap.addEventListener("click", async (e) => {
      const cp = e.target.closest("[data-copy]");
      if (cp) {
        try {
          await navigator.clipboard.writeText(cp.dataset.copy);
          toast("Copiado.");
        } catch (err) {
          toast("Não foi possível copiar.", false);
        }
        return;
      }
      if (canEdit && e.target.closest("[data-del-msg]")) {
        if (!confirm("Excluir esta mensagem permanentemente?")) return;
        try {
          const { error } = await sb.from("messages").delete().eq("id", m.id);
          if (error) throw error;
          removeMessageNotification(m.id);
          close();
          toast("Mensagem excluída.");
          await route();
        } catch (err) {
          toast(friendly(err), false);
        }
        return;
      }
      if (canConvert && e.target.closest("[data-convert]")) {
        const dest = $("#m-dest", wrap).value;
        if (!confirm("Converter esta solicitação em cliente?")) return;
        try {
          const { error } = await sb.rpc("convert_message", {
            p_message: m.id,
            p_destination: dest,
          });
          if (error) throw error;
          close();
          toast("Solicitação convertida em cliente.");
          await route();
        } catch (err) {
          toast(friendly(err), false);
        }
      }
    });
    if (canEdit) $("#msg-form", wrap).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const { error } = await sb
          .from("messages")
          .update({
            status: f.elements.status.value,
            internal_notes: f.elements.notes.value.trim() || null,
          })
          .eq("id", m.id);
        if (error) throw error;
        close();
        toast("Solicitação atualizada.");
        await route();
      } catch (err) {
        $(".form-msg", wrap).textContent = friendly(err);
      }
    });
  });
}

/* ===================== Portfólio ===================== */
const PORTFOLIO_FIELDS = [
  { k: "title", l: "Título", req: 1 },
  { k: "category", l: "Tipo de trabalho", t: "tiles", opts: PORTFOLIO_TYPES },
  { k: "link", l: "Link público (https)", t: "url", full: 1 },
  { k: "description", l: "Descrição", t: "textarea", full: 1 },
  { k: "published", l: "Publicar no site", t: "bool", full: 1 },
  { k: "image", l: "Imagem de capa", t: "file", accept: "image/*", full: 1 },
];

function portfolioForm(item) {
  formModal(
    item ? "Editar projeto do portfólio" : "Novo projeto do portfólio",
    PORTFOLIO_FIELDS,
    item,
    async (out, close) => {
      const file = out.image;
      delete out.image;
      if (!item) {
        const { data, error } = await sb
          .from("portfolio")
          .select("sort_order")
          .order("sort_order", { ascending: false })
          .limit(1);
        if (error) throw error;
        out.sort_order = ((data && data[0] && data[0].sort_order) || 0) + 1;
      }
      if (file) {
        const path = `${Date.now()}-${safeName(file.name)}`;
        const { error: e1 } = await sb.storage
          .from("portfolio-images")
          .upload(path, file);
        if (e1) throw e1;
        out.image_url = sb.storage
          .from("portfolio-images")
          .getPublicUrl(path).data.publicUrl;
      }
      await saveEntity("portfolio", out, item && item.id);
      close();
      toast("Item do portfólio salvo.");
      await route();
    },
  );
}

async function viewPortfolio(main) {
  const items = await q(
    sb.from("portfolio").select("*").order("sort_order", { ascending: true }),
  );
  shell(
    main,
    "Portfólio",
    '<button class="btn-primary" data-act="pf-new">+ Novo projeto</button>',
    `
    <p class="muted">Somente os itens publicados aparecem no site. A ordem definida aqui é a ordem da vitrine.</p>
    <div id="list">${table(
      [
        { l: "Ordem", f: (r) => `${items.indexOf(r) + 1}` },
        {
          l: "Capa",
          f: (r) =>
            r.image_url
              ? `<img src="${esc(r.image_url)}" alt="" style="width:64px;height:40px;object-fit:cover;border-radius:6px">`
              : '<span class="muted small">Sem imagem</span>',
        },
        { l: "Título", f: (r) => esc(r.title) },
        { l: "Categoria", f: (r) => esc(r.category || "—") },
        {
          l: "Situação",
          f: (r) => badge(r.published ? "Publicado" : "Oculto"),
        },
      ],
      items,
      (
        r,
      ) => `<button class="ghost sm" data-act="pf-up" data-id="${r.id}" aria-label="Subir">↑</button>
      <button class="ghost sm" data-act="pf-down" data-id="${r.id}" aria-label="Descer">↓</button>
      <button class="ghost sm" data-act="pf-pub" data-id="${r.id}">${r.published ? "Ocultar" : "Publicar"}</button>
      <button class="ghost sm" data-act="pf-edit" data-id="${r.id}">Editar</button>
      <button class="danger sm" data-act="pf-del" data-id="${r.id}">Excluir</button>`,
    )}</div>`,
  );
}

/* ===================== Membros e tarefas ===================== */
const MEMBER_MODULES = {
  projects: "Projetos",
  waitlist: "Fila de espera",
  clients: "Clientes",
  contracts: "Contratos",
  finance: "Financeiro",
  messages: "Mensagens",
  portfolio: "Portfólio",
};
const MEMBER_ROLES = [
  "Financeiro",
  "Portfólio",
  "Projetos",
  "Fila de espera",
  "Clientes",
  "Contratos",
  "Atendimento",
  "Personalizada",
];
const ROLE_PERMISSIONS = {
  Financeiro: {
    finance: { read: true, write: true },
    clients: { read: true },
    projects: { read: true },
    contracts: { read: true },
  },
  Portfólio: { portfolio: { read: true, write: true } },
  Projetos: {
    projects: { read: true, write: true },
    clients: { read: true },
    waitlist: { read: true },
  },
  "Fila de espera": {
    waitlist: { read: true, write: true },
    clients: { read: true },
    projects: { read: true },
  },
  Clientes: { clients: { read: true, write: true } },
  Contratos: {
    contracts: { read: true, write: true },
    clients: { read: true },
    projects: { read: true },
  },
  Atendimento: {
    messages: { read: true, write: true },
    clients: { read: true, write: true },
    waitlist: { read: true },
  },
};

function accessOptions(value) {
  return `<option value="" ${!value ? "selected" : ""}>Sem acesso</option>
    <option value="read" ${value && !value.write ? "selected" : ""}>Visualiza</option>
    <option value="write" ${value && value.write ? "selected" : ""}>Visualiza e altera</option>`;
}

function memberForm(member) {
  const permissions = member?.permissions || {};
  const roleOptions = MEMBER_ROLES.map(
    (role) => `<option value="${esc(role)}" ${(member?.job_title || "Personalizada") === role ? "selected" : ""}>${esc(role)}</option>`,
  );
  if (member?.job_title && !MEMBER_ROLES.includes(member.job_title)) {
    roleOptions.unshift(`<option value="${esc(member.job_title)}" selected>${esc(member.job_title)}</option>`);
  }
  openModal(
    member ? "Editar membro" : "Adicionar membro",
    `<form class="form" data-member-form>
      <div class="field"><label for="member-name">Nome</label><input id="member-name" name="name" required minlength="2" maxlength="120" value="${esc(member?.name || "")}"></div>
      <div class="field"><label for="member-title">Função</label><select id="member-title" name="job_title" required>${roleOptions.join("")}</select></div>
      <div class="field"><label for="member-email">E-mail de acesso</label><input id="member-email" name="email" type="email" required value="${esc(member?.email || "")}"></div>
      <div class="field"><label for="member-password">${member ? "Nova senha (opcional)" : "Senha inicial"}</label><input id="member-password" name="password" type="password" minlength="10" ${member ? "" : "required"} autocomplete="new-password"><small class="hint">Mínimo de 10 caracteres. Você poderá redefini-la depois.</small></div>
      <div class="field full"><strong>Acessos e permissões</strong><small class="hint">Visão geral e Configurações são exclusivas da conta administradora.</small></div>
      ${Object.entries(MEMBER_MODULES).map(([key, label]) => `<div class="field"><label for="permission-${key}">${esc(label)}</label><select id="permission-${key}" name="permission-${key}">${accessOptions(permissions[key])}</select></div>`).join("")}
      <div class="form-msg" role="alert"></div>
      <div class="form-actions"><button class="ghost" type="button" data-close>Cancelar</button><button class="btn-primary" type="submit">${member ? "Salvar alterações" : "Criar acesso"}</button></div>
    </form>`,
    (wrap, close) => {
      const form = $("[data-member-form]", wrap);
      const role = $('[name="job_title"]', form);
      role.addEventListener("change", () => {
        const preset = ROLE_PERMISSIONS[role.value];
        if (!preset) return;
        Object.keys(MEMBER_MODULES).forEach((key) => {
          const permission = $(`[name="permission-${key}"]`, form);
          permission.value = preset[key]?.write ? "write" : preset[key]?.read ? "read" : "";
        });
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const message = $(".form-msg", form);
        const button = $('button[type="submit"]', form);
        const values = new FormData(form);
        const selected = {};
        Object.keys(MEMBER_MODULES).forEach((key) => {
          const level = values.get(`permission-${key}`);
          if (level) selected[key] = { read: true, ...(level === "write" ? { write: true } : {}) };
        });
        const payload = {
          action: member ? "update" : "create",
          name: String(values.get("name") || "").trim(),
          job_title: String(values.get("job_title") || ""),
          email: String(values.get("email") || "").trim(),
          password: String(values.get("password") || ""),
          permissions: selected,
        };
        if (member) payload.user_id = member.user_id;
        button.disabled = true;
        try {
          await invokeMemberAdmin(payload);
          close();
          toast(member ? "Membro atualizado." : "Membro adicionado.");
          await route();
        } catch (error) {
          if (error.name === "SessionExpiredError") {
            close();
            authMsg("login-msg", friendly(error));
            return;
          }
          message.textContent = friendly(error);
          button.disabled = false;
        }
      });
    },
  );
}

function isInvalidRefreshToken(error) {
  return (
    error?.code === "refresh_token_not_found" ||
    /invalid refresh token/i.test(error?.message || "")
  );
}

async function expireMemberAdminSession() {
  const { error } = await sb.auth.signOut({ scope: "local" });
  if (error) throw error;
  const sessionError = new Error(
    "Sua sessão expirou. Entre novamente no painel para adicionar o membro.",
  );
  sessionError.name = "SessionExpiredError";
  throw sessionError;
}

async function invokeMemberAdmin(body) {
  const { data: sessionData, error: sessionError } = await sb.auth.getSession();
  if (sessionError) {
    if (isInvalidRefreshToken(sessionError)) await expireMemberAdminSession();
    throw sessionError;
  }
  if (!sessionData.session) await expireMemberAdminSession();

  let result = await sb.functions.invoke("member-admin", {
    body,
    headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
  });
  if (result.error?.context instanceof Response && result.error.context.status === 401) {
    const { data, error } = await sb.auth.refreshSession();
    if (error) {
      if (isInvalidRefreshToken(error)) await expireMemberAdminSession();
      throw error;
    }
    if (!data.session) await expireMemberAdminSession();
    result = await sb.functions.invoke("member-admin", {
      body,
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    });
    if (result.error?.context instanceof Response && result.error.context.status === 401) {
      await expireMemberAdminSession();
    }
  }

  const { data, error } = result;
  if (error) {
    if (error.context instanceof Response) {
      const details = await error.context.json();
      throw new Error(details.error || error.message);
    }
    throw error;
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

async function viewMembers(main) {
  const [members, tasks] = await Promise.all([
    q(sb.from("members").select("*").order("name")),
    q(sb.from("member_tasks").select("member_id,status")),
  ]);
  const stats = new Map();
  tasks.forEach((task) => {
    const item = stats.get(task.member_id) || { pending: 0, completed: 0 };
    item[task.status] += 1;
    stats.set(task.member_id, item);
  });
  shell(
    main,
    "Add. Membro",
    '<button class="btn-primary" data-act="member-new">+ Adicionar membro</button>',
    `<p class="muted">Crie os acessos da equipe e defina, módulo por módulo, quem pode visualizar ou alterar informações. Visão geral e Configurações ficam restritas a você.</p>
    ${table(
      [
        { l: "Membro", f: (member) => `<a href="#/membro/${member.user_id}">${esc(member.name)}</a>` },
        { l: "Função", f: (member) => esc(member.job_title) },
        { l: "E-mail", f: (member) => esc(member.email) },
        { l: "Tarefas", f: (member) => `${stats.get(member.user_id)?.completed || 0} concluídas · ${stats.get(member.user_id)?.pending || 0} pendentes` },
        { l: "Acessos", f: (member) => Object.keys(member.permissions || {}).map((key) => MEMBER_MODULES[key]).filter(Boolean).join(", ") || "Nenhum" },
      ],
      members,
      (member) => `<a class="ghost sm btn" href="#/membro/${member.user_id}">Ver perfil</a>
        <button class="ghost sm" data-act="member-edit" data-id="${member.user_id}">Editar</button>
        <button class="danger sm" data-act="member-del" data-id="${member.user_id}">Remover</button>`,
    )}`,
  );
}

async function viewMember(main, id) {
  const member = await q(
    sb.from("members").select("*").eq("user_id", id).single(),
  );
  const tasks = await q(
    sb.from("member_tasks").select("*").eq("member_id", id).order("created_at", { ascending: false }),
  );
  shell(
    main,
    member.name,
    `<button class="ghost" data-act="member-edit" data-id="${member.user_id}">Editar acesso</button>
    <button class="btn-primary" data-act="task-new" data-id="${member.user_id}">+ Enviar tarefa</button>
    <button class="danger sm" data-act="member-del" data-id="${member.user_id}">Remover membro</button>
    <a class="ghost btn sm" href="#/membros">Voltar</a>`,
    `<div class="card"><h2>Perfil do membro</h2><dl class="dl">
      <dt>Função</dt><dd>${esc(member.job_title)}</dd>
      <dt>E-mail</dt><dd>${esc(member.email)}</dd>
      <dt>Acessos</dt><dd>${Object.entries(member.permissions || {}).map(([key, value]) => `${esc(MEMBER_MODULES[key] || key)} (${value.write ? "visualiza e altera" : "visualiza"})`).join(", ") || "Nenhum"}</dd>
    </dl></div>
    ${section("Tarefas", tasks.length ? `<ul class="feed">${tasks.map((task) => `<li><span><strong>${esc(task.title)}</strong>${task.description ? `<br><span class="muted small">${esc(task.description)}</span>` : ""}</span>    <span>${badge(task.status === "completed" ? "✓ Concluída" : "Pendente")}${task.completed_at ? `<time>${fmtDateTime(task.completed_at)}</time>` : ""}</span></li>`).join("")}</ul>` : '<p class="muted">Nenhuma tarefa enviada ainda.</p>')}`,
  );
}

async function viewTasks(main) {
  const memberId = MEMBER_CONTEXT.profile.user_id;
  const tasks = await q(
    sb.from("member_tasks").select("*").eq("member_id", memberId).order("created_at", { ascending: false }),
  );
  shell(
    main,
    "Minhas tarefas",
    "",
    `<p class="muted">As tarefas são visíveis somente para você e para a administração.</p>
    ${tasks.length ? `<div class="task-list">${tasks.map((task) => `<article class="card task-card ${task.status === "completed" ? "task-completed" : ""}">
      <div><h2>${esc(task.title)}</h2>${task.description ? `<p>${esc(task.description)}</p>` : ""}<small class="muted">Recebida em ${fmtDateTime(task.created_at)}</small>${task.completed_at ? `<small class="muted"> · Concluída em ${fmtDateTime(task.completed_at)}</small>` : ""}</div>
      ${task.status === "pending" ? `<button class="btn-primary" data-act="task-complete" data-id="${task.id}">Marcar como concluída</button>` : badge("✓ Concluída")}
    </article>`).join("")}</div>` : '<div class="empty">Você ainda não tem tarefas.</div>'}`,
  );
}

function taskForm(memberId) {
  const members = MEMBER_CONTEXT.isAdmin
    ? null
    : [MEMBER_CONTEXT.profile];
  if (!members) {
    q(sb.from("members").select("user_id,name").order("name"))
      .then((rows) => openTaskForm(rows, memberId))
      .catch((error) => toast(friendly(error), false));
    return;
  }
  openTaskForm(members, memberId);
}

function openTaskForm(members, memberId) {
  openModal(
    "Enviar tarefa",
    `<form class="form" data-task-form>
      <div class="field"><label for="task-member">Membro</label><select id="task-member" name="member_id" required>${members.map((member) => `<option value="${member.user_id}" ${member.user_id === memberId ? "selected" : ""}>${esc(member.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="task-title">Tarefa</label><input id="task-title" name="title" required minlength="2" maxlength="160"></div>
      <div class="field full"><label for="task-description">Detalhes</label><textarea id="task-description" name="description" rows="4"></textarea></div>
      <div class="form-msg" role="alert"></div>
      <div class="form-actions"><button type="button" class="ghost" data-close>Cancelar</button><button type="submit" class="btn-primary">Enviar tarefa</button></div>
    </form>`,
    (wrap, close) => {
      $("[data-task-form]", wrap).addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const message = $(".form-msg", form);
        const button = $('button[type="submit"]', form);
        const values = new FormData(form);
        const { data: { user }, error: userError } = await sb.auth.getUser();
        if (userError || !user) {
          message.textContent = friendly(userError || new Error("Sessão expirada."));
          return;
        }
        button.disabled = true;
        const { error } = await sb.from("member_tasks").insert({
          member_id: values.get("member_id"),
          title: String(values.get("title") || "").trim(),
          description: String(values.get("description") || "").trim() || null,
          created_by: user.id,
        });
        if (error) {
          message.textContent = friendly(error);
          button.disabled = false;
          return;
        }
        close();
        toast("Tarefa enviada.");
        await route();
      });
    },
  );
}

/* ===================== Configurações ===================== */
const SETTINGS_FIELDS = [
  { k: "company_name", l: "Nome da empresa" },
  { k: "footer_text", l: "Descrição do rodapé", t: "textarea", full: 1 },
  { k: "email", l: "E-mail de contato", t: "email" },
  { k: "phone", l: "Telefone / WhatsApp" },
  { k: "site_url", l: "Endereço do site", t: "url" },
];

async function viewSettings(main) {
  const rows = await q(sb.from("settings").select("*"));
  const values = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  SUB["settings"] = async (form) => {
    const msg = $(".form-msg", form);
    const { out, errs } = readFields(form, SETTINGS_FIELDS);
    if (errs.length) {
      msg.textContent = errs.join(" ");
      return;
    }
    const data = Object.entries(out).map(([key, value]) => ({
      key,
      value: value ?? null,
    }));
    const { error } = await sb
      .from("settings")
      .upsert(data, { onConflict: "key" });
    if (error) {
      msg.textContent = friendly(error);
      return;
    }
    msg.className = "form-msg ok";
    msg.textContent = "Configurações salvas.";
    toast("Configurações salvas.");
  };
  shell(
    main,
    "Configurações",
    "",
    `
    <p class="muted">Informações institucionais usadas no site público. Não altere o código para mudar estes dados.</p>
    <form class="card form" data-submit="settings" novalidate style="max-width:760px">
      ${SETTINGS_FIELDS.map((f) => fieldInput(f, values)).join("")}
      <div class="form-msg" role="alert"></div>
      <div class="form-actions"><button type="submit" class="btn-primary">Salvar configurações</button></div>
    </form>`,
  );
}

/* ===================== Ações globais (botões) ===================== */
GACT["member-new"] = () => memberForm();
GACT["member-edit"] = (id) => {
  q(sb.from("members").select("*").eq("user_id", id).single())
    .then((member) => memberForm(member))
    .catch((error) => toast(friendly(error), false));
};
GACT["member-del"] = (id) => {
  if (!confirm("Remover este membro? A conta será excluída e todas as tarefas dele serão removidas permanentemente.")) return;
  invokeMemberAdmin({ action: "delete", user_id: id })
    .then(async () => {
      toast("Membro removido.");
      if (location.hash === `#/membro/${id}`) {
        history.replaceState(null, "", "#/membros");
      }
      await route();
    })
    .catch((error) => toast(friendly(error), false));
};
GACT["task-new"] = (id) => taskForm(id);
GACT["task-complete"] = (id) =>
  run(async () => {
    const { error } = await sb.rpc("complete_my_task", { p_task: id });
    if (error) throw error;
  }, "Tarefa marcada como concluída.");

GACT["proj-new"] = () => projectForm();
GACT["proj-edit"] = (id) => projectForm(DB.projects.find((x) => x.id === id));
GACT["proj-arch"] = (id) => toggleArchive("projects", id);
GACT["proj-del"] = (id) =>
  removeRecord(
    "projects",
    id,
    "Excluir este projeto e suas etapas? Cobranças, contratos e itens da fila vinculados serão preservados, mas ficarão sem vínculo. Esta ação não pode ser desfeita.",
  );

GACT["stage-del"] = (id) =>
  removeRecord("project_stages", id, "Remover esta etapa?");

GACT["wl-new"] = () => waitForm();
GACT["wl-edit"] = (id) => {
  q(sb.from("waitlist").select("*").eq("id", id).single())
    .then((row) => waitForm(row))
    .catch((e) => toast(friendly(e), false));
};
GACT["wl-del"] = (id) =>
  removeRecord("waitlist", id, "Excluir este item da fila de espera?");
GACT["wl-up"] = (id) =>
  run(() => swapOrder("waitlist", "priority", id, -1, ["state", "Na fila"]));
GACT["wl-down"] = (id) =>
  run(() => swapOrder("waitlist", "priority", id, 1, ["state", "Na fila"]));
GACT["wl-move"] = (id) => {
  if (
    !confirm(
      "Mover este item para um projeto? Ele sai da fila e o projeto é criado com os dados dele.",
    )
  )
    return;
  run(async () => {
    const { error } = await sb.rpc("move_waitlist_to_project", { p_item: id });
    if (error) throw error;
  }, "Projeto criado a partir da fila.");
};

GACT["cli-new"] = () => clientForm();
GACT["cli-edit"] = (id) => clientForm(DB.clients.find((x) => x.id === id));
GACT["cli-arch"] = (id) => toggleArchive("clients", id);
GACT["cli-del"] = (id) =>
  removeRecord(
    "clients",
    id,
    "Excluir este cliente e os dados relacionados? Projetos e etapas, fila de espera, contratos e anexos, cobranças e pagamentos serão excluídos. Solicitações recebidas serão preservadas sem vínculo. Esta ação não pode ser desfeita.",
  );

GACT["con-new"] = () => contractForm();
GACT["con-edit"] = (id) => contractForm(DB.contracts.find((x) => x.id === id));
GACT["con-arch"] = (id) => toggleArchive("contracts", id);
GACT["con-del"] = (id) =>
  removeRecord(
    "contracts",
    id,
    "Excluir este contrato, seus anexos, cobranças e pagamentos? Projetos vinculados serão preservados. Esta ação não pode ser desfeita.",
  );

GACT["rec-new"] = () => receivableForm();
GACT["rec-edit"] = (id) =>
  receivableForm(FIN.receivables.find((r) => r.id === id));
GACT["rec-del"] = (id) =>
  removeRecord(
    "receivables",
    id,
    "Excluir esta cobrança e todos os pagamentos vinculados? Esta ação não pode ser desfeita.",
  );
GACT["rec-pay"] = (id) => paymentForm(FIN.receivables.find((r) => r.id === id));
GACT["rec-hist"] = (id) => {
  const r = FIN.receivables.find((x) => x.id === id);
  const list = FIN.payments.filter((p) => p.receivable_id === id);
  openModal(
    `Pagamentos · ${r.description}`,
    list.length
      ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Forma</th><th>Valor</th><th></th></tr></thead><tbody>
        ${list
          .map(
            (
              p,
            ) => `<tr><td>${fmtDate(p.paid_on)}</td><td>${esc(p.method)}</td><td class="money">${brl(p.amount)}</td>
          ${hasModuleAccess("finance", "write") ? `<td class="actions-col"><button class="danger sm" type="button" data-pay-del="${p.id}">Excluir</button></td>` : ""}</tr>`,
          )
          .join("")}
        </tbody></table></div>`
      : '<p class="muted">Nenhum pagamento registrado.</p>',
    (wrap) => {
      wrap.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-pay-del]");
        if (!b) return;
        if (
          !confirm(
            "Excluir este pagamento? O saldo da cobrança será recalculado.",
          )
        )
          return;
        try {
          const { error } = await sb
            .from("payments")
            .delete()
            .eq("id", b.dataset.payDel);
          if (error) throw error;
          toast("Pagamento excluído.");
          wrap.remove();
          await route();
        } catch (err) {
          toast(friendly(err), false);
        }
      });
    },
  );
};

GACT["exp-new"] = () => expenseForm();
GACT["exp-edit"] = (id) => expenseForm(FIN.expenses.find((x) => x.id === id));
GACT["exp-del"] = (id) =>
  removeRecord(
    "expenses",
    id,
    "Excluir esta despesa, seus pagamentos e o comprovante? Esta ação não pode ser desfeita.",
  );
GACT["exp-pay"] = (id) =>
  expensePaymentForm(FIN.expenses.find((expense) => expense.id === id));
GACT["exp-hist"] = (id) => {
  const expense = FIN.expenses.find((item) => item.id === id);
  const list = FIN.expensePayments.filter((payment) => payment.expense_id === id);
  openModal(
    `Pagamentos · ${expense.description}`,
    list.length
      ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Forma</th><th>Valor</th><th></th></tr></thead><tbody>
        ${list
          .map(
            (payment) => `<tr><td>${fmtDate(payment.paid_on)}</td><td>${esc(payment.method || "—")}</td><td class="money">${brl(payment.amount)}</td>
          ${hasModuleAccess("finance", "write") ? `<td class="actions-col"><button class="danger sm" type="button" data-exp-pay-del="${payment.id}">Excluir</button></td>` : ""}</tr>`,
          )
          .join("")}
        </tbody></table></div>`
      : '<p class="muted">Nenhum pagamento registrado.</p>',
    (wrap) => {
      wrap.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-exp-pay-del]");
        if (!button) return;
        if (!confirm("Excluir este pagamento da despesa?")) return;
        try {
          const { error } = await sb
            .from("expense_payments")
            .delete()
            .eq("id", button.dataset.expPayDel);
          if (error) throw error;
          toast("Pagamento da despesa excluído.");
          wrap.remove();
          await route();
        } catch (error) {
          toast(friendly(error), false);
        }
      });
    },
  );
};

GACT["msg-open"] = (id) => {
  q(sb.from("messages").select("*").eq("id", id).single())
    .then(openMessage)
    .catch((e) => handleMissingMessage(id, e));
};
GACT["msg-del"] = (id) => {
  if (!confirm("Excluir esta mensagem permanentemente?")) return;
  run(async () => {
    const { error } = await sb.from("messages").delete().eq("id", id);
    if (error) throw error;
    removeMessageNotification(id);
  }, "Mensagem excluída.");
};

GACT["pf-new"] = () => portfolioForm();
GACT["pf-edit"] = (id) =>
  q(sb.from("portfolio").select("*").eq("id", id).single())
    .then(portfolioForm)
    .catch((e) => toast(friendly(e), false));
GACT["pf-del"] = (id) =>
  removeRecord(
    "portfolio",
    id,
    "Excluir este item do portfólio e sua imagem? Esta ação não pode ser desfeita.",
    "Item excluído do portfólio.",
  );
GACT["pf-up"] = (id) => run(() => swapOrder("portfolio", "sort_order", id, -1));
GACT["pf-down"] = (id) =>
  run(() => swapOrder("portfolio", "sort_order", id, 1));
GACT["pf-pub"] = (id) =>
  run(async () => {
    const row = await q(
      sb.from("portfolio").select("published").eq("id", id).single(),
    );
    const { error } = await sb
      .from("portfolio")
      .update({ published: !row.published })
      .eq("id", id);
    if (error) throw error;
  }, "Situação do item atualizada.");

GACT["file-open"] = async (_id, btn) => {
  const { data, error } = await sb.storage
    .from(btn.dataset.bucket)
    .createSignedUrl(btn.dataset.path, 300);
  if (error) {
    toast(friendly(error), false);
    return;
  }
  window.open(data.signedUrl, "_blank", "noopener");
};
GACT["file-del"] = (id) => {
  removeRecord(
    "contract_files",
    id,
    "Remover este anexo? Esta ação não pode ser desfeita.",
    "Anexo removido.",
  );
};

/* ===================== Início ===================== */
if (location.hash.includes("type=recovery")) {
  showScreen("reset");
} else {
  enterApp();
}
sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") showScreen("reset");
  if (event === "SIGNED_OUT") {
    if (NOTIFICATION_CHANNEL) sb.removeChannel(NOTIFICATION_CHANNEL);
    NOTIFICATION_CHANNEL = null;
    MEMBER_CONTEXT = { isAdmin: false, profile: null };
    showScreen("login");
  }
});

/* ===== Gerenciamento de seleção de tipo de trabalho (botões no estilo btn-ghost) ===== */
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".tile-btn");
  if (!btn) return;
  const radio = btn.querySelector('input[type="radio"]');
  if (!radio) return;
  const name = radio.name;
  // Desmarca todos do mesmo grupo e reseta o estilo
  document.querySelectorAll(`input[name="${name}"]`).forEach((r) => {
    r.checked = false;
    const lbl = r.closest(".tile-btn");
    if (lbl) {
      lbl.style.borderColor = "var(--line)";
      lbl.style.boxShadow = "";
    }
  });
  // Marca o clicado e aplica estilo de selecionado
  radio.checked = true;
  btn.style.borderColor = "var(--blue-2)";
  btn.style.boxShadow = "0 0 0 3px rgba(31,107,255,0.18)";
});
