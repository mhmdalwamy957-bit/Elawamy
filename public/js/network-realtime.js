const DEFAULT_REALTIME_URL = 'wss://elawamy-global-realtime.onrender.com/ws';

export function connectNetworkRealtime(user, handlers = {}) {
  let socket = null;
  let retryTimer = null;
  let heartbeatTimer = null;
  let retryAttempt = 0;
  let authenticated = false;
  let closedByUser = false;

  const setStatus = status => {
    try { handlers.onStatus?.(status); } catch (error) { console.warn('REALTIME STATUS HANDLER ERROR:', error); }
  };

  function send(payload) {
    if (!authenticated || !socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      console.warn('REALTIME SEND FAILED:', error);
      return false;
    }
  }

  function clearHeartbeat() {
    if (heartbeatTimer) window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  function scheduleReconnect() {
    if (closedByUser || retryTimer) return;
    authenticated = false;
    clearHeartbeat();
    const delay = Math.min(30000, 1000 * (2 ** Math.min(retryAttempt, 5)));
    retryAttempt += 1;
    setStatus('reconnecting');
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      openConnection();
    }, delay);
  }

  async function openConnection() {
    if (closedByUser) return;
    if (typeof WebSocket === 'undefined') {
      setStatus('unsupported');
      return;
    }

    setStatus(retryAttempt ? 'reconnecting' : 'connecting');
    let token;
    try {
      token = await user.getIdToken();
    } catch (error) {
      console.warn('REALTIME FIREBASE TOKEN ERROR:', error);
      scheduleReconnect();
      return;
    }
    if (closedByUser) return;

    const url = String(window.ELAWAMY_REALTIME_WS_URL || DEFAULT_REALTIME_URL);
    try {
      socket = new WebSocket(url);
    } catch (error) {
      console.warn('REALTIME SOCKET CREATE ERROR:', error);
      scheduleReconnect();
      return;
    }

    socket.addEventListener('open', () => {
      try {
        socket.send(JSON.stringify({ type: 'auth', token }));
      } catch (error) {
        console.warn('REALTIME AUTH SEND ERROR:', error);
        socket.close();
      }
    });

    socket.addEventListener('message', messageEvent => {
      let message;
      try {
        message = JSON.parse(String(messageEvent.data || ''));
      } catch {
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return;

      if (message.type === 'auth:ok') {
        authenticated = true;
        retryAttempt = 0;
        setStatus('connected');
        send({ type: 'presence:get' });
        clearHeartbeat();
        heartbeatTimer = window.setInterval(() => send({ type: 'ping' }), 25000);
        return;
      }
      if (message.type === 'auth:error') {
        authenticated = false;
        setStatus('authentication-error');
        socket.close();
        return;
      }
      if (message.type === 'presence:count') {
        try { handlers.onPresence?.(Math.max(0, Number(message.count) || 0)); } catch (error) { console.warn('REALTIME PRESENCE HANDLER ERROR:', error); }
        return;
      }
      if (message.type === 'signal' || message.type === 'room:signal') {
        try { handlers.onSignal?.(message); } catch (error) { console.warn('REALTIME SIGNAL HANDLER ERROR:', error); }
        return;
      }
      if (typeof message.type === 'string' && message.type.startsWith('room:')) {
        try { handlers.onRoom?.(message); } catch (error) { console.warn('REALTIME ROOM HANDLER ERROR:', error); }
        return;
      }
      if (message.type === 'error' || message.type === 'signal:error' || message.type === 'room:error') {
        try { handlers.onError?.(message); } catch (error) { console.warn('REALTIME ERROR HANDLER ERROR:', error); }
      }
    });

    socket.addEventListener('error', () => {
      if (!authenticated) setStatus('connecting');
    });
    socket.addEventListener('close', () => {
      authenticated = false;
      clearHeartbeat();
      scheduleReconnect();
    });
  }

  openConnection();

  return {
    isConnected: () => authenticated && socket?.readyState === WebSocket.OPEN,
    sendSignal: (to, kind, payload) => send({ type: 'signal', to: String(to), signal: { kind, payload } }),
    createRoom: () => send({ type: 'room:create' }),
    joinRoom: roomId => send({ type: 'room:join', roomId: String(roomId) }),
    leaveRoom: roomId => send({ type: 'room:leave', roomId: String(roomId) }),
    sendRoomSignal: (roomId, kind, payload) => send({ type: 'room:signal', roomId: String(roomId), signal: { kind, payload } }),
    close: () => {
      closedByUser = true;
      authenticated = false;
      clearHeartbeat();
      if (retryTimer) window.clearTimeout(retryTimer);
      retryTimer = null;
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'User signed out');
      setStatus('closed');
    }
  };
}
