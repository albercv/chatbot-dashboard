# WhatsApp Bot para Raspberry Pi 🤖

Bot de WhatsApp automatizado diseñado específicamente para ejecutarse en Raspberry Pi, con capacidades de procesamiento de mensajes, respuestas automáticas y comandos del sistema.

## 📋 Características

- ✅ **Conexión automática** a WhatsApp Web
- 🔄 **Reconexión automática** en caso de desconexión
- 💬 **Procesamiento inteligente** de mensajes con múltiples estrategias
- 🎯 **Respuestas automáticas** personalizables
- 📊 **Comandos del sistema** para monitoreo
- 🛡️ **Manejo robusto de errores**
- 📈 **Estadísticas de uso** en tiempo real
- 🔧 **Configuración flexible**

## 🚀 Instalación Rápida

### Prerrequisitos

- **Node.js** v16 o superior
- **npm** v8 o superior
- **Chromium** o **Google Chrome**
- **Raspberry Pi** con Raspberry Pi OS (recomendado)

### 1. Clonar el repositorio

```bash
git clone <repository-url>
cd whatsapp-bot
```

### 2. Instalar dependencias

```bash
npm install
```

### 3. Configurar el bot

Edita el archivo `src/config/config.js` con tu configuración:

```javascript
module.exports = {
  whatsapp: {
    clientId: 'whatsapp-bot-rpi',
    // Otras configuraciones...
  },
  // Más configuraciones...
};
```

### 4. Ejecutar el bot

```bash
npm start
```

## 📱 Primera Configuración

1. **Ejecuta el bot** con `npm start`
2. **Escanea el código QR** que aparece en la terminal con tu WhatsApp
3. **¡Listo!** El bot estará conectado y funcionando

## 🛠️ Comandos Disponibles

### Desarrollo
```bash
npm start          # Iniciar el bot
npm test           # Ejecutar tests
npm run test:coverage  # Tests con cobertura
npm run dev        # Modo desarrollo (con nodemon)
```

### Producción
```bash
npm run deploy     # Desplegar en Raspberry Pi
sudo systemctl start whatsapp-bot    # Iniciar servicio
sudo systemctl stop whatsapp-bot     # Detener servicio
sudo systemctl status whatsapp-bot   # Ver estado del servicio
```

## 💬 Comandos del Bot

El bot responde a los siguientes comandos en WhatsApp:

- `!estado` - Muestra el estado del sistema
- `!ayuda` - Muestra la lista de comandos disponibles
- `!hola` - Saludo personalizado
- `!info` - Información del bot

## 🔧 Configuración Avanzada

### Archivo de Configuración

El archivo `src/config/config.js` contiene todas las configuraciones:

```javascript
module.exports = {
  whatsapp: {
    clientId: 'whatsapp-bot-rpi',
    puppeteerOptions: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--single-process',
        '--disable-gpu'
      ]
    }
  },
  api: {
    baseUrl: 'https://api.ejemplo.com',
    timeout: 10000
  },
  messages: {
    greeting: '¡Hola! Soy tu bot de WhatsApp 🤖',
    help: 'Comandos disponibles: !estado, !ayuda, !hola, !info'
  }
};
```

### Variables de Entorno

Puedes usar variables de entorno para configuración sensible:

```bash
export WHATSAPP_CLIENT_ID="mi-bot-personalizado"
export API_BASE_URL="https://mi-api.com"
```

## 🚀 Despliegue en Raspberry Pi

### Instalación Automática

```bash
# Ejecutar script de instalación
chmod +x deploy/install.sh
sudo ./deploy/install.sh
```

### Instalación Manual

1. **Copiar archivos** al Raspberry Pi:
```bash
scp -r . pi@raspberry-pi-ip:/home/pi/whatsapp-bot/
```

2. **Instalar como servicio systemd**:
```bash
sudo cp deploy/whatsapp-bot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable whatsapp-bot
sudo systemctl start whatsapp-bot
```

3. **Verificar estado**:
```bash
sudo systemctl status whatsapp-bot
sudo journalctl -u whatsapp-bot -f
```

## 📊 Monitoreo y Logs

### Ver logs en tiempo real
```bash
sudo journalctl -u whatsapp-bot -f
```

### Ver estadísticas
```bash
# Envía !estado al bot por WhatsApp
# O consulta directamente:
curl http://localhost:3000/status  # Si tienes API habilitada
```

## 🔍 Solución de Problemas

### El bot no se conecta

1. **Verificar Chromium**:
```bash
which chromium-browser
# o
which google-chrome
```

2. **Verificar permisos**:
```bash
sudo chown -R pi:pi /home/pi/whatsapp-bot/
chmod +x /home/pi/whatsapp-bot/index.js
```

3. **Verificar logs**:
```bash
sudo journalctl -u whatsapp-bot --since "1 hour ago"
```

### Problemas de memoria en Raspberry Pi

Añade estas opciones en la configuración:

```javascript
puppeteerOptions: {
  args: [
    '--memory-pressure-off',
    '--max_old_space_size=512',
    '--disable-dev-shm-usage'
  ]
}
```

### El código QR no aparece

1. **Verificar terminal**:
```bash
export TERM=xterm-256color
npm start
```

2. **Usar modo headless**:
```bash
export DISPLAY=:0
npm start
```

## 🏗️ Arquitectura del Proyecto

```
whatsapp-bot/
├── src/
│   ├── config/          # Configuraciones
│   ├── managers/        # Gestores principales
│   │   ├── WhatsAppManager.js    # Gestión de WhatsApp
│   │   └── MessageManager.js     # Procesamiento de mensajes
│   └── services/        # Servicios externos
│       └── ApiService.js         # Cliente API
├── tests/               # Tests unitarios
├── deploy/              # Scripts de despliegue
├── coverage/            # Reportes de cobertura
└── index.js            # Punto de entrada
```

## 🧪 Testing

El proyecto incluye tests exhaustivos con >77% de cobertura:

```bash
npm test                 # Ejecutar todos los tests
npm run test:coverage    # Tests con reporte de cobertura
npm test -- --watch     # Modo watch para desarrollo
```

## 📈 Estadísticas y Métricas

El bot recopila automáticamente:

- ✅ **Mensajes procesados**
- ⏱️ **Tiempo de actividad**
- 🔄 **Intentos de reconexión**
- 💾 **Uso de memoria**
- 📊 **Promedio de mensajes por minuto**

## 🤝 Contribuir

1. Fork el proyecto
2. Crea una rama para tu feature (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add some AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## 📄 Licencia

Este proyecto está bajo la Licencia MIT. Ver `LICENSE` para más detalles.

## 🆘 Soporte

- 📧 **Email**: soporte@ejemplo.com
- 🐛 **Issues**: [GitHub Issues](https://github.com/usuario/whatsapp-bot/issues)
- 📖 **Wiki**: [Documentación completa](https://github.com/usuario/whatsapp-bot/wiki)

## 🔄 Changelog

### v1.0.0 (Actual)
- ✅ Conexión inicial a WhatsApp Web
- ✅ Procesamiento básico de mensajes
- ✅ Comandos del sistema
- ✅ Despliegue en Raspberry Pi
- ✅ Tests unitarios con >77% cobertura

---

**¡Hecho con ❤️ para la comunidad Raspberry Pi!** 🍓