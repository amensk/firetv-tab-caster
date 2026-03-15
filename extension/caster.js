const params = new URLSearchParams(window.location.search);
const wsUrl = params.get("ws");
const room = params.get("room");
const streamId = params.get("streamId");
const sourceTitle = params.get("sourceTitle") || "Selected Tab";

const TARGET_WIDTH = 960;
const TARGET_HEIGHT = 540;
const TARGET_FPS = 20;
const MAX_VIDEO_BITRATE = 1_200_000;
const MAX_AUDIO_BITRATE = 64_000;

const metaEl = document.getElementById("meta");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("localPreview");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");

metaEl.textContent = `Room: ${room || "N/A"} | Source: ${sourceTitle} | Signaling: ${wsUrl || "N/A"}`;

let ws;
let pc;
let tabStream;
let connected = false;
let isStarting = false;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.style.color = isError ? "#b42318" : "#114b5f";
}

function send(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildAvConstraints(id) {
  return {
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: id
      }
    },
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: id,
        maxFrameRate: TARGET_FPS,
        maxWidth: TARGET_WIDTH,
        maxHeight: TARGET_HEIGHT
      }
    }
  };
}

function buildVideoOnlyConstraints(id) {
  return {
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: id,
        maxFrameRate: TARGET_FPS,
        maxWidth: TARGET_WIDTH,
        maxHeight: TARGET_HEIGHT
      }
    }
  };
}

async function getCapturedTabStream(id) {
  try {
    return await navigator.mediaDevices.getUserMedia(buildAvConstraints(id));
  } catch (err) {
    setStatus(`Audio capture unavailable, using video-only (${err.message})`);
    return navigator.mediaDevices.getUserMedia(buildVideoOnlyConstraints(id));
  }
}

function closePeer() {
  if (pc) {
    pc.onicecandidate = null;
    pc.onconnectionstatechange = null;
    pc.close();
    pc = null;
  }
}

function stopTabStream() {
  if (tabStream) {
    for (const track of tabStream.getTracks()) {
      track.stop();
    }
    tabStream = null;
  }
  previewEl.srcObject = null;
}

function ensurePeer() {
  if (pc) return pc;
  const peer = new RTCPeerConnection({ iceServers: [] });

  for (const track of tabStream.getTracks()) {
    if (track.kind === "video") {
      track.contentHint = "motion";
    }

    const sender = peer.addTrack(track, tabStream);
    tuneSender(sender, track.kind).catch(() => {});
  }

  peer.onicecandidate = (event) => {
    if (event.candidate) {
      send({ type: "candidate", candidate: event.candidate });
    }
  };

  peer.onconnectionstatechange = () => {
    const state = peer.connectionState;
    if (state === "connected") {
      setStatus("Streaming to Fire TV");
    } else if (state === "disconnected" || state === "failed") {
      setStatus(`Peer connection ${state}`, true);
    }
  };

  pc = peer;
  return peer;
}

async function tuneSender(sender, kind) {
  const params = sender.getParameters();
  params.encodings = params.encodings && params.encodings.length ? params.encodings : [{}];
  params.degradationPreference = "maintain-framerate";

  if (kind === "video") {
    params.encodings[0].maxBitrate = MAX_VIDEO_BITRATE;
    params.encodings[0].maxFramerate = TARGET_FPS;
  }
  if (kind === "audio") {
    params.encodings[0].maxBitrate = MAX_AUDIO_BITRATE;
  }

  await sender.setParameters(params);
}

async function createAndSendOffer() {
  const peer = ensurePeer();
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  send({ type: "offer", sdp: peer.localDescription });
  setStatus("Offer sent. Waiting for Fire TV answer...");
}

function connectSocket() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      send({ type: "join", room, role: "sender" });
      resolve();
    };

    ws.onerror = () => {
      reject(new Error("Failed to connect to signaling server"));
    };

    ws.onclose = () => {
      connected = false;
      setStatus("Signaling disconnected", true);
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_err) {
        return;
      }

      try {
        if (msg.type === "joined") {
          connected = true;
          setStatus("Connected. Waiting for Fire TV receiver...");
          if (msg.hasPeer) {
            await createAndSendOffer();
          }
        } else if (msg.type === "peer-joined") {
          if (connected) {
            await createAndSendOffer();
          }
        } else if (msg.type === "answer" && msg.sdp) {
          if (!pc) return;
          await pc.setRemoteDescription(msg.sdp);
          setStatus("Connected. Streaming started.");
        } else if (msg.type === "candidate" && msg.candidate) {
          if (!pc) return;
          await pc.addIceCandidate(msg.candidate);
        } else if (msg.type === "peer-left") {
          setStatus("Receiver disconnected. Waiting for reconnection...");
          closePeer();
        } else if (msg.type === "error") {
          setStatus(`Server error: ${msg.message}`, true);
        }
      } catch (err) {
        setStatus(`Error: ${err.message}`, true);
      }
    };
  });
}

async function startStreaming() {
  if (isStarting) return;

  if (!wsUrl || !room || !streamId) {
    setStatus("Missing ws, room, or streamId", true);
    return;
  }
  if (tabStream) {
    setStatus("Already streaming");
    return;
  }

  try {
    isStarting = true;
    startBtn.disabled = true;

    setStatus("Capturing tab...");
    tabStream = await getCapturedTabStream(streamId);
    previewEl.srcObject = tabStream;
    previewEl.play().catch(() => {});

    for (const track of tabStream.getTracks()) {
      track.addEventListener("ended", () => {
        setStatus("Source tab stream ended", true);
      });
    }

    setStatus("Connecting signaling...");
    await connectSocket();
  } catch (err) {
    setStatus(err.message || "Unable to start streaming", true);
    stopStreaming();
  } finally {
    isStarting = false;
    startBtn.disabled = false;
  }
}

function stopStreaming() {
  send({ type: "leave" });
  if (ws) {
    ws.close();
    ws = null;
  }
  closePeer();
  stopTabStream();
  connected = false;
  isStarting = false;
  startBtn.disabled = false;
  setStatus("Stopped");
}

startBtn.addEventListener("click", startStreaming);
stopBtn.addEventListener("click", stopStreaming);
window.addEventListener("beforeunload", stopStreaming);

setStatus("Auto-starting cast controller...");
startStreaming();
