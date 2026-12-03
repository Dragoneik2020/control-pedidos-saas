# Plantilla de la app “Control de Pedidos”

Esta plantilla permite que **otra cuenta de Google** tenga su propia copia de la app,
con su propia hoja, su calendario y su configuración. No comparte datos ni claves
con tu cuenta.

## Enlaces

| Elemento | Enlace |
|---|---|
| Hoja plantilla (vacía) | https://docs.google.com/spreadsheets/d/1_LwZ7sg342vthOv2tc5M3nVlSJi36a65KDGwUUoVLJI/edit |
| Script vinculado | https://script.google.com/d/1JOsXVgxxWnisaI_fYjm8IRZr6YSGt3GxwkCrXd8XGPASL4PSogyWgl_R/edit |
| App web (solo dueño) | https://script.google.com/macros/s/AKfycbwYuXTiqexmV0B9Ia0Hf_B-PMW-1bQs3HvaD2eCR011tZ4mhtrj0FgupXI6T2c6O46wnQ/exec |

## Paso 0 — Preparar la plantilla (una sola vez, con tu cuenta)

1. Abre el enlace de **App web** con la cuenta dueña.
2. Autoriza los permisos cuando Google los pida.
3. Pulsa **“Preparar mi hoja”**.
4. Listo: la hoja plantilla queda con las pestañas **Pedidos** e **Historial**
   (encabezados y formato) y la configuración por defecto.

> Si ya ejecutaste el instalador, este paso no vuelve a aparecer: la app abre directo.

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
5. Si aparece la pantalla de bienvenida, pulsar **“Preparar mi hoja”**.
6. Entrar a **⚙️ Configuración** y ajustar:
   - Nombres de estados y mensajes de WhatsApp.
   - OpenWA (URL base, sesión y API Key) si van a enviar mensajes automáticos.
7. Opcional: **Extensiones → Apps Script → Configuración del proyecto** para cambiar
   la zona horaria (por defecto `America/Santiago`).

También se puede preparar la hoja desde el menú **🚀 Gestión de Pedidos →
Preparar hoja / Instalar** dentro de la hoja.

## Qué incluye y qué no

Incluye:
- Código del panel (`Codigo.js` + `Index.html`).
- Instalador que crea `Pedidos` e `Historial` con encabezados y formato.
- Configuración por defecto (estados, mensajes, OpenWA vacío).
- Menú en la hoja y pantalla de bienvenida.

No incluye (cada cuenta lo pone):
- Pedidos, clientes ni historial.
- Deployment / URL de app web.
- API Key de OpenWA.
- Eventos de calendario.

## Notas técnicas

- El script usa la hoja donde está vinculado; no hay ID que pegar.
- Si el script fuera independiente, el instalador crea una hoja nueva
  “Control de Pedidos” y guarda su ID en las propiedades del proyecto.
- Cada copia usa **su** calendario, **sus** cuotas de Apps Script y **sus** permisos.
- Las actualizaciones futuras de la app **no** se propagan solas: hay que volver a
  subir el código en cada copia (o pedirme el paquete actualizado).

## Archivos de esta plantilla

- `plantilla/Codigo.js` → backend + instalador.
- `plantilla/Index.html` → interfaz.
- `plantilla/appsscript.json` → manifiesto (permisos, app web).
- `plantilla/.clasp.json` → vínculo con el proyecto de Google.
- `pruebas/probar_instalacion.js` → prueba local del instalador con mocks (Node).
