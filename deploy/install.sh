#!/bin/bash

# Script de instalación para WhatsApp Bot en Raspberry Pi
# Ejecutar con: bash deploy/install.sh

set -e

echo "🚀 Instalando WhatsApp Bot en Raspberry Pi..."

# Colores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Función para logging
log_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Verificar que estamos en Raspberry Pi
if ! grep -q "Raspberry Pi" /proc/device-tree/model 2>/dev/null; then
    log_warn "No se detectó Raspberry Pi. Continuando de todas formas..."
fi

# Actualizar sistema
log_info "Actualizando sistema..."
sudo apt update && sudo apt upgrade -y

# Instalar dependencias del sistema
log_info "Instalando dependencias del sistema..."
sudo apt install -y \
    nodejs \
    npm \
    chromium \
    git \
    curl \
    wget \
    unzip

# Verificar versión de Node.js
NODE_VERSION=$(node --version | cut -d'v' -f2)
REQUIRED_VERSION="16.0.0"

if [ "$(printf '%s\n' "$REQUIRED_VERSION" "$NODE_VERSION" | sort -V | head -n1)" != "$REQUIRED_VERSION" ]; then
    log_error "Node.js versión $REQUIRED_VERSION o superior requerida. Versión actual: $NODE_VERSION"
    exit 1
fi

log_info "Node.js versión: $NODE_VERSION ✅"

# Instalar dependencias de Node.js
log_info "Instalando dependencias de Node.js..."
npm install --production --no-optional

# Crear directorio para datos de WhatsApp
log_info "Creando directorios necesarios..."
mkdir -p .wwebjs_auth
chmod 755 .wwebjs_auth

# Configurar servicio systemd
log_info "Configurando servicio systemd..."
sudo cp deploy/whatsapp-bot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable whatsapp-bot

# Configurar permisos
log_info "Configurando permisos..."
sudo chown -R pi:pi /home/pi/whatsapp-bot
chmod +x index.js

# Optimizaciones para Raspberry Pi
log_info "Aplicando optimizaciones para Raspberry Pi..."

# Configurar swap si es necesario
SWAP_SIZE=$(free -m | awk '/^Swap:/ {print $2}')
if [ "$SWAP_SIZE" -lt 1024 ]; then
    log_warn "Swap menor a 1GB detectado. Considera aumentar el swap para mejor rendimiento."
fi

# Configurar límites de memoria
echo "vm.swappiness=10" | sudo tee -a /etc/sysctl.conf
echo "vm.vfs_cache_pressure=50" | sudo tee -a /etc/sysctl.conf

# Crear script de inicio rápido
log_info "Creando scripts de utilidad..."
cat > start.sh << 'EOF'
#!/bin/bash
echo "🚀 Iniciando WhatsApp Bot..."
sudo systemctl start whatsapp-bot
sudo systemctl status whatsapp-bot --no-pager
EOF

cat > stop.sh << 'EOF'
#!/bin/bash
echo "🛑 Deteniendo WhatsApp Bot..."
sudo systemctl stop whatsapp-bot
echo "✅ Bot detenido"
EOF

cat > status.sh << 'EOF'
#!/bin/bash
echo "📊 Estado del WhatsApp Bot:"
sudo systemctl status whatsapp-bot --no-pager
echo ""
echo "📋 Últimos logs:"
sudo journalctl -u whatsapp-bot -n 20 --no-pager
EOF

chmod +x start.sh stop.sh status.sh

# Verificar instalación
log_info "Verificando instalación..."
if systemctl is-enabled whatsapp-bot >/dev/null 2>&1; then
    log_info "✅ Servicio configurado correctamente"
else
    log_error "❌ Error configurando servicio"
    exit 1
fi

# Mostrar información final
echo ""
echo "🎉 ¡Instalación completada!"
echo ""
echo "📋 Comandos útiles:"
echo "  • Iniciar bot:     ./start.sh"
echo "  • Detener bot:     ./stop.sh"
echo "  • Ver estado:      ./status.sh"
echo "  • Ver logs:        sudo journalctl -u whatsapp-bot -f"
echo ""
echo "🔧 Para iniciar el bot:"
echo "  sudo systemctl start whatsapp-bot"
echo ""
echo "📱 El bot mostrará un código QR que debes escanear con WhatsApp"
echo "   Para ver el QR: sudo journalctl -u whatsapp-bot -f"
echo ""
log_warn "IMPORTANTE: Asegúrate de escanear el código QR en los primeros 20 segundos"