# Consola de administración — Control de Pedidos

Herramienta local (Node.js + `clasp`) para administrar muchas instalaciones de la app
cuando vendes a varios negocios. Sirve para:

- Tener un **registro** de cada cliente (hoja, script, deployment, versión).
- Ver qué clientes están **al día** con el código actual de la plantilla.
- **Actualizar el código en masa** (o a un solo cliente) sin tocar sus datos.
- **Revertir** un cliente a una versión anterior si algo sale mal.

No es un servidor ni un panel web: son comandos que corren en tu PC con tu cuenta
administradora de Google.

---

## 1. Panel gráfico (recomendado)

La forma más fácil de administrar clientes es el panel local:

```powershell
cd "C:\Users\Dragoneik\Desktop\APP GOOGLE\admin"
node panel-servidor.js
```

También puedes hacer doble clic en `admin\abrir-panel.cmd`.

Se abre en `http://127.0.0.1:8787` (solo en tu PC). Desde ahí puedes:

- Ver todos los clientes y su estado (al día / desactualizado / error).
- Revisar versiones contra la plantilla actual.
- Actualizar uno, todos los desactualizados o forzar a todos.
- Agregar, editar, revertir o quitar clientes del registro.
- Ver el registro de cada operación.

El panel usa por dentro la misma `consola.js`, así que ambos comparten el mismo
`clientes.json`.

## 2. Requisitos

1. **Node.js** instalado (ya lo usas).
2. **clasp** instalado y con sesión iniciada:
   ```
   npm install -g @google/clasp
   clasp login
   ```
   Debe ser la cuenta con la que administras (por ejemplo, tu cuenta principal).
3. Esa cuenta debe tener **permiso de edición** en el proyecto de Apps Script de cada
   cliente y en su hoja. Si el cliente es dueño, pídele que te agregue como editor.
4. Cada cliente debe ser una **copia de la plantilla** (script vinculado a su hoja),
   con los archivos llamados `Codigo.js` e `Index.html`.

> Importante: `clasp` usa la sesión guardada en tu PC. No compartas esa sesión ni
> la carpeta `~/.clasprc.json`.

---

## 3. Archivos

| Archivo | Para qué sirve |
|---|---|
| `admin/panel-servidor.js` | Servidor local del panel gráfico. |
| `admin/panel.html` | Interfaz del panel gráfico. |
| `admin/abrir-panel.cmd` | Atajo en Windows para abrir el panel. |
| `admin/consola.js` | Comandos por línea de comandos (y motor que usa el panel). |
| `admin/clientes.json` | Registro de clientes. Se puede editar a mano. |
| `admin/LEEME_ADMIN.md` | Esta guía. |
| `plantilla/Codigo.js` y `plantilla/Index.html` | Código que se publica a los clientes. |

La copia de trabajo de cada cliente se descarga en
`C:\Users\<usuario>\.control-pedidos-admin\<id>\` y es desechable: se limpia en cada
operación y se vuelve a bajar del proyecto remoto.

---

## 4. Registro de clientes (`clientes.json`)

```json
{
  "clientes": [
    {
      "id": "panaderia-rosa",
      "negocio": "Panadería La Rosa",
      "contacto": "rosa@correo.cl",
      "hojaId": "1AbC...",
      "scriptId": "1XyZ...",
      "deploymentId": "AKfycb...",
      "estado": "activo",
      "alta": "2026-12-03",
      "ultimaVersion": 5,
      "ultimaActualizacion": "2026-12-03 10:30",
      "huella": "22594cc6b818",
      "notas": ""
    }
  ]
}
```

- `estado`: `activo` (se actualiza), `pruebas`, `suspendido` o `baja`
  (estos últimos se omiten en las actualizaciones).
- `huella`: identifica la versión del código de plantilla con la que se actualizó.
  Si no coincide con la actual, aparece como **DESACTUALIZADO**.
- No guardes contraseñas ni API Keys aquí: no hacen falta para actualizar.

---

## 5. Comandos (línea de comandos)

Todos se ejecutan desde la carpeta `admin`.

### Ver clientes
```
node consola.js listar
```

### Agregar un cliente
Necesitas el `scriptId` y el `deploymentId` (se los saca del proyecto del cliente o
te los pasa `clasp` al implementar).
```
node consola.js agregar ^
  --id panaderia-rosa ^
  --negocio "Panadería La Rosa" ^
  --hoja 1AbC... ^
  --script 1XyZ... ^
  --deployment AKfycb... ^
  --contacto "rosa@correo.cl"
```
En PowerShell el salto de línea es con acento grave `` ` ``; en cmd es `^`.

### Ver estado / versiones
```
node consola.js estado
node consola.js estado --id panaderia-rosa
```
Descarga el proyecto de cada cliente, lee su deployment y su última versión, y lo
compara con la huella actual de la plantilla.

### Actualizar (simulación primero)
```
node consola.js actualizar            # solo muestra qué haría
node consola.js actualizar --confirmar
node consola.js actualizar --confirmar --id panaderia-rosa
node consola.js actualizar --confirmar --todos   # fuerza a todos, aunque estén al día
```
Por defecto **solo actualiza a los clientes desactualizados** (los de `huella`
distinta). Con `--todos` se actualiza a todos los activos.
El proceso por cliente es:
1. `clasp pull` del proyecto remoto (para no pisar archivos que no son de la app).
2. Reemplaza **solo** `Codigo.js` e `Index.html` con los de `plantilla/`.
3. `clasp push --force`.
4. Crea una **versión nueva** con fecha.
5. Actualiza el **deployment** a esa versión.
6. Guarda versión, fecha y huella en el registro.

No toca datos, hojas, propiedades, calendario ni `appsscript.json` del cliente.

### Revertir un cliente
```
node consola.js revertir panaderia-rosa 7
```
Apunta su deployment a la versión 7 (debe existir). Útil si una actualización falla.

### Dar de baja del registro
```
node consola.js quitar panaderia-rosa
```
Solo lo saca de `clientes.json`; no borra nada en Google.

---

## 6. Alta de un cliente (modelo recomendado)

Tú configuras y entregas la cuenta, pero el cliente queda como dueño:

1. El cliente (o tú con su permiso) crea la cuenta de Google del negocio con su
   correo de recuperación y teléfono.
2. Abre la **hoja plantilla** → *Archivo → Hacer una copia*.
3. En la copia: *Extensiones → Apps Script*.
4. *Implementar → Nueva implementación → Aplicación web*:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Solo yo**
5. Autoriza los permisos y abre la URL. Si aparece la bienvenida, usa el menú
   **🚀 Gestión de Pedidos → Preparar hoja / Instalar** dentro de la hoja (o pega la
   URL de la hoja en la bienvenida).
6. Configura estados, mensajes y su OpenWA en ⚙️ Configuración.
7. Tú te agregas como **editor** de la hoja y del script (para soporte y futuras
   actualizaciones).
8. Registra el cliente con `node consola.js agregar ...`.

Copia los IDs desde:
- Hoja: la URL `docs.google.com/spreadsheets/d/<hojaId>/edit`.
- Script: la URL `script.google.com/d/<scriptId>/edit`.
- Deployment: `clasp list-deployments` dentro del proyecto del cliente, o la URL
  `/macros/s/<deploymentId>/exec`.

---

## 7. Límites y cosas a tener en cuenta

- **No hay propagación automática**: si mejoras la plantilla, hay que correr
  `actualizar`. Para 30+ clientes eso es un comando, pero requiere que tu cuenta
  tenga acceso a todos.
- **Cambios de manifiesto** (`appsscript.json`: permisos nuevos, zona horaria,
  servicios) **no** se aplican solos. Hay que revisarlos cliente por cliente.
- **Cada copia es independiente**: sus datos, su calendario, sus cuotas de Apps
  Script y su sesión de OpenWA.
- **No hay “apagado remoto”**: el código vive en la cuenta del cliente. Si quieres
  poder cortar el servicio, centraliza el envío de WhatsApp en tu servidor.
- **Cuotas de Apps Script**: cada cuenta tiene las suyas; con muchas copias no
  comparten límite.
- Si un cliente renombra `Codigo.js` o `Index.html`, la consola se detiene y avisa
  antes de sobrescribir.

---

## 8. Flujo de trabajo sugerido

1. Mejoras la app en `app-script/` y la pruebas en `local-test/`.
2. Copias los cambios a `plantilla/` y los subes con `clasp push` en `plantilla/`.
3. `node consola.js estado` → ves quién está desactualizado.
4. `node consola.js actualizar` → simulación.
5. `node consola.js actualizar --confirmar` → publica a todos.
6. Si algo falla: `node consola.js revertir <id> <versionAnterior>`.
