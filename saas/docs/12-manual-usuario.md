# Manual de usuario (dueño de negocio)

Guía breve para usar Control de Pedidos. No necesitas tocar código.

## 1. Crear tu cuenta y entrar

1. Abre `https://pedidos.rincon-z.cl`.
2. Haz clic en **Continuar con Google** e inicia sesión con tu cuenta.
3. La primera vez, la app te llevará al alta de negocio.

> Si el acceso falla, revisa que estés usando la cuenta correcta y que el
> administrador haya habilitado el dominio de la app en Google.

## 2. Crear tu negocio

En el alta de negocio indica:

- Nombre del negocio.
- Identificador (slug): se usa en la URL `/tu-negocio`.
- Zona horaria y país (por defecto Chile).

Al crear el negocio quedas como **dueño**.

## 3. Conectar Google y la hoja de pedidos

En `/<tu-negocio>/configuracion`:

1. Pulsa **Conectar Google** y autoriza el acceso.
2. Crea o vincula la hoja de pedidos.
3. La app prepara la hoja con las pestañas `Pedidos`, `Historial` y
   `_meta` (interna). La hoja queda en tu Google Drive.

Importante:

- La hoja es la fuente de verdad de los pedidos.
- No cambies manualmente los encabezados ni la pestaña `_meta`.
- Si revocas el acceso de Google, la app dejará de leer/escribir hasta que
  vuelvas a conectar.

## 4. Registrar y gestionar pedidos

En `/<tu-negocio>/pedidos` puedes:

- Ver el listado de pedidos (activos e historial).
- Crear un pedido nuevo.
- Editar datos, estado, prioridad y si está pagado.
- Marcar como entregado o cancelar.

Campos habituales: cliente, teléfono, producto, cantidad, monto, fecha de
pedido, fecha de entrega, estado, prioridad y notas.

## 5. WhatsApp

En `/<tu-negocio>/whatsapp` puedes conectar la sesión de WhatsApp del negocio
(escaneando el QR cuando corresponda) y enviar mensajes asociados a pedidos.

- Los mensajes se envían desde el número conectado del negocio.
- Si WhatsApp se desconecta, los mensajes pueden quedar pendientes y se
  reintentan cuando la sesión vuelve.
- Revisa el estado antes de una campaña o aviso importante.

## 6. Equipo y permisos

En `/<tu-negocio>/equipo` el dueño/administrador puede invitar usuarios.

Roles típicos:

- **Dueño/Admin**: configura Google, hoja, WhatsApp y equipo.
- **Miembro**: opera pedidos según permisos asignados.

## 7. Límites del plan

El plan define límites (por ejemplo, cantidad de pedidos o mensajes). Si llegas
al límite, la app mostrará un aviso y bloqueará la acción correspondiente.
Revisa `/<tu-negocio>/configuracion` o contacta al administrador de la
plataforma.

## 8. Problemas comunes

- **No carga la hoja / pide reconectar Google**: vuelve a conectar Google en
  Configuración.
- **No aparecen pedidos**: confirma que la hoja vinculada es la correcta y que
  tiene el esquema esperado.
- **WhatsApp no envía**: revisa la sesión en la sección WhatsApp; puede requerir
  escanear el QR otra vez.
- **Un dato se ve raro**: revisa el pedido en la hoja; evita editar encabezados
  o fórmulas en columnas del esquema.
