class WebSocketManager {
    constructor() {
        this.ws = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000;
        this.messageQueue = [];
        this.eventListeners = {};
        this.isConnecting = false;
        this.isConnected = false;
        this.heartbeatInterval = null;
        this.heartbeatTimeout = null;
        this.connectionStartTime = null;
    }

    // Connect to WebSocket server
    connect(url) {
        if (this.isConnecting || this.isConnected) {
            console.log('WebSocket already connecting or connected');
            return Promise.resolve();
        }

        return new Promise((resolve, reject) => {
            try {
                this.isConnecting = true;
                this.connectionStartTime = Date.now();

                // Use given URL or generate one
                const wsUrl = url || this.getWebSocketUrl();
                console.log('Connecting to WebSocket:', wsUrl);

                this.ws = new WebSocket(wsUrl);

                this.ws.onopen = (event) => {
                    const connectionTime = Date.now() - this.connectionStartTime;
                    console.log(`WebSocket connected in ${connectionTime}ms`);

                    this.isConnecting = false;
                    this.isConnected = true;
                    this.reconnectAttempts = 0;

                    // Start heartbeat
                    this.startHeartbeat();

                    // Send queued messages
                    this.processMessageQueue();

                    // Emit connected event
                    this.emit('connected', event);
                    resolve();
                };

                this.ws.onmessage = (event) => {
                    try {
                        const data = JSON.parse(event.data);
                        this.handleMessage(data);
                    } catch (error) {
                        console.error('Error parsing WebSocket message:', error, 'Raw data:', event.data);
                        this.emit('error', { type: 'parse_error', error, rawData: event.data });
                    }
                };

                this.ws.onclose = (event) => {
                    console.log('WebSocket connection closed:', {
                        code: event.code,
                        reason: event.reason,
                        wasClean: event.wasClean
                    });

                    this.isConnecting = false;
                    this.isConnected = false;
                    this.stopHeartbeat();

                    this.emit('disconnected', event);

                    if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnectAttempts) {
                        console.log('Connection lost unexpectedly, attempting reconnection...');
                        this.attemptReconnection();
                    } else if (this.reconnectAttempts >= this.maxReconnectAttempts) {
                        console.error('Maximum reconnection attempts reached');
                        this.emit('maxReconnectAttempts');
                    }
                };

                this.ws.onerror = (error) => {
                    console.error('WebSocket error:', error);
                    this.isConnecting = false;

                    const errorInfo = {
                        type: 'connection_error',
                        error: error,
                        reconnectAttempt: this.reconnectAttempts,
                        timestamp: new Date().toISOString()
                    };

                    this.emit('error', errorInfo);

                    if (this.reconnectAttempts === 0) {
                        reject(new Error(`WebSocket connection failed: ${error.message || 'Unknown error'}`));
                    }
                };

                const timeoutId = setTimeout(() => {
                    if (this.isConnecting) {
                        console.error('WebSocket connection timeout after 10 seconds');
                        const timeoutError = new Error(`Connection timeout: Unable to connect to ${wsUrl}`);

                        if (this.ws) {
                            this.ws.close();
                        }

                        this.isConnecting = false;
                        reject(timeoutError);
                    }
                }, 10000);

                this.ws.addEventListener('open', () => clearTimeout(timeoutId));

            } catch (error) {
                console.error('Error creating WebSocket connection:', error);
                this.isConnecting = false;
                reject(error);
            }
        });
    }

    // 🌍 Get WebSocket URL (works locally + globally on Render)
    getWebSocketUrl() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

        // ✅ Local development
        if (window.location.hostname === 'localhost') {
            return `${protocol}//localhost:3000`;
        }

        // ✅ Production (Render deployment)
        return `wss://watch-together-zeye.onrender.com`;
    }

    // Send message
    send(data) {
        const message = typeof data === 'string' ? data : JSON.stringify(data);

        if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
                this.ws.send(message);
                console.log('Sent message:', data.type || 'unknown');
                return true;
            } catch (error) {
                console.error('Error sending WebSocket message:', error);
                this.queueMessage(message);
                return false;
            }
        } else {
            console.log('WebSocket not ready, queueing message:', data.type || 'unknown');
            this.queueMessage(message);

            if (!this.isConnecting && !this.isConnected) {
                this.attemptReconnection();
            }

            return false;
        }
    }

    queueMessage(message) {
        this.messageQueue.push({
            data: message,
            timestamp: Date.now()
        });

        if (this.messageQueue.length > 100) {
            this.messageQueue.shift();
            console.warn('Message queue full, dropping oldest message');
        }
    }

    processMessageQueue() {
        if (!this.isConnected) return;

        let processed = 0;
        const maxProcessed = 50;

        while (this.messageQueue.length > 0 && processed < maxProcessed && this.isConnected) {
            const queuedMessage = this.messageQueue.shift();

            if (Date.now() - queuedMessage.timestamp > 30000) {
                console.warn('Skipping old queued message');
                continue;
            }

            try {
                this.ws.send(queuedMessage.data);
                processed++;
            } catch (error) {
                console.error('Error sending queued message:', error);
                this.messageQueue.unshift(queuedMessage);
                break;
            }
        }

        if (processed > 0) {
            console.log(`Processed ${processed} queued messages`);
        }

        if (this.messageQueue.length > 0) {
            console.log(`${this.messageQueue.length} messages remain in queue`);
        }
    }

    handleMessage(data) {
        if (!data || typeof data !== 'object') {
            console.error('Invalid message format received:', data);
            return;
        }

        const { type, ...payload } = data;

        switch (type) {
            case 'connected':
                console.log('Server confirmed connection:', payload.message);
                break;
            case 'pong':
                this.handlePong();
                break;
            case 'error':
                console.error('Server error:', payload.message);
                this.emit('error', { type: 'server_error', ...payload });
                break;
            default:
                this.emit('message', data);
                this.emit(type, payload);
                break;
        }
    }

    startHeartbeat() {
        this.stopHeartbeat();

        this.heartbeatInterval = setInterval(() => {
            if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.send({ type: 'ping', timestamp: Date.now() });

                this.heartbeatTimeout = setTimeout(() => {
                    console.error('Heartbeat timeout - connection appears lost');
                    if (this.ws) {
                        this.ws.close(1006, 'Heartbeat timeout');
                    }
                }, 5000);
            }
        }, 30000);

        console.log('Heartbeat started');
    }

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
            console.log('Heartbeat stopped');
        }

        if (this.heartbeatTimeout) {
            clearTimeout(this.heartbeatTimeout);
            this.heartbeatTimeout = null;
        }
    }

    handlePong() {
        if (this.heartbeatTimeout) {
            clearTimeout(this.heartbeatTimeout);
            this.heartbeatTimeout = null;
        }
        console.log('Heartbeat pong received');
    }

    attemptReconnection() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('Maximum reconnection attempts reached');
            this.emit('maxReconnectAttempts');
            return;
        }

        if (this.isConnecting) {
            console.log('Already attempting to reconnect');
            return;
        }

        this.reconnectAttempts++;
        const delay = Math.min(
            this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1),
            30000
        );

        console.log(`Attempting reconnection ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms`);

        this.emit('reconnecting', {
            attempt: this.reconnectAttempts,
            maxAttempts: this.maxReconnectAttempts,
            delay: delay
        });

        setTimeout(() => {
            if (!this.isConnected && !this.isConnecting) {
                console.log('Starting reconnection attempt...');
                this.connect().catch((error) => {
                    console.error(`Reconnection attempt ${this.reconnectAttempts} failed:`, error);

                    if (this.reconnectAttempts < this.maxReconnectAttempts) {
                        this.attemptReconnection();
                    }
                });
            } else {
                console.log('Reconnection cancelled - already connected or connecting');
            }
        }, delay);
    }

    disconnect(reason = 'Client disconnect') {
        console.log('Disconnecting WebSocket:', reason);

        this.stopHeartbeat();

        if (this.ws && this.ws.readyState !== WebSocket.CLOSED) {
            this.ws.close(1000, reason);
        }

        this.ws = null;
        this.isConnected = false;
        this.isConnecting = false;
        this.messageQueue = [];
        this.reconnectAttempts = 0;
    }

    on(eventType, callback) {
        if (!this.eventListeners[eventType]) {
            this.eventListeners[eventType] = [];
        }
        this.eventListeners[eventType].push(callback);
        console.log(`Added listener for ${eventType}, total: ${this.eventListeners[eventType].length}`);
    }

    off(eventType, callback) {
        if (this.eventListeners[eventType]) {
            const index = this.eventListeners[eventType].indexOf(callback);
            if (index > -1) {
                this.eventListeners[eventType].splice(index, 1);
                console.log(`Removed listener for ${eventType}`);
            }
        }
    }

    emit(eventType, data) {
        if (this.eventListeners[eventType]) {
            console.log(`Emitting ${eventType} to ${this.eventListeners[eventType].length} listeners`);

            this.eventListeners[eventType].forEach((callback, index) => {
                try {
                    callback(data);
                } catch (error) {
                    console.error(`Error in event listener ${index} for ${eventType}:`, error);
                }
            });
        } else {
            console.log(`No listeners for event: ${eventType}`);
        }
    }

    getConnectionState() {
        if (!this.ws) {
            return {
                state: 'disconnected',
                readyState: null,
                isConnecting: this.isConnecting,
                reconnectAttempts: this.reconnectAttempts
            };
        }

        const stateMap = {
            [WebSocket.CONNECTING]: 'connecting',
            [WebSocket.OPEN]: 'connected',
            [WebSocket.CLOSING]: 'closing',
            [WebSocket.CLOSED]: 'disconnected'
        };

        return {
            state: stateMap[this.ws.readyState] || 'unknown',
            readyState: this.ws.readyState,
            isConnecting: this.isConnecting,
            isConnected: this.isConnected,
            reconnectAttempts: this.reconnectAttempts,
            queueSize: this.messageQueue.length
        };
    }

    isConnectionReady() {
        return this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }

    getStats() {
        return {
            isConnected: this.isConnected,
            isConnecting: this.isConnecting,
            reconnectAttempts: this.reconnectAttempts,
            maxReconnectAttempts: this.maxReconnectAttempts,
            queuedMessages: this.messageQueue.length,
            connectionState: this.getConnectionState(),
            hasHeartbeat: !!this.heartbeatInterval
        };
    }

    reconnect() {
        console.log('Manual reconnection triggered');

        if (this.isConnected || this.isConnecting) {
            console.log('Already connected or connecting');
            return Promise.resolve();
        }

        this.reconnectAttempts = 0;
        return this.connect();
    }
}

// Export for use
if (typeof module !== 'undefined' && module.exports) {
    module.exports = WebSocketManager;
} else if (typeof window !== 'undefined') {
    window.WebSocketManager = WebSocketManager;
}
