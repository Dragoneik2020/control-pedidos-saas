# Plantilla de la app “Control de Pedidos”

Esta plantilla permite que **otra cuenta de Google** tenga su propia copia de la app,
con su propia hoja, su calendario y su configuración. No comparte datos ni claves
con tu cuenta.

## Enlaces

| Elemento | Enlace |
|---|---|
| Hoja plantilla (vacía) | https://docs.google.com/spreadsheets/d/1Rvj9hGb3P7HJn8qAlwTtJTcD1KCNL-Bxz4MFfDhpSYA/edit |
| Script vinculado | https://script.google.com/d/1kTI7ks8PCE6VPGSLyuQujFxP0F0MERkrV86FZxnkkFrjSnhcyYrPHmIw/edit |
| App web (solo dueño) | https://script.google.com/macros/s/AKfycbzl8izkeeZm_ChzAQKnGxCDC-BE4qHOFXLOOdR3lXfjjbMnKylj42tds3Vb6453ekE/exec |

## Paso 0 — Preparar la hoja plantilla (una sola vez, con tu cuenta)

1. Abre la **hoja plantilla** con tu cuenta.
2. Espera a que cargue y usa el menú **🚀 Gestión de Pedidos → Preparar hoja / Instalar**.
3. Autoriza los permisos cuando Google los pida.
4. Listo: la hoja queda con las pestañas **Pedidos** e **Historial**
   (encabezados y formato) y la configuración por defecto.

> También puedes abrir la **App web** y pegar la URL de la hoja en la pantalla de
> bienvenida. Al abrir la hoja, la app guarda sola el ID de esa hoja para el web app.

## Compartir la plantilla

En la hoja: **Compartir** → *Cualquier persona con el enlace* → **Lector**
(o comparte solo con los correos de los negocios).

Quien la reciba debe hacer **Archivo → Hacer una copia**. La copia es suya e incluye
el script vinculado, pero **no** incluye tus datos, tu configuración ni tus claves.

## Instalación en una cuenta nueva (5 minutos)

1. Abrir el enlace de la hoja y elegir **Archivo → Hacer una copia**.
2. En la copia: **Extensiones → Apps Script**.
3. **Implementar → Nueva implementación → Aplicación web**.
   - *Ejecutar como*: **Yo**
   - *Quién tiene acceso*: **Solo yo**
   - Pulsar **Implementar** y autorizar los permisos.
4. Copiar la **URL de la aplicación web** y abrirla.
5. Si aparece la pantalla de bienvenida, pegar la **URL de la hoja** (la copia) y
   pulsar **“Preparar mi hoja”**. Si ya usaste el menú de la hoja, la app abre directo.
6. Entrar a **⚙️ Configuración** y ajustar:
   - Nombres de estados y mensajes de WhatsApp.
   - OpenWA (URL base, sesión y API Key) si van a enviar mensajes automáticos.
7. Opcional: **Extensiones → Apps Script → Configuración del proyecto** para cambiar
   la zona horaria (por defecto `America/Santiago`).

## Qué incluye y qué no

Incluye:
- Código del panel (`Codigo.js` + `Index.html`).
- Instalador que crea `Pedidos` e `Historial` con encabezados y formato.
- Configuración por defecto (estados, mensajes, OpenWA vacío).
- Menú en la hoja y pantalla de bienvenida.
- Registro automático del ID de la hoja al abrirla, para que el web app sepa cuál usar.

No incluye (cada cuenta lo pone):
- Pedidos, clientes ni historial.
- Deployment / URL de app web.
- API Key de OpenWA.
- Eventos de calendario.

## Notas técnicas

- El script usa la hoja donde está vinculado. Al abrir la hoja, `onOpen` guarda su ID
  en las propiedades del proyecto; el web app (que no tiene hoja activa) lo usa.
- Si el web app se abre antes de preparar la hoja, la bienvenida pide la URL de la hoja
  y la instala ahí. No crea hojas nuevas por su cuenta.
- Cada copia usa **su** calendario, **sus** cuotas de Apps Script y **sus** permisos.
- Las actualizaciones futuras de la app **no** se propagan solas: para muchos clientes
  usa la consola de `admin/` (ver `admin/LEEME_ADMIN.md`).

## Archivos de esta plantilla

- `plantilla/Codigo.js` → backend + instalador.
- `plantilla/Index.html` → interfaz.
- `plantilla/appsscript.json` → manifiesto (permisos, app web).
- `plantilla/.clasp.json` → vínculo con el proyecto de Google.
- `pruebas/probar_instalacion.js` → pruebas locales del instalador con mocks (Node).
