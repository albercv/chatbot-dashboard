/**
 * Dashboard JavaScript - Maneja la interfaz y comunicación WebSocket
 * Implementa patrón Observer y actualización en tiempo real
 */

class WhatsAppDashboard {
    constructor() {
        this.socket = null;
        this.isConnected = false;
        this.businessHoursConfig = null;
        this.logs = [];
        this.maxLogs = 100;
        // Heartbeat para detección fiable de conexión
        this.statusHeartbeatTimer = null;
        this.lastStatusAt = null;
        // Persistencia del último estado recibido
        this.lastStatus = null;
        this.lastStatusType = null;
        this.lastStatusMessage = null;
        this.lastStatusPayload = null;
        // Intervalo de verificación de conexión
        this.connectionCheckInterval = null;
        this.initializeElements();
        this.setupEventListeners();
        this.init();
    }

    initializeElements() {
        // Status elements
        this.statusElement = document.getElementById('status');
        this.uptimeElement = document.getElementById('uptime');
        this.memoryElement = document.getElementById('memory');
        this.messagesElement = document.getElementById('messages');
        this.logsContainer = document.getElementById('logs');
        
        // Business hours elements
        this.businessHoursIndicator = document.getElementById('businessHoursIndicator');
        this.businessHoursToggle = document.getElementById('businessHoursToggle');
        this.businessHoursForm = document.getElementById('businessHoursForm');
        this.conversationsContainer = document.getElementById('conversationsContainer');
        
        // QR elements
        this.qrSection = document.getElementById('qrSection');
        this.qrCodeContainer = document.getElementById('qrContainer');
        this.reconnectButton = document.getElementById('reconnectButton');
    }

    setupEventListeners() {
        // Business hours toggle
        if (this.businessHoursToggle) {
            this.businessHoursToggle.addEventListener('change', (e) => {
                this.toggleBusinessHours(e.target.checked);
            });
        }

        // Day toggles
        const dayToggles = document.querySelectorAll('.day-toggle');
        dayToggles.forEach(toggle => {
            toggle.addEventListener('change', () => {
                this.toggleDay(toggle);
            });
        });

        // Save button
        const saveButton = document.getElementById('saveBusinessHours');
        if (saveButton) {
            saveButton.addEventListener('click', () => {
                this.saveBusinessHours();
            });
        }

        // Reset button
        const resetButton = document.getElementById('resetBusinessHours');
        if (resetButton) {
            resetButton.addEventListener('click', () => {
                this.resetBusinessHours();
            });
        }

        // Reconnect button
        if (this.reconnectButton) {
            this.reconnectButton.addEventListener('click', () => {
                this.reconnectWhatsApp();
            });
        }
    }

    init() {
        this.initializeSocket();
        this.loadInitialData();
        this.startConnectionPolling();
    }

    initializeSocket() {
        this.socket = io();
        
        // Reinicio del heartbeat al conectar
        this.socket.on('connect', () => {
            this.isConnected = true;
            this.addLog('info', 'Conectado al servidor');
            this.resetStatusHeartbeat();
        });

        this.socket.on('disconnect', () => {
            this.isConnected = false;
            this.addLog('warning', 'Desconectado del servidor');
            // Al desconectar, asumimos desconexión de WhatsApp
            this.updateConnectionStatus('disconnected', 'disconnected', 'Servidor desconectado');
            this.updateConnectionIndicator('disconnected', 'Servidor desconectado');
            this.showQRSection();
            this.showQRPlaceholder();
        });

        // Actualizaciones de estado desde el servidor
        this.socket.on('status', (data) => {
            this.lastStatusAt = Date.now();
            this.handleStatusUpdate(data);
            this.resetStatusHeartbeat();
        });

        // QR directo por socket
        this.socket.on('qr', (qr) => {
            this.updateQRCode(qr);
            this.showQRSection();
        });

        // Horarios comerciales actualizados desde el servidor
        this.socket.on('business-hours-updated', (config) => {
            this.setBusinessHoursConfig(config);
            // Recalcular inmediatamente el estado en base al nuevo horario
            fetch('/api/status')
                .then(res => res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)))
                .then(data => this.handleStatusUpdate(data))
                .catch(err => this.addLog('warning', 'No se pudo refrescar estado tras cambio de horario: ' + err.message));
        });

        this.socket.on('ready', () => {
            this.addLog('success', 'WhatsApp conectado y listo');
        });

        this.socket.on('disconnected', () => {
            this.addLog('warning', 'WhatsApp desconectado');
            this.updateConnectionStatus('disconnected', 'disconnected', 'WhatsApp desconectado');
            this.updateConnectionIndicator('disconnected', 'WhatsApp desconectado');
            this.showQRSection();
            this.showQRPlaceholder();
        });

        this.socket.on('error', (error) => {
            this.addLog('error', 'Error en conexión: ' + (error.message || error));
        });
    }

    resetStatusHeartbeat() {
        if (this.statusHeartbeatTimer) {
            clearTimeout(this.statusHeartbeatTimer);
        }
        // Si en 30s no llegan estados, asumimos desconectado
        this.statusHeartbeatTimer = setTimeout(() => {
            this.addLog('warning', 'Sin actualización de estado');
            if (this.lastStatusType !== 'connected' && this.lastStatusType !== 'connected_limited') {
                this.updateConnectionStatus('disconnected', 'disconnected', 'Desconectado - Error Verificando Conexión');
                this.updateConnectionIndicator('disconnected', 'Desconectado - Error Verificando Conexión');
                this.showQRSection();
                this.showQRPlaceholder();
            } else {
                // Mantener UI conectada; limpiar QR si estuviera
                this.hideQRCode();
            }
        }, 30000);
    }

    startConnectionPolling() {
        if (this.connectionCheckInterval) {
            clearInterval(this.connectionCheckInterval);
        }
        // Verificación cada 10s
        this.connectionCheckInterval = setInterval(async () => {
            try {
                const res = await fetch('/api/connection-check');
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const data = await res.json();

                if (data && typeof data.connected === 'boolean') {
                    if (data.connected) {
                        // Estado conectado, ocultamos QR si está visible (pero mantenemos la sección y el botón)
                        this.updateConnectionIndicator('connected', 'Conectado');
                        this.hideQRCode();
                    } else {
                        // Si tenemos estado conectado por socket, no sobrescribir por un false puntual
                        if (this.lastStatusType === 'connected' || this.lastStatusType === 'connected_limited') {
                            this.updateConnectionIndicator('connected', 'Conectado');
                            this.hideQRCode();
                        } else {
                            // Estado desconectado, mostramos sección de reconexión
                            this.updateConnectionStatus('disconnected', 'disconnected', 'No conectado');
                            this.updateConnectionIndicator('disconnected', 'No conectado');
                            this.showQRSection();
                            // Mostrar placeholder si no hay QR actual
                            if (!this.qrCodeContainer || !this.qrCodeContainer.querySelector('img')) {
                                this.showQRPlaceholder();
                            }
                        }
                    }
                }
            } catch (err) {
                // Si falla la comprobación, no sobrescribir estado conectado
                this.addLog('warning', 'Error comprobando conexión');
                if (this.lastStatusType !== 'connected' && this.lastStatusType !== 'connected_limited') {
                    this.updateConnectionStatus('disconnected', 'disconnected', 'Desconectado - Error Verificando Conexión');
                    this.updateConnectionIndicator('disconnected', 'Desconectado - Error Verificando Conexión');
                    this.showQRSection();
                    if (!this.qrCodeContainer || !this.qrCodeContainer.querySelector('img')) {
                        this.showQRPlaceholder();
                    }
                } else {
                    this.updateConnectionIndicator('connected', 'Conectado');
                    this.hideQRCode();
                }
            }
        }, 10000);
    }

    async loadInitialData() {
        try {
            await this.loadBusinessHoursConfig();
            // Cargar estado inicial del servidor
            const res = await fetch('/api/status');
            if (res.ok) {
                const data = await res.json();
                this.handleStatusUpdate(data);
            } else {
                this.addLog('warning', 'No se pudo cargar el estado inicial');
            }
        } catch (error) {
            this.addLog('error', 'Error cargando datos iniciales: ' + error.message);
        }
    }

    handleStatusUpdate(data) {
        // Actualizar indicadores de estado
        const { status, statusType, statusMessage, qr, stats, timestamp } = data;
        // Persistir último estado para coherencia UI
        this.lastStatus = status;
        this.lastStatusType = statusType;
        this.lastStatusMessage = statusMessage;
        this.lastStatusPayload = data;

        if (status) {
            this.updateConnectionStatus(status, statusType, statusMessage);
        }

        // Mostrar/ocultar QR según estado
        if (statusType === 'connected' || statusType === 'connected_limited') {
            this.hideQRCode();
        } else {
            this.showQRSection();
            if (qr) {
                if (typeof qr === 'string' && qr.startsWith('data:image')) {
                    this.updateQRCode(qr);
                } else {
                    // QR crudo: solicitar imagen al servidor
                    this.refreshQR().catch(() => this.showQRPlaceholder());
                }
            } else {
                this.showQRPlaceholder();
            }
        }

        // Actualizar estadísticas si están disponibles
        if (stats) {
            this.updateStats(stats);
        }

        // Actualizar última actualización
        if (timestamp) {
            this.updateLastUpdate(timestamp);
        }
    }

    updateConnectionStatus(status, statusType, statusMessage) {
        // Actualizar texto y clases en el indicador del header
        const indicatorContainer = document.getElementById('connectionStatus');
        const statusDot = indicatorContainer ? indicatorContainer.querySelector('.status-dot') : null;
        const headerTextEl = indicatorContainer ? indicatorContainer.querySelector('.status-text') : null;

        if (statusDot) {
            statusDot.classList.remove('connected', 'connected-limited', 'disconnected', 'unknown');
            switch (statusType) {
                case 'connected':
                    statusDot.classList.add('connected');
                    break;
                case 'connected_limited':
                    statusDot.classList.add('connected-limited');
                    break;
                case 'disconnected':
                    statusDot.classList.add('disconnected');
                    break;
                default:
                    statusDot.classList.add('unknown');
            }
        }

        // Componer el texto a mostrar
        let displayText = statusMessage;
        if (!displayText || typeof displayText !== 'string') {
            switch (statusType) {
                case 'connected':
                    displayText = 'Conectado';
                    break;
                case 'connected_limited':
                    displayText = 'Conectado (limitado)';
                    break;
                case 'disconnected':
                    displayText = this._getStatusDisplayText(status || 'disconnected');
                    break;
                default:
                    displayText = this._getStatusDisplayText(statusType) || 'Desconocido';
            }
        }

        if (headerTextEl) {
            headerTextEl.textContent = displayText;
        }

        // Actualizar badge de estado en la tarjeta de conexión
        const statusBadge = document.getElementById('statusText');
        if (statusBadge) {
            statusBadge.classList.remove('connected', 'connected-limited', 'disconnected', 'connecting', 'waiting', 'qr_received', 'unknown');
            if (statusType === 'connected') {
                statusBadge.classList.add('connected');
            } else if (statusType === 'connected_limited') {
                statusBadge.classList.add('connected-limited');
            } else if (statusType === 'disconnected') {
                if (status === 'qr_received') {
                    statusBadge.classList.add('waiting', 'qr_received');
                } else if (status === 'authenticated') {
                    statusBadge.classList.add('connecting');
                } else {
                    statusBadge.classList.add('disconnected');
                }
            } else {
                statusBadge.classList.add('unknown');
            }
            statusBadge.textContent = displayText;
        }

        // Actualizar indicador de horas de negocio si corresponde
        if (this.businessHoursIndicator) {
            if (statusType === 'connected_limited') {
                this.businessHoursIndicator.classList.remove('hidden');
            } else {
                this.businessHoursIndicator.classList.add('hidden');
            }
        }
    }

    _getStatusDisplayText(status) {
        const statusMessages = {
            disconnected: 'Desconectado',
            qr_received: 'QR recibido - Escanear para conectar',
            authenticated: 'Autenticando...',
            ready: 'Conectado y listo',
            auth_failure: 'Error de autenticación - Reintentar',
            error: 'Error en conexión',
        };
        return statusMessages[status] || (status || 'Desconocido');
    }

    updateQRCode(qr) {
        if (!this.qrCodeContainer) return;
        try {
            this.qrCodeContainer.innerHTML = '';
            const img = document.createElement('img');
            img.alt = 'QR para conectar WhatsApp';
            img.src = qr.startsWith('data:image') ? qr : `data:image/png;base64,${qr}`;
            this.qrCodeContainer.appendChild(img);
            // Asegurar que la sección es visible cuando arriba un nuevo QR
            if (this.qrSection) {
                this.qrSection.classList.remove('hidden');
                this.qrSection.style.display = 'block';
            }
        } catch (e) {
            this.addLog('error', 'Error mostrando QR: ' + e.message);
        }
    }

    // [REMOVED] Duplicated updateConnectionIndicator function

    hideQRCode() {
        if (this.qrSection) {
            // Mantener la sección visible para conservar el botón de reconexión
            this.qrSection.classList.remove('hidden');
            this.qrSection.style.display = 'block';
        }
        if (this.qrCodeContainer) {
            // Limpiar cualquier QR o placeholder
            this.qrCodeContainer.innerHTML = '';
        }
    }

    showQRSection() {
        if (this.qrSection) {
            this.qrSection.classList.remove('hidden');
            this.qrSection.style.display = 'block';
        }
    }

    showQRPlaceholder() {
        if (!this.qrCodeContainer) return;
        // Si ya hay un QR visible, no sobrescribimos
        if (this.qrCodeContainer.querySelector('img')) return;
        const placeholder = document.createElement('div');
        placeholder.className = 'qr-placeholder';
        placeholder.innerHTML = `
            <p>Esperando código QR para reconectar...</p>
        `;
        this.qrCodeContainer.innerHTML = '';
        this.qrCodeContainer.appendChild(placeholder);
    }

    updateStats(stats) {
        if (!stats) return;
        if (this.messagesElement) {
            this.messagesElement.textContent = stats.totalMessages || 0;
        }
        if (this.memoryElement && stats.memoryUsage) {
            this.memoryElement.textContent = `${(stats.memoryUsage / 1024 / 1024).toFixed(2)} MB`;
        }
        if (this.uptimeElement && stats.uptime) {
            this.uptimeElement.textContent = this.formatUptime(stats.uptime);
        }
    }

    updateConversations(conversations) {
        if (!conversations || !this.conversationsContainer) return;
        this.conversationsContainer.innerHTML = '';

        conversations.forEach(conv => {
            const card = this.createConversationCard(conv);
            this.conversationsContainer.appendChild(card);
        });
    }

    createConversationCard(conversation) {
        const card = document.createElement('div');
        card.className = 'conversation-card';
        card.innerHTML = `
            <div class="conv-header">
                <div class="avatar">${this.getInitials(conversation.name)}</div>
                <div class="conv-info">
                    <h3>${conversation.name}</h3>
                    <p>${conversation.lastMessage || ''}</p>
                </div>
                <div class="conv-time">${this.getTimeAgo(conversation.timestamp)}</div>
            </div>
            <div class="conv-body">
                ${conversation.messages ? conversation.messages.map(m => `<div class="message ${m.type}">${m.text}</div>`).join('') : ''}
            </div>
        `;
        return card;
    }

    getInitials(name) {
        if (!name) return '?';
        const parts = name.split(' ');
        return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
    }

    getTimeAgo(timestamp) {
        if (!timestamp) return '';
        const diff = Date.now() - new Date(timestamp).getTime();
        const minutes = Math.floor(diff / 60000);
        if (minutes < 1) return 'Ahora';
        if (minutes < 60) return `${minutes} min`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} h`;
        const days = Math.floor(hours / 24);
        return `${days} d`;
    }

    updateBusinessHours(businessHours) {
        if (!businessHours) return;
        // Reflejar estado del toggle UI
        this.toggleBusinessHours(!!businessHours.enabled);

        // Solicitar al servidor el estado recalculado en función del horario
        // y actualizar la UI de conexión en consecuencia
        try {
            fetch('/api/status')
                .then(res => res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)))
                .then(data => {
                    this.handleStatusUpdate(data);
                })
                .catch(err => {
                    // Fallback: reutilizar último estado conocido
                    this.addLog('warning', 'No se pudo obtener el estado actualizado tras horario: ' + err.message);
                    if (this.lastStatusType) {
                        this.updateConnectionStatus(this.lastStatus, this.lastStatusType, this.lastStatusMessage);
                    }
                });
        } catch (e) {
            this.addLog('error', 'Excepción al actualizar horario: ' + e.message);
        }
    }

    updateLastUpdate(timestamp) {
        const el = document.getElementById('lastUpdate');
        if (el) {
            el.textContent = new Date(timestamp).toLocaleString();
        }
    }

    updateConnectionIndicator(statusType, statusMessage) {
        const indicatorContainer = document.getElementById('connectionStatus');
        const statusDot = indicatorContainer ? indicatorContainer.querySelector('.status-dot') : null;
        const statusTextEl = indicatorContainer ? indicatorContainer.querySelector('.status-text') : null;
        if (statusDot) {
            statusDot.classList.remove('connected', 'connected-limited', 'disconnected', 'unknown');
            switch (statusType) {
                case 'connected':
                    statusDot.classList.add('connected');
                    break;
                case 'connected_limited':
                    statusDot.classList.add('connected-limited');
                    break;
                case 'disconnected':
                    statusDot.classList.add('disconnected');
                    break;
                default:
                    statusDot.classList.add('unknown');
            }
        }
        if (statusTextEl) {
            statusTextEl.textContent = statusMessage || this._getStatusDisplayText(statusType);
        }
    }

    async restartConnection() {
        try {
            const res = await fetch('/api/restart', { method: 'POST' });
            if (res.ok) {
                this.addLog('info', 'Reinicio solicitado - Esperando nuevo QR');
                this.showQRSection();
                this.showQRPlaceholder();
            } else {
                this.addLog('error', 'Error solicitando reinicio');
            }
        } catch (err) {
            this.addLog('error', 'Excepción solicitando reinicio: ' + err.message);
        }
    }

    async refreshQR() {
        try {
            const res = await fetch('/api/qr');
            if (res.ok) {
                const data = await res.json();
                if (data.qr) {
                    this.updateQRCode(data.qr);
                } else {
                    this.showQRPlaceholder();
                }
            }
        } catch (err) {
            this.addLog('error', 'Error refrescando QR: ' + err.message);
        }
    }

    addLog(type, message) {
        this.logs.push({ type, message, timestamp: new Date().toISOString() });
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }
        this.renderLogs();
    }

    renderLogs() {
        if (!this.logsContainer) return;
        this.logsContainer.innerHTML = this.logs.map(log => `
            <div class="log ${log.type}">
                <span class="time">${new Date(log.timestamp).toLocaleTimeString()}</span>
                <span class="message">${log.message}</span>
            </div>
        `).join('');
    }

    clearLogs() {
        this.logs = [];
        this.renderLogs();
    }

    showLoading(show) {
        const loader = document.getElementById('loader');
        if (loader) {
            loader.classList.toggle('hidden', !show);
        }
    }

    formatUptime(ms) {
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        const days = Math.floor(hours / 24);
        return `${days}d ${hours % 24}h ${minutes % 60}m ${seconds % 60}s`;
    }

    toggleBusinessHours(enabled) {
        const toggle = document.getElementById('businessHoursToggle');
        if (toggle) {
            toggle.checked = enabled;
        }
    }

    toggleDay(toggle) {
        const row = toggle.closest('.day-row');
        if (row) {
            row.classList.toggle('disabled', !toggle.checked);
        }
    }

    async saveBusinessHours() {
        try {
            const formData = new FormData(this.businessHoursForm);
            const data = Object.fromEntries(formData.entries());
            // Normalizar tipos esperados por el backend
            if (typeof data.enabled !== 'undefined') {
                data.enabled = (data.enabled === 'true' || data.enabled === 'on' || data.enabled === '1' || data.enabled === true);
            } else if (this.businessHoursToggle) {
                data.enabled = !!this.businessHoursToggle.checked;
            }
            const res = await fetch('/api/business-hours', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            if (res.ok) {
                const json = await res.json();
                this.setBusinessHoursConfig(json.config || json);
                // Refrescar estado tras guardar la configuración
                try {
                    const statusRes = await fetch('/api/status');
                    if (statusRes.ok) {
                        const statusData = await statusRes.json();
                        this.handleStatusUpdate(statusData);
                    }
                } catch (e) {
                    this.addLog('warning', 'No se pudo refrescar estado tras guardar horario: ' + e.message);
                }
                this.addLog('success', 'Horario guardado correctamente');
            } else {
                this.addLog('error', 'Error guardando horario');
            }
        } catch (err) {
            this.addLog('error', 'Excepción guardando horario: ' + err.message);
        }
    }

    getBusinessHoursConfig() {
        return this.businessHoursConfig || { enabled: false, days: [] };
    }

    async loadBusinessHoursConfig() {
        try {
            const res = await fetch('/api/business-hours');
            if (res.ok) {
                const config = await res.json();
                this.setBusinessHoursConfig(config);
            }
        } catch (err) {
            this.addLog('error', 'Error cargando horario: ' + err.message);
        }
    }

    setBusinessHoursConfig(config) {
        this.businessHoursConfig = config;
        this.updateBusinessHours(config);
    }

    resetBusinessHours() {
        this.businessHoursForm.reset();
        this.addLog('info', 'Horario restablecido');
    }

    async reconnectWhatsApp() {
        // Mostrar sección QR y deshabilitar botón
        this.showQRSection();
        if (this.qrCodeContainer) {
            this.qrCodeContainer.innerHTML = '';
        }
        if (this.reconnectButton) {
            this.reconnectButton.disabled = true;
            this.reconnectButton.textContent = 'Reconectando...';
        }

        try {
            const res = await fetch('/api/restart', { method: 'POST' });
            if (res.ok) {
                this.addLog('info', 'Reinicio solicitado - Esperando nuevo QR');
                setTimeout(() => {
                    if (this.reconnectButton) {
                        this.reconnectButton.disabled = false;
                        this.reconnectButton.textContent = 'Reconectar WhatsApp';
                    }
                }, 4000);
            } else {
                this.addLog('error', 'Error solicitando reinicio');
                if (this.reconnectButton) {
                    this.reconnectButton.disabled = false;
                    this.reconnectButton.textContent = 'Reconectar WhatsApp';
                }
            }
        } catch (err) {
            this.addLog('error', 'Excepción solicitando reinicio: ' + err.message);
            if (this.reconnectButton) {
                this.reconnectButton.disabled = false;
                this.reconnectButton.textContent = 'Reconectar WhatsApp';
            }
        }
    }

    showNotification(message, type = 'info') {
        const notif = document.getElementById('notification');
        if (notif) {
            notif.className = `notification ${type}`;
            notif.textContent = message;
            notif.classList.remove('hidden');
            setTimeout(() => notif.classList.add('hidden'), 3000);
        }
    }
}

// Inicializar dashboard cuando el DOM está listo
document.addEventListener('DOMContentLoaded', () => {
    new WhatsAppDashboard();
});