const params = new URLSearchParams(window.location.search);
const room = params.get("room") || "demo";
const wsParam = params.get("ws");

const roomLabel = document.getElementById("roomLabel");
const statusEl = document.getElementById("status");
const remoteVideo = document.getElementById("remoteVideo");
const fullscreenBtn = document.getElementById("fullscreenBtn");

roomLabel.textContent = `Room: ${room}`;

function status(text) {
  statusEl.textContent = text;
}

const wsUrl = wsParam || `ws://${window.location.host}/ws`;

let ws;
let pc;

function send(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function closePeer() {
  if (pc) {
    pc.ontrack = null;
    pc.onicecandidate = null;
    pc.onconnectionstatechange = null;
    pc.close();
    pc = null;
  }
}

function ensurePeer() {
  if (pc) return pc;
  pc = new RTCPeerConnection({ iceServers: [] });

  pc.ontrack = (event) => {
    const [stream] = event.streams;
    if (event.receiver && "playoutDelayHint" in event.receiver) {
      event.receiver.playoutDelayHint = 0;
    }
    remoteVideo.srcObject = stream;
    remoteVideo.play().catch(() => {});
    status("Streaming");
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      send({ type: "candidate", candidate: event.candidate });
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
      status(`Connection ${pc.connectionState}`);
    }
  };

  return pc;
}

function connect() {
  status("Connecting to signaling server…");
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    status("Connected, waiting for sender…");
    send({ type: "join", room, role: "receiver" });
  };

  ws.onmessage = async (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (_err) {
      return;
    }

    try {
      if (msg.type === "offer" && msg.sdp) {
        const peer = ensurePeer();
        await peer.setRemoteDescription(msg.sdp);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        send({ type: "answer", sdp: peer.localDescription });
        status("Offer received, connecting…");
      } else if (msg.type === "candidate" && msg.candidate) {
        if (pc) {
          await pc.addIceCandidate(msg.candidate);
        }
      } else if (msg.type === "peer-left") {
        status("Sender disconnected");
        closePeer();
        remoteVideo.srcObject = null;
      } else if (msg.type === "error") {
        status(`Error: ${msg.message}`);
      }
    } catch (err) {
      status(`Error: ${err.message}`);
    }
  };

  ws.onclose = () => {
    status("Signaling disconnected. Retrying in 2s…");
    setTimeout(connect, 2000);
  };
}

fullscreenBtn.addEventListener("click", () => {
  const root = document.documentElement;
  if (root.requestFullscreen) {
    root.requestFullscreen();
  }
});

connect();
