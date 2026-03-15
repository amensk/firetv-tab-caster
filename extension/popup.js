const wsInput = document.getElementById("wsUrl");
const roomInput = document.getElementById("roomId");
const receiverUrlInput = document.getElementById("receiverUrl");
const statusEl = document.getElementById("status");
const regenRoomBtn = document.getElementById("regenRoomBtn");
const copyReceiverBtn = document.getElementById("copyReceiverBtn");
const startBtn = document.getElementById("startBtn");

const DEFAULT_WS = "ws://127.0.0.1:8787/ws";
let isStarting = false;

function status(text, isError = false) {
  statusEl.textContent = text;
  statusEl.style.color = isError ? "#b91c1c" : "#0f5132";
}

function randomRoom() {
  return Math.random().toString(36).slice(2, 8);
}

function wsToHttpBase(wsUrl) {
  try {
    const parsed = new URL(wsUrl);
    const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${protocol}//${parsed.host}`;
  } catch (_err) {
    return "http://127.0.0.1:8787";
  }
}

function getWsHost(wsUrl) {
  try {
    return new URL(wsUrl).hostname;
  } catch (_err) {
    return "";
  }
}

function isLoopbackHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function buildReceiverUrl() {
  const base = wsToHttpBase(wsInput.value.trim() || DEFAULT_WS);
  const room = roomInput.value.trim() || "demo";
  return `${base}/receiver.html?room=${encodeURIComponent(room)}`;
}

function refreshReceiverUrl() {
  receiverUrlInput.value = buildReceiverUrl();
}

async function loadState() {
  const data = await chrome.storage.local.get(["wsUrl", "roomId"]);
  wsInput.value = data.wsUrl || DEFAULT_WS;
  roomInput.value = data.roomId || randomRoom();
  refreshReceiverUrl();
}

async function saveState() {
  await chrome.storage.local.set({
    wsUrl: wsInput.value.trim(),
    roomId: roomInput.value.trim()
  });
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

function getStreamId(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(streamId);
    });
  });
}

function setStartBusy(busy) {
  isStarting = busy;
  startBtn.disabled = busy;
  startBtn.textContent = busy ? "Starting..." : "Start Cast Session";
}

regenRoomBtn.addEventListener("click", async () => {
  roomInput.value = randomRoom();
  refreshReceiverUrl();
  await saveState();
});

wsInput.addEventListener("input", () => {
  refreshReceiverUrl();
});

roomInput.addEventListener("input", () => {
  refreshReceiverUrl();
});

copyReceiverBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(receiverUrlInput.value);
    status("Receiver URL copied");
  } catch (_err) {
    status("Copy failed. Copy manually from the box.", true);
  }
});

startBtn.addEventListener("click", async () => {
  if (isStarting) return;

  try {
    setStartBusy(true);
    await saveState();

    const sourceTab = await getActiveTab();
    if (!sourceTab || !sourceTab.id) {
      throw new Error("No active tab found");
    }

    const wsUrl = wsInput.value.trim() || DEFAULT_WS;
    const roomId = roomInput.value.trim() || randomRoom();
    const wsHost = getWsHost(wsUrl);
    if (isLoopbackHost(wsHost)) {
      throw new Error(
        "Use your Mac LAN IP (not localhost). Example: ws://192.168.1.140:8787/ws"
      );
    }

    const streamId = await getStreamId(sourceTab.id);

    const params = new URLSearchParams({
      ws: wsUrl,
      room: roomId,
      sourceTabId: String(sourceTab.id),
      sourceTitle: sourceTab.title || "Selected Tab",
      streamId
    });

    await chrome.tabs.create({
      url: chrome.runtime.getURL(`caster.html?${params.toString()}`)
    });

    status(`Controller opened for "${sourceTab.title || "selected tab"}"`);
  } catch (err) {
    status(err.message || "Failed to start casting", true);
  } finally {
    setStartBusy(false);
  }
});

loadState();
